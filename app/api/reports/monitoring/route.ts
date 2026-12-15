// GET /api/reports/monitoring?date=YYYY-MM-DD&wh=ALL|<WHID>&rit=ALL|<HH:MM:SS>
//   -> MonitoringReport  data Report Monitoring Terpadu (1 baris per PO + RIT, URL foto per kolom template).
// Hanya data + URL: Excel (dengan foto) dan ZIP foto disusun di browser supaya tidak kena batas ukuran response serverless.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { OutboundError, reqDate, reqWh } from '@/lib/outboundData';
import { loadMonitoringReport } from '@/lib/reports/monitoringReport';

export async function GET(request: Request) {
  const auth = await requireApiAuth('dashboard');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const rit = (sp.get('rit') || 'ALL').trim();
    if (rit !== 'ALL' && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(rit)) throw new OutboundError('RIT tidak valid.');
    return NextResponse.json(await loadMonitoringReport(reqDate(sp.get('date')), reqWh(sp.get('wh')), rit));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data report monitoring.');
  }
}
