// GET /api/orders?since=YYYY-MM-DD&asc=1  order sejak tanggal itu (tanpa since = semua; order masa depan selalu ikut)
// GET /api/orders?po=PO123                 semua RIT untuk satu PO
// Dipakai Admin, Scanner, Dashboard (REFERENCE_READ_MODULES).
import { NextResponse } from 'next/server';
import { REFERENCE_READ_MODULES, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { DATE_RE, findOrdersByPo, listOrders, OrderError } from '@/lib/ordersData';

export async function GET(request: Request) {
  const auth = await requireApiAuth(REFERENCE_READ_MODULES);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const po = sp.get('po');
    if (po !== null) {
      const v = po.trim();
      if (!v || v.length > 60) throw new OrderError('Nomor PO tidak valid.');
      return NextResponse.json({ orders: await findOrdersByPo(v) });
    }
    const since = sp.get('since');
    if (since && !DATE_RE.test(since)) throw new OrderError('Parameter since harus YYYY-MM-DD.');
    return NextResponse.json({ orders: await listOrders(since || null, sp.get('asc') === '1') });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data order.');
  }
}
