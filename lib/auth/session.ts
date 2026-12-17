import 'server-only';
import { cookies, headers } from 'next/headers';
import { io } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { generateSessionToken, hashSessionToken } from './crypto';
import { AuthenticatedUser, canAccessModule, AppModule } from './rbac';

export const SESSION_COOKIE_NAME = 'vcp_session';
const DEFAULT_SESSION_TTL_HOURS = 12;

export async function getRequestMetadata() {
  const hdrs = await headers();
  const forwarded = hdrs.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : hdrs.get('x-real-ip') || 'unknown';
  const userAgent = hdrs.get('user-agent') || 'unknown';
  return { ip, userAgent };
}

export async function logAuditEvent(params: {
  actorUserId?: string | null;
  targetUserId?: string | null;
  eventType: string;
  details?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
}) {
  const meta = params.ip ? { ip: params.ip, userAgent: params.userAgent } : await getRequestMetadata();
  await supabaseAdmin.from('auth_audit_logs').insert({
    actor_user_id: params.actorUserId ?? null,
    target_user_id: params.targetUserId ?? null,
    event_type: params.eventType,
    details: params.details ?? {},
    ip_address: meta.ip,
    user_agent: meta.userAgent,
  });
}

export async function createUserSession(userUuid: string) {
  const { rawToken, tokenHash } = generateSessionToken();
  const meta = await getRequestMetadata();
  const expiresAt = new Date(Date.now() + DEFAULT_SESSION_TTL_HOURS * 60 * 60 * 1000);

  const { error } = await supabaseAdmin.from('user_sessions').insert({
    user_uuid: userUuid,
    token_hash: tokenHash,
    expires_at: expiresAt.toISOString(),
    ip_address: meta.ip,
    user_agent: meta.userAgent,
  });

  if (error) throw new Error('Failed to create user session');

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

// ---- Cache sesi singkat (per instance server) ----
// Tiap request API butuh 2 query (sesi + user). Scanner mengirim beberapa request per scan, jadi hasilnya disimpan
// sebentar. Logout / revoke di instance yang sama langsung menghapus cache; di instance lain paling lama SESSION_CACHE_MS.
const SESSION_CACHE_MS = 30_000;
const SESSION_CACHE_MAX = 500;
const sessionCache = new Map<string, { user: AuthenticatedUser; expiresAt: number; cachedAt: number }>();

function dropCachedSessions(match: (user: AuthenticatedUser, tokenHash: string) => boolean) {
  for (const [k, v] of sessionCache) if (match(v.user, k)) sessionCache.delete(k);
}

/** Hapus cache sesi (dipanggil setelah data user berubah: role, nonaktif, ganti PIN) */
export function invalidateSessionCache(userUuid?: string) {
  if (!userUuid) sessionCache.clear();
  else dropCachedSessions((u) => u.id === userUuid);
}

export async function revokeAllUserSessions(userUuid: string) {
  invalidateSessionCache(userUuid);
  await supabaseAdmin
    .from('user_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('user_uuid', userUuid)
    .is('revoked_at', null);
}

export async function destroyCurrentSession() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    sessionCache.delete(tokenHash);
    await supabaseAdmin
      .from('user_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('token_hash', tokenHash);
  }

  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  // Date.now() untuk cache sesi: tunggu io() dulu supaya prefetch/prerender (cacheComponents) berhenti di sini
  // dan tidak membaca jam saat prerender. Di request biasa io() langsung selesai.
  await io();
  const now = Date.now();
  const hit = sessionCache.get(tokenHash);
  if (hit && now - hit.cachedAt < SESSION_CACHE_MS && hit.expiresAt > now) return hit.user;
  if (hit) sessionCache.delete(tokenHash);

  const { data: session } = await supabaseAdmin
    .from('user_sessions')
    .select('id, user_uuid, expires_at, revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!session || session.revoked_at || new Date(session.expires_at) <= new Date()) {
    return null;
  }

  const { data: user } = await supabaseAdmin
    .from('app_users')
    .select('id, user_id, full_name, role, is_super_user, must_change_pin, is_active, last_login_at')
    .eq('id', session.user_uuid)
    .maybeSingle();

  if (!user || !user.is_active) {
    return null;
  }

  if (sessionCache.size >= SESSION_CACHE_MAX) {
    for (const [k, v] of sessionCache) if (now - v.cachedAt >= SESSION_CACHE_MS) sessionCache.delete(k);
    if (sessionCache.size >= SESSION_CACHE_MAX) sessionCache.clear();
  }
  sessionCache.set(tokenHash, { user: user as AuthenticatedUser, expiresAt: new Date(session.expires_at).getTime(), cachedAt: now });
  return user as AuthenticatedUser;
}

/** Modul yang boleh membaca data referensi bersama (order, SKU master, pengaturan & status IB) */
export const REFERENCE_READ_MODULES: AppModule[] = ['admin', 'operational', 'dashboard'];

/**
 * Cek sesi + role untuk route handler. `requiredModule` boleh satu modul atau daftar modul (cukup salah satu).
 */
export async function requireApiAuth(requiredModule?: AppModule | AppModule[]): Promise<
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; status: 401 | 403; error: string }
> {
  const user = await getCurrentUser();
  if (!user) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  if (user.must_change_pin) {
    return { ok: false, status: 403, error: 'Initial PIN change required before accessing modules.' };
  }
  const modules = requiredModule === undefined ? [] : Array.isArray(requiredModule) ? requiredModule : [requiredModule];
  if (modules.length > 0 && !modules.some((m) => canAccessModule(user.role, m))) {
    await logAuditEvent({
      actorUserId: user.user_id,
      eventType: 'ACCESS_DENIED',
      details: { requiredModule, role: user.role },
    });
    return { ok: false, status: 403, error: 'Access denied for your assigned role.' };
  }
  return { ok: true, user };
}