// POST /api/dashboard/export { date, wh, pos: string[], dispatchIds: number[], lots?: string[] }
//   -> { logs, staging, picks, manualRows, dispatches, ib }  (ib = IB aktif + SN ter-picking untuk FFFO)  data detail untuk export Excel dashboard
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { EXPORT_MAX_PO, OutboundError, dashboardExportRaw, reqDate, reqWh } from '@/lib/outboundData';

export async function POST(request: Request) {
  const auth = await requireApiAuth('dashboard');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const pos = Array.isArray(body?.pos) ? Array.from(new Set(body.pos.map((p: unknown) => String(p ?? '').trim()).filter(Boolean))) as string[] : [];
    const ids = Array.isArray(body?.dispatchIds) ? Array.from(new Set(body.dispatchIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))) as number[] : [];
    const lots = Array.isArray(body?.lots) ? Array.from(new Set(body.lots.map((l: unknown) => String(l ?? '').trim()).filter((l: string) => l && l.length <= 60))) as string[] : [];
    if (pos.length > EXPORT_MAX_PO || ids.length > EXPORT_MAX_PO || lots.length > EXPORT_MAX_PO) throw new OutboundError(`Maksimal ${EXPORT_MAX_PO} PO per export.`);
    if (pos.some(p => p.length > 60)) throw new OutboundError('No. PO tidak valid.');
    return NextResponse.json(await dashboardExportRaw(reqDate(body?.date), reqWh(body?.wh), pos, ids, lots));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data export.');
  }
}
