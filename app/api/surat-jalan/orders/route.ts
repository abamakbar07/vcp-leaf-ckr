// GET /api/surat-jalan/orders?date=YYYY-MM-DD -> { orders }  order (PO + RIT) di tanggal itu
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { reqDate, sjOrders } from '@/lib/outboundData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ orders: await sjOrders(reqDate(new URL(request.url).searchParams.get('date'))) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat order.');
  }
}
