// GET /api/reports/sfp-weighing/export?po=&rit=&from=&to=&status=&wh=  -> file .xlsx
// Export penimbangan box SFP dengan format report outbound SFP (Rpt_Outbound_<DN>_<tanggal>): 1 sheet per No. DN,
// berisi box yang sudah ditimbang sesuai filter. Lokasi, zone & fumigasi diambil dari data scan outbound / IB.
import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { ApiError, handleApiError } from '@/lib/apiError';
import { fetchByPo } from '@/lib/db';
import { querySfpRecords, readSfpFilter } from '@/lib/sfpWeighingData';
import { ORDER_COLUMNS, pairKey, type OrderRef } from '@/lib/reports/shipmentData';
import { loadOutboundReport } from '@/lib/reports/outboundReport';
import { SFP_HEADER_ROW, reportDateLabel, sfpRowsFromRecords, writeSfpOutboundSheet } from '@/lib/reports/sfpOutboundSheet';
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

    const byDn = new Map<string, SfpRecord[]>();
    recs.forEach(r => { const l = byDn.get(r.dn_number) || []; l.push(r); byDn.set(r.dn_number, l); });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ASSA VCP';
    wb.created = new Date();
    const usedNames = new Set<string>();
    const dnDates: string[] = [];
    for (const dn of Array.from(byDn.keys()).sort()) {
      const list = byDn.get(dn)!;
      const dates = uniq(list.map(r => dateOf.get(pairKey(r.po_number, r.arrival_time)) || r.arrival_date || '').filter(Boolean)).sort();
      dnDates.push(...dates);
      let name = (dn.replace(/[\\/?*[\]:]/g, '_').slice(0, 28) || 'DN');
      for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${name.slice(0, 26)}_${i}`;
      usedNames.add(name.toLowerCase());
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: SFP_HEADER_ROW, showGridLines: true }] });
      writeSfpOutboundSheet(ws, sfpRowsFromRecords(list, boxes), {
        owner: uniq(list.map(r => r.wh_id)).join(', '),
        reportDate: dates.map(reportDateLabel).join(', ') || reportDateLabel(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })),
        dn,
      });
    }

    const dns = Array.from(byDn.keys());
    const day = (uniq(dnDates).sort()[0] || new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })).replace(/-/g, '');
    const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_');
    const filename = dns.length === 1 ? `Rpt_Outbound_${safe(dns[0])}_${day}.xlsx` : `Rpt_Outbound_SFP_${dns.length}DN_${day}.xlsx`;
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
