// PATCH  /api/admin/users/:id  { action: 'reset_pin' | 'unlock' } atau { full_name?, role?, is_active? }
// DELETE /api/admin/users/:id  hapus permanen (sesi ikut terhapus lewat ON DELETE CASCADE)
// Khusus Administrator; aturan per target ada di canManageTargetUser (lib/auth/rbac.ts).
import { NextResponse } from 'next/server';
import { requireApiAuth, logAuditEvent, revokeAllUserSessions, invalidateSessionCache } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { generateSecurePin, hashPin } from '@/lib/auth/crypto';
import { ALL_ROLES, canManageTargetUser, UserRole } from '@/lib/auth/rbac';

type RouteCtx = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadTarget(id: string) {
  if (!UUID_RE.test(id)) return null;
  const { data } = await supabaseAdmin
    .from('app_users')
    .select('id, user_id, full_name, role, is_super_user, is_active')
    .eq('id', id)
    .maybeSingle();
  return data as
    | { id: string; user_id: string; full_name: string; role: UserRole; is_super_user: boolean; is_active: boolean }
    | null;
}

/** true jika target adalah satu-satunya Administrator aktif (tidak boleh dinonaktifkan, diturunkan, atau dihapus) */
async function isLastActiveAdministrator(target: { role: UserRole; is_active: boolean }) {
  if (target.role !== 'Administrator' || !target.is_active) return false;
  const { count } = await supabaseAdmin
    .from('app_users')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'Administrator')
    .eq('is_active', true);
  return (count ?? 0) <= 1;
}

export async function PATCH(request: Request, context: RouteCtx) {
  const auth = await requireApiAuth('users');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const target = await loadTarget(id);
  if (!target) {
    return NextResponse.json({ error: 'Target user not found.' }, { status: 404 });
  }

  const requestedRole = body.role === undefined ? undefined : (String(body.role) as UserRole);
  if (requestedRole !== undefined && !ALL_ROLES.includes(requestedRole)) {
    return NextResponse.json({ error: 'Invalid role selected.' }, { status: 400 });
  }

  const perm = canManageTargetUser(auth.user, target, { requestedNewRole: requestedRole });
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.reason }, { status: 403 });
  }

  // Aksi A: Reset PIN (PIN acak CSPRNG, cabut semua sesi, wajib ganti PIN saat login berikutnya)
  if (body.action === 'reset_pin') {
    const newPin = generateSecurePin();

    const { error } = await supabaseAdmin
      .from('app_users')
      .update({
        pin_hash: await hashPin(newPin),
        must_change_pin: true,
        failed_attempts: 0,
        locked_until: null,
      })
      .eq('id', target.id);
    if (error) return NextResponse.json({ error: 'PIN reset failed.' }, { status: 500 });

    await revokeAllUserSessions(target.id);

    await logAuditEvent({
      actorUserId: auth.user.user_id,
      targetUserId: target.user_id,
      eventType: 'PIN_RESET',
      details: { sessions_revoked: true },
    });

    return NextResponse.json({ user_id: target.user_id, full_name: target.full_name, oneTimePin: newPin });
  }

  // Aksi B: buka kunci akun yang terkunci karena salah PIN berulang
  if (body.action === 'unlock') {
    const { error } = await supabaseAdmin
      .from('app_users')
      .update({ failed_attempts: 0, locked_until: null })
      .eq('id', target.id);
    if (error) return NextResponse.json({ error: 'Unlock failed.' }, { status: 500 });

    await logAuditEvent({
      actorUserId: auth.user.user_id,
      targetUserId: target.user_id,
      eventType: 'USER_UNLOCKED',
    });

    return NextResponse.json({ ok: true });
  }

  if (body.action !== undefined) {
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  }

  // Aksi C: ubah nama / role / status aktif
  const updates: { full_name?: string; role?: UserRole; is_active?: boolean } = {};

  if (body.full_name !== undefined) {
    const fullName = String(body.full_name).trim();
    if (fullName.length < 2 || fullName.length > 80) {
      return NextResponse.json({ error: 'Full Name must be 2–80 characters.' }, { status: 400 });
    }
    if (fullName !== target.full_name) updates.full_name = fullName;
  }

  if (requestedRole && requestedRole !== target.role) {
    updates.role = requestedRole;
  }

  if (typeof body.is_active === 'boolean' && body.is_active !== target.is_active) {
    if (!body.is_active && target.id === auth.user.id) {
      return NextResponse.json({ error: 'You cannot deactivate your own account.' }, { status: 400 });
    }
    updates.is_active = body.is_active;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No changes to save.' }, { status: 400 });
  }

  const losesAdministrator = updates.is_active === false || (updates.role !== undefined && updates.role !== 'Administrator');
  if (losesAdministrator && (await isLastActiveAdministrator(target))) {
    return NextResponse.json(
      { error: 'Cannot deactivate or demote the last active Administrator account.' },
      { status: 400 }
    );
  }

  const { error } = await supabaseAdmin.from('app_users').update(updates).eq('id', target.id);
  if (error) return NextResponse.json({ error: 'Update failed.' }, { status: 500 });
  invalidateSessionCache(target.id);

  // Cabut sesi segera jika dinonaktifkan atau role berubah
  if (updates.is_active === false || updates.role) {
    await revokeAllUserSessions(target.id);
  }

  await logAuditEvent({
    actorUserId: auth.user.user_id,
    targetUserId: target.user_id,
    eventType: updates.role ? 'ROLE_CHANGED' : 'USER_UPDATED',
    details: updates.role ? { ...updates, previous_role: target.role } : updates,
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, context: RouteCtx) {
  const auth = await requireApiAuth('users');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await context.params;
  const target = await loadTarget(id);
  if (!target) {
    return NextResponse.json({ error: 'Target user not found.' }, { status: 404 });
  }

  const perm = canManageTargetUser(auth.user, target, { action: 'delete' });
  if (!perm.allowed) {
    return NextResponse.json({ error: perm.reason }, { status: 403 });
  }

  if (await isLastActiveAdministrator(target)) {
    return NextResponse.json({ error: 'Cannot delete the last active Administrator account.' }, { status: 400 });
  }

  // FK lain ke app_users: user_sessions CASCADE, dock & report link SET NULL; data operasional menyimpan nama sebagai teks
  const { error } = await supabaseAdmin.from('app_users').delete().eq('id', target.id);
  invalidateSessionCache(target.id);
  if (error) {
    // 23503 = masih direferensikan tabel lain tanpa ON DELETE: arahkan ke nonaktifkan saja
    if (error.code === '23503') {
      return NextResponse.json(
        { error: 'This user is still referenced by other records. Deactivate the account instead.' },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: 'Failed to delete user.' }, { status: 500 });
  }

  await logAuditEvent({
    actorUserId: auth.user.user_id,
    targetUserId: target.user_id,
    eventType: 'USER_DELETED',
    details: { full_name: target.full_name, role: target.role, was_active: target.is_active },
  });

  return NextResponse.json({ ok: true });
}
