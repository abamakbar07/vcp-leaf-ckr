// GET /api/dashboard/outbound?date=YYYY-MM-DD&wh=ALL|<WHID>
//   -> { orders, items, logs, statuses, monitors, picks, sessions, manualRows, tableErrors }
// Data mentah outbound satu tanggal; perhitungan progress dilakukan di lib/dashboardData.ts.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { dashboardRaw, reqDate, reqWh } from '@/lib/outboundData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('dashboard');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await dashboardRaw(reqDate(sp.get('date')), reqWh(sp.get('wh'))));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data dashboard.');
  }
}
