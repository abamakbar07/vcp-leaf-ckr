// PATCH  /api/inbound/scans/:id { received: boolean } -> { log }  tandai / batalkan receive di WMS (oleh user login)
// DELETE /api/inbound/scans/:id                                   hapus 1 scan SN (dicatat di audit log)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { parseId, readJson } from '@/lib/dock/api';
import { deleteInboundScan, inboundErrorResponse, setInboundReceived } from '@/lib/inboundData';

export async function PATCH(request: Request, ctx: RouteContext<'/api/inbound/scans/[id]'>) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    const body = await readJson(request);
    if (typeof body?.received !== 'boolean') return NextResponse.json({ error: 'Status receive tidak valid.' }, { status: 400 });
    return NextResponse.json({ log: await setInboundReceived(id, body.received, auth.user.full_name || auth.user.user_id) });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal menyimpan status receive.');
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<'/api/inbound/scans/[id]'>) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    const row = await deleteInboundScan(id);
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'INBOUND_SCAN_DELETED', details: row }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal menghapus scan.');
  }
}
