// GET /api/dashboard/order-dates?since=YYYY-MM-DD -> { dates: [{ wh_id, arrival_date }] }  pilihan tanggal + WH dashboard
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { orderDates, reqDate } from '@/lib/outboundData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('dashboard');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ dates: await orderDates(reqDate(new URL(request.url).searchParams.get('since'))) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat daftar tanggal order.');
  }
}
