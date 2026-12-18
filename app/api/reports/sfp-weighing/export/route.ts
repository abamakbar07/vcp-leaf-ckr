// GET /api/reports/sfp-weighing/export?po=&rit=&from=&to=&status=&wh=  -> file .xlsx
// Export penimbangan box SFP dengan format report outbound SFP (Rpt_Outbound_<DN>_<tanggal>): 1 sheet per PO + ETA,
// berisi box yang sudah ditimbang sesuai filter. Lokasi, zone & fumigasi diambil dari data scan outbound / IB.
// No. DN di header diambil otomatis dari email order (kalau ada). Sheet terakhir: daftar foto evidence per TANGGAL-PO-RIT.
import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { ApiError, handleApiError } from '@/lib/apiError';
import { fetchByPo } from '@/lib/db';
import { querySfpRecords, readSfpFilter, sfpDnLookup, sfpPhotosOf } from '@/lib/sfpWeighingData';
import { ORDER_COLUMNS, pairKey, type OrderRef } from '@/lib/reports/shipmentData';
import { loadOutboundReport } from '@/lib/reports/outboundReport';
import { SFP_HEADER_ROW, reportDateLabel, sfpRowsFromRecords, writeSfpOutboundSheet, writeSfpPhotoSheet } from '@/lib/reports/sfpOutboundSheet';
import type { SfpRecord } from '@/lib/sfpWeighing';

const uniq = <T,>(a: T[]) => Array.from(new Set(a));

export async function GET(request: Request) {
  const auth = await requireApiAuth(['operational', 'dashboard']);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const f = readSfpFilter(new URL(request.url).searchParams);
    const { rows: recs, truncated } = await querySfpRecords(f);
    if (truncated) throw new ApiError('Data terlalu banyak untuk satu file. Persempit filter (PO / tanggal).');
    if (recs.length === 0) throw new ApiError('Tidak ada data penimbangan untuk filter ini.', 404);

    const pairs = new Set(recs.map(r => pairKey(r.po_number, r.arrival_time)));
    const orders = (await fetchByPo<OrderRef>('vcp-op-orders', ORDER_COLUMNS, uniq(recs.map(r => r.po_number)), ['po_number', 'arrival_time'], undefined, supabaseAdmin))
      .filter(o => pairs.has(pairKey(o.po_number, o.arrival_time)));
    const { boxes } = await loadOutboundReport(supabaseAdmin, orders);
    const dateOf = new Map(orders.map(o => [pairKey(o.po_number, o.arrival_time), o.arrival_date]));

    const byPair = new Map<string, SfpRecord[]>();
    recs.forEach(r => { const k = pairKey(r.po_number, r.arrival_time); const l = byPair.get(k) || []; l.push(r); byPair.set(k, l); });
    const pairList = Array.from(byPair.values()).map(l => ({ po: l[0].po_number, rit: l[0].arrival_time, date: dateOf.get(pairKey(l[0].po_number, l[0].arrival_time)) || l[0].arrival_date }));
    const [dnOf, photos] = await Promise.all([sfpDnLookup(pairList), sfpPhotosOf(pairList)]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ASSA VCP';
    wb.created = new Date();
    const usedNames = new Set<string>();
    const sorted = [...pairList].sort((a, b) => `${a.date}|${a.rit}|${a.po}`.localeCompare(`${b.date}|${b.rit}|${b.po}`));
    for (const p of sorted) {
      const list = byPair.get(pairKey(p.po, p.rit))!;
      let name = `${p.po}_${p.rit.slice(0, 5).replace(':', '')}`.replace(/[\\/?*[\]:]/g, '_').slice(0, 28) || 'PO';
      for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${name.slice(0, 26)}_${i}`;
      usedNames.add(name.toLowerCase());
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: SFP_HEADER_ROW }] });
      writeSfpOutboundSheet(ws, sfpRowsFromRecords(list, boxes), {
        owner: uniq(list.map(r => r.wh_id)).join(', '),
        reportDate: reportDateLabel(p.date) || reportDateLabel(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })),
        dn: (dnOf.get(pairKey(p.po, p.rit)) || []).join(', ') || '-',
      });
    }
    if (photos.length > 0) writeSfpPhotoSheet(wb.addWorksheet('Foto Evidence'), photos);

    const day = (sorted[0]?.date || new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })).replace(/-/g, '');
    const safe = (x: string) => x.replace(/[^A-Za-z0-9_-]/g, '_');
    const only = sorted.length === 1 ? sorted[0] : null;
    const onlyDn = only ? dnOf.get(pairKey(only.po, only.rit)) : undefined;
    const filename = only
      ? `Rpt_Outbound_${safe(onlyDn?.length === 1 ? onlyDn[0] : `${only.po}_${only.rit.slice(0, 5)}`)}_${day}.xlsx`
      : `Rpt_Outbound_SFP_${sorted.length}PO_${day}.xlsx`;
    const buf = await wb.xlsx.writeBuffer();
    return new Response(buf as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return handleApiError(e, 'Gagal membuat export penimbangan SFP.');
  }
}
