// GET /api/admin/orders/detail?po=&rit=  -> detail PO untuk form edit (item, hasil scan per LOT, status kunci RIT)
// PUT /api/admin/orders/detail { original: { po_number, arrival_time }, header, items }  simpan perubahan PO
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { orderDetail, parseOrderEdit, reqText, reqTime, saveOrderEdit } from '@/lib/ordersData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await orderDetail(reqText(sp.get('po'), 'PO'), reqTime(sp.get('rit'))));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat detail PO.');
  }
}

export async function PUT(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const { po, oldRit, header, items } = parseOrderEdit(await readJson(request));
    await saveOrderEdit(po, oldRit, header, items);
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'ORDER_EDITED',
      details: { po, oldRit, newRit: header.arrival_time, lots: items.length },
    }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan PO.');
  }
}
