// GET /api/dock/arrivals?date=YYYY-MM-DD - daftar kedatangan tanggal itu + yang masih terbuka dari hari sebelumnya.
import { NextResponse } from 'next/server';
import { wibDate } from '@/config/dockTimeslot';
import { requireApiAuth } from '@/lib/auth/session';
import { listArrivals } from '@/lib/dock/data';
import { asYmd } from '@/lib/dock/validate';
import { errorResponse } from '@/lib/dock/api';

export async function GET(request: Request) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const date = asYmd(new URL(request.url).searchParams.get('date')) || wibDate();
  try {
    return NextResponse.json({ date, today: wibDate(), arrivals: await listArrivals(date) });
  } catch (e) {
    return errorResponse(e, 'Gagal memuat data kedatangan.');
  }
}
