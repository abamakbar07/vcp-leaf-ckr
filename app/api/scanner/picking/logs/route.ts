// GET    /api/scanner/picking/logs?wh=&date=&lot=  200 scan picking terbaru
// DELETE /api/scanner/picking/logs?id=             hapus 1 scan picking (dicatat di audit log)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { deletePick, pickingLogs, reqDate, reqId, reqStr } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const lot = sp.get('lot')?.trim() || null;
    return NextResponse.json({ rows: await pickingLogs(reqStr(sp.get('wh'), 'WHID', 20), reqDate(sp.get('date')), lot ? reqStr(lot, 'LOT') : null) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat log picking.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const row = await deletePick(reqId(new URL(request.url).searchParams.get('id')));
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'PICK_SCAN_DELETED', details: row }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menghapus scan picking.');
  }
}
