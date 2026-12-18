// lib/reports/sfpOutboundSheet.ts - SERVER ONLY. Sheet "Outbound Report" format SFP (dengan hasil penimbangan box),
// mengikuti referensi Rpt_Outbound_<DN>_<tanggal>.xlsx: info report di A1:B5, header kolom di baris 7, 1 baris per box.
// Dipakai export penimbangan SFP (1 sheet per PO + ETA) dan Export Rekap Pengiriman di dashboard (sheet "Outbound Report SFP").
import 'server-only';
import type ExcelJS from 'exceljs';
import { parseHMSBarcode } from '@/lib/utils';
import { recordCalc, type SfpRecord } from '@/lib/sfpWeighing';
import type { BoxRow } from './outboundReport';

export const SFP_OB_HEADERS = [
  'PO No', 'Serial No', 'Item', 'Case No', 'PM Run', 'Grade Code', 'Gross Weight', 'Net Weight', 'Moisture',
  'Zone Group', 'Zone', 'Location', 'Fumigation Date', 'Aging Fumigation',
  'Actual Weight', 'Carton Weight', 'Actual Net Weight', 'GAP', 'GAP (%)', 'Tolerance (%)', 'Tolerance (Weight)', 'Top', 'Bottom', 'Status',
] as const;
// Lebar kolom sama dengan file referensi
const WIDTHS = [13.8, 33.8, 10.8, 10, 9, 12.8, 14.8, 12.8, 10.8, 12.8, 10.8, 20.8, 17.8, 18.8, 15.8, 14, 19.8, 10.8, 10, 15.8, 20.8, 10.8, 10, 12];
export const SFP_HEADER_ROW = 7;
export const NOT_WEIGHED = 'BELUM TIMBANG';

const NAVY = 'FF1F4E79';
const FONT = { name: 'Calibri', size: 10 } as const;

export interface SfpObRow {
  po: string; rit: string; wh: string; serial: string; item: string; caseNo: string; pmRun: string; grade: string;
  gross: number | ''; net: number | ''; moisture: string; zoneGroup: string; zone: string; location: string;
  fumDate: string; aging: number | ''; rec: SfpRecord | null;
}

const ddmmyyyy = (ymd: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
export const reportDateLabel = ddmmyyyy;
const key = (po: string, rit: string, sn: string) => `${po}|${rit}|${sn.toUpperCase()}`;

/** Satu baris box: data SN + lokasi/fumigasi dari BoxRow (scan outbound) kalau ada, ditambah hasil timbang kalau ada */
function toRow(box: BoxRow | undefined, rec: SfpRecord | null, po: string, rit: string, wh: string, sn: string): SfpObRow {
  const p = parseHMSBarcode(sn);
  const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '' : Number(v));
  const location = box?.location || '';
  const parts = location.split('-');
  return {
    po, rit, wh, serial: sn,
    item: p.isValid ? p.lotCode : rec?.item || box?.item || '',
    caseNo: p.isValid ? p.caseNo : box?.caseNo || '',
    pmRun: p.isValid ? p.pmiRunNo : box?.pmRun || '',
    grade: p.isValid ? p.gradeCode : box?.grade || '',
    gross: rec ? num(rec.gross_weight_kg) : p.isValid ? p.grossWeight : num(box?.gross),
    net: rec ? num(rec.net_weight_kg) : p.isValid ? p.netWeight : num(box?.netKg),
    moisture: sn.length >= 26 ? sn.slice(22, 26) : box?.moisture || '',
    zoneGroup: box?.zoneGroup || '',
    // Zone = segmen ke-2 lokasi (PM01-SFP01-B020-01 -> SFP01), sama dengan report referensi
    zone: parts.length >= 3 ? parts[1] : box?.zoneId || '',
    location,
    fumDate: ddmmyyyy(box?.fumDate), aging: box?.agingDays ?? '',
    rec,
  };
}

/** Semua box SFP hasil scan (urutan scan) + hasil timbangnya; box ditimbang tapi tidak ada di scan ikut di belakang */
export function sfpRowsFromBoxes(boxes: BoxRow[], recs: SfpRecord[]): SfpObRow[] {
  const recOf = new Map(recs.map(r => [key(r.po_number, r.arrival_time, r.serial_number), r]));
  const used = new Set<string>();
  const out = boxes.map(b => {
    const k = key(b.po, b.arrivalTime, b.serial);
    const rec = recOf.get(k) || null;
    if (rec) used.add(k);
    return toRow(b, rec, b.po, b.arrivalTime, b.wh, b.serial);
  });
  recs.filter(r => !used.has(key(r.po_number, r.arrival_time, r.serial_number)))
    .forEach(r => out.push(toRow(undefined, r, r.po_number, r.arrival_time, r.wh_id, r.serial_number)));
  return out;
}

/** Hanya box yang sudah ditimbang (urutan waktu timbang), lokasi/fumigasi diambil dari BoxRow kalau ada */
export function sfpRowsFromRecords(recs: SfpRecord[], boxes: BoxRow[]): SfpObRow[] {
  const boxOf = new Map(boxes.map(b => [key(b.po, b.arrivalTime, b.serial), b]));
  return [...recs].sort((a, b) => a.weighed_at.localeCompare(b.weighed_at) || a.id - b.id)
    .map(r => toRow(boxOf.get(key(r.po_number, r.arrival_time, r.serial_number)), r, r.po_number, r.arrival_time, r.wh_id, r.serial_number));
}

const pct = (v: number) => `${v.toFixed(2)}%`;

/** Tulis sheet lengkap. Bisa dipakai di workbook biasa maupun streaming (row.commit() aman di keduanya). */
export function writeSfpOutboundSheet(
  ws: ExcelJS.Worksheet, rows: SfpObRow[],
  info: { owner: string; reportDate: string; dn: string },
) {
  ws.columns = WIDTHS.map(width => ({ width }));
  const infoRows: [string, string][] = [
    ['Report Name', 'Outbound Report'], ['Owner', info.owner], ['Report Date', info.reportDate], ['DN No', info.dn], ['Total', `${rows.length} BOX`],
  ];
  infoRows.forEach(([k, v]) => {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { ...FONT, bold: true, color: { argb: NAVY } };
    r.getCell(1).alignment = { horizontal: 'right' };
    r.getCell(2).font = { ...FONT };
    r.getCell(2).alignment = { horizontal: 'left' };
    r.commit();
  });
  ws.addRow([]).commit();

  const head = ws.addRow([...SFP_OB_HEADERS]);
  head.height = 18;
  head.eachCell(c => {
    c.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  head.commit();
  ws.autoFilter = { from: { row: SFP_HEADER_ROW, column: 1 }, to: { row: SFP_HEADER_ROW, column: SFP_OB_HEADERS.length } };

  for (const b of rows) {
    const c = b.rec ? recordCalc(b.rec) : null;
    const weighed = !!b.rec && !!c;
    const status = weighed ? b.rec!.status : NOT_WEIGHED;
    const row = ws.addRow([
      b.po, b.serial, b.item, b.caseNo, b.pmRun, b.grade, b.gross, b.net, b.moisture, b.zoneGroup, b.zone, b.location, b.fumDate, b.aging,
      weighed ? Number(b.rec!.actual_weight_kg) : '', c?.cartonWeight ?? '', c?.actualNetWeight ?? '', c?.gap ?? '',
      c ? pct(c.gapPct) : '', b.rec ? pct(Number(b.rec.tolerance_pct)) : '', c?.toleranceWeight ?? '', c?.top ?? '', c?.bottom ?? '', status,
    ]);
    row.eachCell({ includeEmpty: true }, cell => {
      cell.font = { ...FONT };
      cell.alignment = { horizontal: 'center' };
      cell.numFmt = '0.00';
    });
    const st = row.getCell(SFP_OB_HEADERS.length);
    if (status === 'OK') st.font = { ...FONT, bold: true, color: { argb: NAVY } };
    else if (status === 'NOT OK') {
      st.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } };
      st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDC2626' } };
      for (let j = 15; j < SFP_OB_HEADERS.length; j++) {
        row.getCell(j).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(j).font = { ...FONT, color: { argb: 'FFB91C1C' } };
      }
    } else st.font = { ...FONT, italic: true, color: { argb: 'FF9CA3AF' } };
    row.commit();
  }
  ws.commit?.();
}


/** Sheet daftar foto evidence penimbangan (per TANGGAL-PO-RIT), link bisa diklik */
export function writeSfpPhotoSheet(ws: ExcelJS.Worksheet, photos: { arrival_date: string | null; po_number: string; arrival_time: string; category: string; photo_url: string; taken_by: string | null; created_at: string }[]) {
  ws.columns = [{ width: 12 }, { width: 14 }, { width: 8 }, { width: 16 }, { width: 18 }, { width: 18 }, { width: 14 }];
  const head = ws.addRow(['Tanggal', 'PO No', 'ETA', 'Jenis Foto', 'Waktu Upload (WIB)', 'Oleh', 'Foto']);
  head.eachCell(c => {
    c.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  });
  head.commit();
  const sorted = [...photos].sort((a, b) => `${a.po_number}|${a.arrival_time}|${a.created_at}`.localeCompare(`${b.po_number}|${b.arrival_time}|${b.created_at}`));
  for (const p of sorted) {
    const r = ws.addRow([
      ddmmyyyy(p.arrival_date), p.po_number, p.arrival_time.slice(0, 5), p.category === 'BOTTOM' ? 'Bottom' : 'Timbangan',
      new Date(p.created_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }), p.taken_by || '',
      { text: 'Lihat foto', hyperlink: p.photo_url },
    ]);
    r.eachCell(c => { c.font = { ...FONT }; });
    r.getCell(7).font = { ...FONT, color: { argb: 'FF0563C1' }, underline: true };
    r.commit();
  }
  ws.commit?.();
}
