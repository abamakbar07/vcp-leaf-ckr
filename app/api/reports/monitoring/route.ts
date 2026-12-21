// GET /api/reports/monitoring?date=YYYY-MM-DD&wh=ALL|<WHID>&rit=ALL|<HH:MM:SS>     (harian, dashboard)
// GET /api/reports/monitoring?month=YYYY-MM&wh=ALL|<WHID>                          (bulanan, menu Admin)
//   -> MonitoringReport  data Report Monitoring Terpadu (1 baris per PO + RIT, URL foto per kolom template).
// Hanya data + URL: Excel (dengan foto) dan ZIP foto disusun di browser supaya tidak kena batas ukuran response serverless.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { OutboundError, reqDate, reqWh } from '@/lib/outboundData';
import { loadMonitoringReport } from '@/lib/reports/monitoringReport';

export async function GET(request: Request) {
  const auth = await requireApiAuth(['dashboard', 'admin']);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const wh = reqWh(sp.get('wh'));
    const month = sp.get('month');
    if (month) {
      const m = /^(\d{4})-(\d{2})$/.exec(month.trim());
      if (!m || +m[2] < 1 || +m[2] > 12) throw new OutboundError('Bulan harus format YYYY-MM.');
      const last = new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate();
      return NextResponse.json(await loadMonitoringReport(`${m[1]}-${m[2]}-01`, `${m[1]}-${m[2]}-${String(last).padStart(2, '0')}`, wh, 'ALL'));
    }
    const rit = (sp.get('rit') || 'ALL').trim();
    if (rit !== 'ALL' && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(rit)) throw new OutboundError('RIT tidak valid.');
    const date = reqDate(sp.get('date'));
    return NextResponse.json(await loadMonitoringReport(date, date, wh, rit));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data report monitoring.');
  }
}
