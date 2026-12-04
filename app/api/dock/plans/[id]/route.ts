// PATCH  /api/dock/plans/:id  { plan } - ubah plan
// DELETE /api/dock/plans/:id          - hapus plan (kedatangan yang terhubung otomatis terlepas)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { deletePlan, updatePlan } from '@/lib/dock/data';
import { parsePlan } from '@/lib/dock/validate';
import { errorResponse, parseId, readJson } from '@/lib/dock/api';

export async function PATCH(request: Request, ctx: RouteContext<'/api/dock/plans/[id]'>) {
  const auth = await requireApiAuth('dockPlan');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  const body = await readJson(request);
  const p = parsePlan(body?.plan);
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });

  try {
    const plan = await updatePlan(id, p.value);
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'DOCK_PLAN_UPDATED', details: { planId: id, ...p.value } }).catch(() => undefined);
    return NextResponse.json({ plan });
  } catch (e) {
    return errorResponse(e, 'Gagal mengubah plan.');
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<'/api/dock/plans/[id]'>) {
  const auth = await requireApiAuth('dockPlan');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    if (!(await deletePlan(id))) return NextResponse.json({ error: 'Plan tidak ditemukan.' }, { status: 404 });
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'DOCK_PLAN_DELETED', details: { planId: id } }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e, 'Gagal menghapus plan.');
  }
}
