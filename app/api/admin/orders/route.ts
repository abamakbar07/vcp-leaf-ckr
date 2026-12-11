// POST   /api/admin/orders { items }  import order (hasil parsing Excel); item PO + RIT yang di-upload ulang diganti
// DELETE /api/admin/orders { groups: [{ rit, pos }] }  hapus PO per RIT beserta item, scan log, monitoring, status
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { deleteOrderGroups, importOrders, OrderError, parseImportItems, reqTime, stringList } from '@/lib/ordersData';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const res = await importOrders(parseImportItems((await readJson(request))?.items));
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'ORDERS_IMPORTED', details: res }).catch(() => undefined);
    return NextResponse.json(res);
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan order.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const raw = (await readJson(request))?.groups;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 500) throw new OrderError('Daftar PO yang dihapus tidak valid.');
    const groups = raw.map((g: { rit?: unknown; pos?: unknown }) => ({ rit: reqTime(g?.rit), pos: stringList(g?.pos, 'PO', 20000) }));
    const deleted = await deleteOrderGroups(groups);
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'ORDERS_DELETED',
      details: { count: deleted, groups: groups.slice(0, 50).map(g => ({ rit: g.rit, pos: g.pos.slice(0, 50) })) },
    }).catch(() => undefined);
    return NextResponse.json({ deleted });
  } catch (e) {
    return handleApiError(e, 'Gagal menghapus order.');
  }
}
