// GET /api/admin/scan-query?from=YYYY-MM-DD&to=YYYY-MM-DD&offset=0 -> { rows, next, totalOrders }
// Data scan semua order dengan tanggal kirim (arrival_date) from s/d to, kedua tanggal ikut.
// Dibagi per 100 order supaya respons tetap di bawah batas ukuran respons serverless.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { OrderError, parseDateRange, scanQueryPage } from '@/lib/ordersData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const q = new URL(request.url).searchParams;
    const { from, to } = parseDateRange(q.get('from'), q.get('to'));
    const offset = Number(q.get('offset') ?? 0);
    if (!Number.isInteger(offset) || offset < 0) throw new OrderError('Offset tidak valid.');
    return NextResponse.json(await scanQueryPage(from, to, offset));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data scan.');
  }
}
