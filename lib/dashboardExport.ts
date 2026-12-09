/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/dashboardExport.ts - export Excel multi-sheet dari dashboard
import { supabase } from './supabaseClient';
import { fetchByPo, fetchPaged } from './db';
import { writeWorkbook } from './excel';
import { STAGE_LABEL } from './stageLabels';
import { DEFAULT_STD_NET, qtyCt } from './sku';
import type { DashboardData, PoRow } from './dashboardData';
import { IbCache, fmtDate } from './inventory';
import { FFFO_LABEL, checkFffo, evaluateLotFffo, oldestAvailable, type FffoLotResult, type FffoRef, type FffoStatus } from './fffo';

const t = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('id-ID') : '-');

export async function exportDashboardExcel(data: DashboardData, rows: PoRow[], ritFilter: string, sku: Map<string, number> = new Map()) {
  // Qty (CT) per box = net scan / net standar SKU Master (sama dengan perhitungan dashboard)
  const qty = (lot: string, netKg: any) => qtyCt(Number(netKg) || 0, sku.get(lot) || DEFAULT_STD_NET);
  const poList = Array.from(new Set(rows.map(r => r.po)));
  const inScope = (po: string, rit: string) => rows.some(r => r.po === po && (r.rit === rit || (r.rit === '-' && !rit)));

  const [logs, staging, picks, manualRows] = await Promise.all([
    fetchByPo<any>('vcp-op-scan_logs', '*', poList, ['id']),
    fetchByPo<any>('vcp-op-staging_monitoring_logs', '*', poList, ['po_number', 'arrival_time']),
    fetchPaged<any>((f, to) => {
      let q: any = supabase.from('vcp-op-picking_logs').select('*').eq('order_date', data.date);
      if (data.wh !== 'ALL') q = q.eq('wh_id', data.wh);
      return q.order('id').range(f, to);
    }).catch(() => [] as any[]),
    fetchPaged<any>((f, to) => {
      let q: any = supabase.from('vcp-op-picking_manual').select('*').eq('order_date', data.date).gt('qty_ct', 0);
      if (data.wh !== 'ALL') q = q.eq('wh_id', data.wh);
      return q.order('id').range(f, to);
    }).catch(() => [] as any[]),
  ]);

  // ---- FFFO: pakai hasil saat scan (kolom fffo_*); kalau kosong (data lama) dihitung dari IB aktif ----
  const ib = new IbCache();
  const lotList = Array.from(new Set([...data.lots.map(l => l.lot), ...picks.map((p: any) => p.lot_code)])).filter(Boolean);
  const pickedSn = new Set<string>(picks.map((p: any) => p.serial_number).filter(Boolean));
  if (data.ib.hasSnapshot && lotList.length > 0) {
    try {
      await ib.loadMeta();
      await ib.ensureLots(lotList);
      const since = ib.meta?.finalized_at || ib.meta?.created_at;
      for (let i = 0; since && i < lotList.length; i += 40) {
        const chunk = lotList.slice(i, i + 40);
        const rowsSn = await fetchPaged<any>((f, to) => supabase.from('vcp-op-picking_logs').select('serial_number')
          .in('lot_code', chunk).gte('scanned_at', since).order('id').range(f, to));
        rowsSn.forEach(r => { if (r.serial_number) pickedSn.add(r.serial_number); });
      }
    } catch (e) { console.error('FFFO IB:', e); }
  }
  const hasIb = !!ib.meta;
  const refByLot = new Map<string, FffoRef | null>();
  const refOf = (lot: string) => {
    if (!refByLot.has(lot)) refByLot.set(lot, hasIb ? oldestAvailable(ib.rowsOfLot(lot), data.date, data.ib.limit, pickedSn) : null);
    return refByLot.get(lot) ?? null;
  };
  const fffoOf = (p: any): { status: FffoStatus; refDate: string | null; gap: number | null; source: string } => {
    if (p.fffo_status) return { status: p.fffo_status as FffoStatus, refDate: p.fffo_ref_date ?? null, gap: p.fffo_gap_days ?? null, source: 'Saat scan' };
    const fum = p.fumigation_date || (hasIb ? ib.lookup(p.serial_number)?.fumigation_date_eff : null) || null;
    const c = checkFffo(fum, refOf(p.lot_code), hasIb);
    return { status: c.status, refDate: c.refDate, gap: c.gapDays, source: hasIb ? 'IB aktif (saat export)' : '-' };
  };
  const fffoPicks = picks.map((p: any) => ({ p, f: fffoOf(p) }));
  const fffoLot = new Map<string, { ok: number; bad: number; unk: number; maxGap: number }>();
  fffoPicks.forEach(({ p, f }) => {
    const c = fffoLot.get(p.lot_code) || { ok: 0, bad: 0, unk: 0, maxGap: 0 };
    if (f.status === 'OK') c.ok += 1; else if (f.status === 'NOT_FFFO') { c.bad += 1; c.maxGap = Math.max(c.maxGap, f.gap || 0); } else c.unk += 1;
    fffoLot.set(p.lot_code, c);
  });
  // Penilaian FFFO per LOT setelah picking (tidak tergantung urutan scan): masih adakah stok valid lebih tua yang tertinggal?
  const fumOfPick = (p: any): string | null => p.fumigation_date || (hasIb ? ib.lookup(p.serial_number)?.fumigation_date_eff : null) || null;
  const lotEval = new Map<string, FffoLotResult>();
  const evalLot = (lot: string) => {
    if (!lotEval.has(lot)) {
      const dates = picks.filter((p: any) => p.lot_code === lot).map(fumOfPick);
      lotEval.set(lot, evaluateLotFffo(dates, ib.rowsOfLot(lot), data.date, data.ib.limit, pickedSn, hasIb));
    }
    return lotEval.get(lot)!;
  };
  const fffoLotLabel = (lot: string, manual: number) => {
    const c = fffoLot.get(lot);
    const scanned = (c?.ok ?? 0) + (c?.bad ?? 0) + (c?.unk ?? 0);
    if (scanned === 0) return manual > 0 ? 'TIDAK DIKETAHUI (manual)' : '-';
    const e = evalLot(lot);
    const base = e.status === 'OK' ? 'SESUAI FFFO' : e.status === 'NOT_FFFO' ? 'TIDAK FFFO' : 'TIDAK DIKETAHUI';
    const extra = [c && c.unk > 0 && e.status !== 'UNKNOWN' ? `${c.unk} box tanpa data` : '', manual > 0 ? 'ada manual' : ''].filter(Boolean);
    return extra.length > 0 ? `${base} (${extra.join(', ')})` : base;
  };

  const dispatchIds = Array.from(new Set(rows.map(r => r.dispatchId).filter(Boolean)));
  let dispatches: any[] = [];
  if (dispatchIds.length > 0) {
    const { data: disp } = await supabase.from('vcp-op-outbound_dispatch_sessions').select('*').in('id', dispatchIds as number[]);
    dispatches = disp || [];
  }

  const summary = rows.map((r, i) => ({
    'No': i + 1, 'PO Number': r.po, 'Warehouse': r.wh, 'RIT (Arrival)': r.rit, 'Blend': r.blend,
    'Target (CT)': r.target, 'Monitoring Scan (CT)': r.scanned, 'Loaded (CT)': r.loaded,
    'Box Scan': r.boxes, 'Box Loaded': r.loadedBoxes, 'Box Bypass': r.bypassed,
    'Grouping': r.grouping.done ? 'DONE' : '-', 'Grouping At': t(r.grouping.at), 'Grouping By': r.grouping.by || '-',
    'QC': r.qc.done ? 'DONE' : '-', 'QC At': t(r.qc.at), 'QC By': r.qc.by || '-',
    'No. Mori': r.evidence.kainMori || '-', 'Foto Monitoring': `${r.evidence.photos}/3`,
    'Box Fumigasi > Batas': r.fumExpired, 'Box Tanpa Data Fumigasi': r.fumUnknown,
    'Status': STAGE_LABEL[r.stage], 'Catatan': r.notes.join('; '),
  }));

  const perLot = data.lots.map(l => ({
    'LOT': l.lot, 'Target Tanggal (CT)': l.target, 'Picking Total (CT)': l.picked, 'Picking Scan (CT)': l.scanCt, 'Picking Manual (CT)': l.manual, 'Picking (Box)': l.pickedBoxes, 'Box Fumigasi > Batas (picking)': l.fumExpired,
    'Selisih Picking (CT)': +(l.picked - l.target).toFixed(2), 'Monitoring Scan (CT)': l.scanned, 'Loaded (CT)': l.loaded, 'Status Picking': l.pickStatus,
    'FFFO (LOT)': fffoLotLabel(l.lot, l.manual),
    'Fumigasi Termuda Diambil': evalLot(l.lot).newestPicked ? fmtDate(evalLot(l.lot).newestPicked) : '-',
    'Stok Lebih Tua Tertinggal (Box)': evalLot(l.lot).olderLeftBoxes,
    'Fumigasi Tertua Tertinggal': evalLot(l.lot).olderLeftDate ? fmtDate(evalLot(l.lot).olderLeftDate) : '-',
    'Selisih (hr)': evalLot(l.lot).gapDays ?? '-',
    'Peringatan FFFO saat Scan (Box)': fffoLot.get(l.lot)?.bad ?? 0,
    'FFFO Tidak Diketahui (Box)': fffoLot.get(l.lot)?.unk ?? 0, 'FFFO Tidak Diketahui - Manual (CT)': l.manual,
    'Fumigasi Tertua Tersedia (IB aktif)': refOf(l.lot) ? fmtDate(refOf(l.lot)!.date) : '-',
    'Lokasi Fumigasi Tertua': refOf(l.lot)?.locations.join(', ') || '-',
  }));

  const perRit = data.rits.map(r => ({
    'RIT': r.rit, 'Warehouse': r.wh, 'Jumlah PO': r.poCount, 'Grouping Done': `${r.groupingDone}/${r.poCount}`, 'QC Done': `${r.qcDone}/${r.poCount}`,
    'Target (CT)': r.target, 'Scan (CT)': r.scanned, 'Loaded (CT)': r.loaded,
    'RIT Ke-': r.dispatch?.ritNumber || '-', 'Plat Nomor': r.dispatch?.vehicle || '-', 'Foto Dispatch': r.dispatch ? `${r.dispatch.photos}/4` : '-',
  }));

  const boxLogs = logs.filter(l => inScope(l.po_number, l.arrival_time)).map(l => ({
    'PO Number': l.po_number, 'RIT': l.arrival_time, 'Serial Number': l.serial_number, 'LOT Code': l.lot_code,
    'PMRUN': l.pmi_run_no, 'CASE ID': l.case_number, 'Net Wt (Kg)': l.net_weight_kg, 'Qty (CT)': qty(l.lot_code, l.net_weight_kg), 'Bypass': l.is_bypassed ? 'YES' : 'NO',
    'Scanned At': t(l.scanned_at), 'Scanned By': l.scanned_by || '-',
    'Status Loading': l.is_loaded ? 'LOADED' : 'PENDING', 'Loaded At': t(l.loaded_at), 'Loaded By': l.loaded_by || '-',
    'Tgl Fumigasi': l.fumigation_date || '-', 'Umur Fumigasi (hr)': l.aging_days ?? '-', 'Status Fumigasi': l.fum_status || '-',
  }));

  const stagingRows = staging.filter(m => inScope(m.po_number, m.arrival_time)).map(m => ({
    'PO Number': m.po_number, 'RIT': m.arrival_time, 'No. Mori': m.nomor_kain_mori,
    'Total Box Target': m.total_box, 'Serrico Qty Target': m.serrico_trap_qty,
    'Jam Inspeksi': `${m.inspection_date ?? ''} ${m.inspection_time ?? ''}`.trim(), 'Inspektor': m.inspected_by,
    'Link Foto Mori': m.photo_mori_url, 'Link Serrico Luar': m.photo_serrico_out_url, 'Link Serrico Dalam': m.photo_serrico_in_url,
  }));

  const dispatchRows = dispatches.map(d => ({
    'Dispatch ID': d.dispatch_code, 'Tgl Loading': d.dispatch_date, 'RIT Ke-': d.rit_number, 'Plat Nomor': d.vehicle_number, 'Checker Armada': d.created_by,
    'Foto Luar (Before)': d.photo_trap_out_before_url, 'Foto Dalam (Before)': d.photo_trap_in_before_url,
    'Foto Luar (After)': d.photo_trap_out_after_url, 'Foto Dalam (After)': d.photo_trap_in_after_url,
  }));

  const pickRows = fffoPicks.map(({ p, f }) => ({
    'WH': p.wh_id, 'Tanggal Order': p.order_date, 'LOT': p.lot_code, 'PMRUN': p.pmi_run_no, 'CASE ID': p.case_number,
    'Serial Number': p.serial_number, 'Net Wt (Kg)': p.net_weight_kg, 'Qty (CT)': qty(p.lot_code, p.net_weight_kg), 'Scanned At': t(p.scanned_at), 'Scanned By': p.scanned_by,
    'Tgl Fumigasi': p.fumigation_date || '-', 'Umur Fumigasi (hr)': p.aging_days ?? '-', 'Status Fumigasi': p.fum_status || '-',
    'Peringatan FFFO (per box)': FFFO_LABEL[f.status] || f.status, 'FFFO LOT': fffoLotLabel(p.lot_code, 0), 'Acuan Fumigasi Tertua': f.refDate ? fmtDate(f.refDate) : '-',
    'Selisih vs Acuan (hr)': f.gap ?? '-', 'Sumber FFFO': f.source,
  }));

  await writeWorkbook([
    { name: '1. Summary PO', rows: summary },
    { name: '2. Per LOT (Tanggal)', rows: perLot },
    { name: '3. Per RIT & Armada', rows: perRit },
    { name: '4. Box Tracking Logs', rows: boxLogs },
    { name: '5. Staging Evidence', rows: stagingRows },
    { name: '6. Armada Dispatch', rows: dispatchRows },
    { name: '7. Picking Logs', rows: pickRows },
    { name: '8. Picking Manual', rows: manualRows.map((m: any) => ({ 'WH': m.wh_id, 'Tanggal Order': m.order_date, 'LOT': m.lot_code, 'Qty Manual (CT)': m.qty_ct, 'Stok Valid IB saat input (CT)': m.eligible_ct ?? '-', 'Flag Fumigasi': m.fum_flag || '-', 'FFFO': 'Tidak diketahui (manual tanpa SN)', 'Fumigasi Tertua Tersedia (IB aktif)': refOf(m.lot_code) ? fmtDate(refOf(m.lot_code)!.date) : '-', 'Diinput Oleh': m.updated_by, 'Waktu': t(m.updated_at) })) },
  ], `Laporan_Lengkap_VCPOP_${data.date}_${data.wh}_RIT-${ritFilter.replace(/:/g, '')}.xlsx`);
}