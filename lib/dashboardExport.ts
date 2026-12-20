/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/dashboardExport.ts - export Excel multi-sheet dari dashboard
import { api } from './apiClient';
import { writeWorkbook } from './excel';
import { STAGE_LABEL } from './stageLabels';
import { DEFAULT_STD_NET, qtyCt } from './sku';
import type { DashboardData, PoRow } from './dashboardData';

const t = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('id-ID') : '-');

/** Kolom hasil penimbangan box SFP (kosong untuk box yang tidak ditimbang / bukan SFP) */
export const sfpCols = (l: any) => ({
  'Berat Aktual Timbang (Kg)': l.sfp_actual_weight_kg ?? '',
  'Berat Aktual Net (Kg)': l.sfp_actual_net_kg ?? '',
  'Status Timbang': l.sfp_weigh_status || '',
});

export async function exportDashboardExcel(data: DashboardData, rows: PoRow[], ritFilter: string, sku: Map<string, number> = new Map()) {
  // Qty (CT) per box = net scan / net standar SKU Master (sama dengan perhitungan dashboard)
  const qty = (lot: string, netKg: any) => qtyCt(Number(netKg) || 0, sku.get(lot) || DEFAULT_STD_NET);
  const poList = Array.from(new Set(rows.map(r => r.po)));
  const inScope = (po: string, rit: string) => rows.some(r => r.po === po && (r.rit === rit || (r.rit === '-' && !rit)));

  const dispatchIds = Array.from(new Set(rows.map(r => r.dispatchId).filter(Boolean))) as number[];
  const { logs, staging, picks, manualRows, dispatches } = await api<{ logs: any[]; staging: any[]; picks: any[]; manualRows: any[]; dispatches: any[] }>(
    '/api/dashboard/export', { method: 'POST', json: { date: data.date, wh: data.wh, pos: poList, dispatchIds } });

  // WH (referensi gudang) per PO + RIT dan per armada, supaya tiap sheet bisa difilter per WH
  const whOfPair = new Map(rows.map(r => [`${r.po}|${r.rit === '-' ? '' : r.rit}`, r.wh]));
  const whOfLog = (po: string, rit: string) => whOfPair.get(`${po}|${rit || ''}`) || '-';
  const whOfDispatch = new Map(rows.filter(r => r.dispatchId).map(r => [r.dispatchId as number, r.wh]));
  const yn = (v: boolean) => (v ? 'YA' : 'TIDAK');

  const summary = rows.map((r, i) => ({
    'No': i + 1, 'No. PO': r.po, 'WH': r.wh, 'RIT (ETA)': r.rit, 'Blend': r.blend,
    'Target (CT)': r.target, 'Scan Monitoring (CT)': r.scanned, 'Muat (CT)': r.loaded,
    'Boks Scan': r.boxes, 'Boks Muat': r.loadedBoxes, 'Boks Bypass': r.bypassed,
    'Grouping': r.grouping.done ? 'SELESAI' : '-', 'Waktu Grouping': t(r.grouping.at), 'Grouping Oleh': r.grouping.by || '-',
    'QC': r.qc.done ? 'SELESAI' : '-', 'Waktu QC': t(r.qc.at), 'QC Oleh': r.qc.by || '-',
    'No. Kain Mori': r.evidence.kainMori || '-', 'Foto Monitoring': `${r.evidence.photos}/3`,
    'Boks Fumigasi > Batas': r.fumExpired, 'Boks Tanpa Data Fumigasi': r.fumUnknown,
    'Status': STAGE_LABEL[r.stage], 'Catatan': r.notes.join('; '),
  }));

  const perLot = data.lots.map(l => ({
    'WH': data.wh === 'ALL' ? 'Semua' : data.wh,
    'LOT': l.lot, 'Target Tanggal (CT)': l.target, 'Picking Total (CT)': l.picked, 'Picking Scan (CT)': l.scanCt, 'Picking Manual (CT)': l.manual, 'Picking (Boks)': l.pickedBoxes, 'Boks Fumigasi > Batas (picking)': l.fumExpired,
    'Selisih Picking (CT)': +(l.picked - l.target).toFixed(2), 'Scan Monitoring (CT)': l.scanned, 'Muat (CT)': l.loaded, 'Status Picking': l.pickStatus,
  }));

  const perRit = data.rits.map(r => ({
    'RIT (ETA)': r.rit, 'WH': r.wh, 'Jumlah PO': r.poCount, 'Grouping Selesai': `${r.groupingDone}/${r.poCount}`, 'QC Selesai': `${r.qcDone}/${r.poCount}`,
    'Target (CT)': r.target, 'Scan (CT)': r.scanned, 'Muat (CT)': r.loaded,
    'RIT Ke-': r.dispatch?.ritNumber || '-', 'Plat Nomor': r.dispatch?.vehicle || '-', 'Foto Armada': r.dispatch ? `${r.dispatch.photos}/4` : '-',
  }));

  const boxLogs = logs.filter(l => inScope(l.po_number, l.arrival_time)).map(l => ({
    'No. PO': l.po_number, 'WH': whOfLog(l.po_number, l.arrival_time), 'RIT': l.arrival_time, 'Serial Number': l.serial_number, 'Kode LOT': l.lot_code,
    'PMRUN': l.pmi_run_no, 'CASE ID': l.case_number, 'Berat Net (Kg)': l.net_weight_kg, 'Qty (CT)': qty(l.lot_code, l.net_weight_kg),
    ...sfpCols(l), 'Bypass': yn(l.is_bypassed),
    'Waktu Scan': t(l.scanned_at), 'Scan Oleh': l.scanned_by || '-',
    'Status Muat': l.is_loaded ? 'SUDAH MUAT' : 'BELUM MUAT', 'Waktu Muat': t(l.loaded_at), 'Muat Oleh': l.loaded_by || '-',
    'Tgl Fumigasi': l.fumigation_date || '-', 'Umur Fumigasi (hr)': l.aging_days ?? '-', 'Status Fumigasi': l.fum_status || '-',
  }));

  const stagingRows = staging.filter(m => inScope(m.po_number, m.arrival_time)).map(m => ({
    'No. PO': m.po_number, 'WH': whOfLog(m.po_number, m.arrival_time), 'RIT': m.arrival_time, 'No. Kain Mori': m.nomor_kain_mori,
    'Target Total Boks': m.total_box, 'Target Qty Serrico': m.serrico_trap_qty,
    'Jam Inspeksi': `${m.inspection_date ?? ''} ${m.inspection_time ?? ''}`.trim(), 'Inspektor': m.inspected_by,
    'Link Foto Kain Mori': m.photo_mori_url, 'Link Serrico Luar': m.photo_serrico_out_url, 'Link Serrico Dalam': m.photo_serrico_in_url,
  }));

  const dispatchRows = dispatches.map(d => ({
    'ID Armada': d.dispatch_code, 'WH': whOfDispatch.get(Number(d.id)) || '-', 'Tgl Muat': d.dispatch_date, 'RIT Ke-': d.rit_number, 'Plat Nomor': d.vehicle_number, 'Checker Armada': d.created_by,
    'Foto Luar (Sebelum)': d.photo_trap_out_before_url, 'Foto Dalam (Sebelum)': d.photo_trap_in_before_url,
    'Foto Luar (Sesudah)': d.photo_trap_out_after_url, 'Foto Dalam (Sesudah)': d.photo_trap_in_after_url,
  }));

  const pickRows = picks.map((p: any) => ({
    'WH': p.wh_id, 'Tanggal Order': p.order_date, 'LOT': p.lot_code, 'PMRUN': p.pmi_run_no, 'CASE ID': p.case_number,
    'Serial Number': p.serial_number, 'Berat Net (Kg)': p.net_weight_kg, 'Qty (CT)': qty(p.lot_code, p.net_weight_kg), 'Waktu Scan': t(p.scanned_at), 'Scan Oleh': p.scanned_by,
    'Tgl Fumigasi': p.fumigation_date || '-', 'Umur Fumigasi (hr)': p.aging_days ?? '-', 'Status Fumigasi': p.fum_status || '-',
  }));

  await writeWorkbook([
    { name: '1. Ringkasan PO', rows: summary },
    { name: '2. Per LOT (Tanggal)', rows: perLot },
    { name: '3. Per RIT & Armada', rows: perRit },
    { name: '4. Log Pelacakan Boks', rows: boxLogs },
    { name: '5. Bukti Staging', rows: stagingRows },
    { name: '6. Data Armada', rows: dispatchRows },
    { name: '7. Log Picking', rows: pickRows },
    { name: '8. Picking Manual', rows: manualRows.map((m: any) => ({ 'WH': m.wh_id, 'Tanggal Order': m.order_date, 'LOT': m.lot_code, 'Qty Manual (CT)': m.qty_ct, 'Stok Valid IB saat input (CT)': m.eligible_ct ?? '-', 'Flag Fumigasi': m.fum_flag || '-', 'Diinput Oleh': m.updated_by, 'Waktu': t(m.updated_at) })) },
  ], `Laporan_Lengkap_VCPOP_${data.date}_${data.wh}_RIT-${ritFilter.replace(/:/g, '')}.xlsx`);
}