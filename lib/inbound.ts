/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/inbound.ts - tipe, validasi dokumen inbound (Container + DN + Rit dari dokumen driver), parsing upload Excel
// dan rekonsiliasi per SKU. Pure: dipakai client dan server.
import { getVal, parseExcelDate } from './excel';
import { asTrip, asYmd, normRef, refKey, str } from './dock/validate';

// ---------------------------------------------------------------------------------------------------
// Tipe
// ---------------------------------------------------------------------------------------------------
export type DocStatus = 'OPEN' | 'CLOSED';
export type InputSource = 'UPLOAD' | 'MANUAL';

/** Baris view inbound_asn_summary + kolom header dokumen (digabung di server) */
export interface AsnSummary {
  asn_id: number; wh_id: string; asn_no: string; asn_date: string; status: DocStatus; created_at: string;
  lines: number; expected_qty: number; scanned_ct: number; scanned_boxes: number; exception_boxes: number; received_boxes: number;
  container_no: string | null; dn_no: string | null; trip_no: number | null; input_source: InputSource | null;
  notes: string | null; created_by: string | null; updated_by: string | null; updated_at: string | null;
}

export interface AsnItem {
  id?: number; asn_id: number; line_no: number; sku: string; description: string | null; expected_qty: number; uom: string;
}

export interface InboundLog {
  id: number; asn_id: number; serial_number: string; lot_code: string; pmi_run_no: string | null; case_number: string | null;
  gross_weight_kg: number | null; net_weight_kg: number; is_exception: boolean; exception_reason: string | null;
  scanned_by: string; scanned_at: string; wms_received_at: string | null; wms_received_by: string | null;
}

export interface DocItemInput { sku: string; description: string; expected_qty: number; uom: string }

export interface DocInput {
  wh_id: string; container_no: string; dn_no: string; trip_no: number | null; doc_date: string; notes: string;
  items: DocItemInput[];
}

export const MAX_ITEMS_PER_DOC = 200;
export const MAX_IMPORT_DOCS = 300;
export const MAX_IMPORT_ROWS = 5000;

export const r2 = (n: number) => +Number(n).toFixed(2);

// ---------------------------------------------------------------------------------------------------
// Kunci & label dokumen
// ---------------------------------------------------------------------------------------------------
/** Kunci dokumen (disimpan di inbound_asn.asn_no): "TCLU-123 4567" + "dn 001" -> "TCLU1234567/DN001" */
export const docKey = (container: string, dn: string) => `${refKey(container)}/${refKey(dn)}`;

/** Dokumen lama (sebelum container/DN) tidak punya container_no */
export const isLegacy = (a: Pick<AsnSummary, 'container_no'>) => !a.container_no;

/** Label singkat untuk toast, nama file, pesan exception */
export function docLabel(a: Pick<AsnSummary, 'container_no' | 'dn_no' | 'trip_no' | 'asn_no'>): string {
  if (!a.container_no) return `ASN ${a.asn_no}`;
  return `${a.container_no} · DN ${a.dn_no}${a.trip_no ? ` · Rit ${a.trip_no}` : ''}`;
}

export const SOURCE_LABEL: Record<InputSource, string> = { UPLOAD: 'Upload', MANUAL: 'Manual' };

// ---------------------------------------------------------------------------------------------------
// Validasi
// ---------------------------------------------------------------------------------------------------
type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const normSku = (v: any) => str(v).toUpperCase().replace(/\s+/g, '');
export const normWh = (v: any) => str(v).toUpperCase().replace(/\s+/g, '');

/** Qty BOX: angka > 0, maksimal 2 desimal (pecahan untuk half bale) */
export function asQty(v: any): number | null {
  const s = str(v).replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 100000 ? r2(n) : null;
}

/** SKU sama dalam satu dokumen dijumlahkan, urutan pertama dipertahankan */
export function mergeItems(items: DocItemInput[]): DocItemInput[] {
  const m = new Map<string, DocItemInput>();
  items.forEach(it => {
    const ex = m.get(it.sku);
    if (ex) { ex.expected_qty = r2(ex.expected_qty + it.expected_qty); if (!ex.description && it.description) ex.description = it.description; }
    else m.set(it.sku, { ...it });
  });
  return Array.from(m.values());
}

/** Validasi header dokumen (tanpa item). Dipakai form manual, PATCH header, dan upload. */
export function parseDocHeader(raw: any): Result<Omit<DocInput, 'items'>> {
  const wh_id = normWh(raw?.wh_id);
  const container_no = normRef(raw?.container_no);
  const dn_no = normRef(raw?.dn_no);
  const tripRaw = str(raw?.trip_no);
  const trip_no = asTrip(tripRaw);
  const doc_date = asYmd(raw?.doc_date);
  const notes = str(raw?.notes).slice(0, 500);

  if (!wh_id) return { ok: false, error: 'Warehouse (WHID) wajib diisi.' };
  if (wh_id.length > 20) return { ok: false, error: 'WHID terlalu panjang.' };
  if (!refKey(container_no)) return { ok: false, error: 'No. Container wajib diisi.' };
  if (container_no.length > 40) return { ok: false, error: 'No. Container terlalu panjang.' };
  if (!refKey(dn_no)) return { ok: false, error: 'No. DN wajib diisi.' };
  if (dn_no.length > 60) return { ok: false, error: 'No. DN terlalu panjang.' };
  // Ritase boleh kosong: untuk bongkar urutan kedatangan sering belum diketahui
  if (tripRaw && trip_no === null) return { ok: false, error: `Ritase "${tripRaw}" tidak valid (angka bulat 1-999).` };
  if (!doc_date) return { ok: false, error: 'Tanggal wajib diisi (YYYY-MM-DD).' };
  return { ok: true, value: { wh_id, container_no, dn_no, trip_no, doc_date, notes } };
}

/** Validasi item SKU (dijumlahkan per SKU) */
export function parseDocItems(raw: any): Result<DocItemInput[]> {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'Minimal 1 SKU.' };
  const items: DocItemInput[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const sku = normSku(r?.sku);
    if (!sku) return { ok: false, error: `SKU baris ${i + 1} kosong.` };
    if (sku.length > 30) return { ok: false, error: `SKU "${sku}" terlalu panjang.` };
    const qty = asQty(r?.expected_qty);
    if (qty === null) return { ok: false, error: `Qty SKU ${sku} harus angka > 0.` };
    items.push({ sku, description: str(r?.description).slice(0, 200), expected_qty: qty, uom: str(r?.uom).toUpperCase().slice(0, 10) || 'BOX' });
  }
  const merged = mergeItems(items);
  if (merged.length > MAX_ITEMS_PER_DOC) return { ok: false, error: `Maksimal ${MAX_ITEMS_PER_DOC} SKU per dokumen.` };
  return { ok: true, value: merged };
}

export function parseDocInput(raw: any): Result<DocInput> {
  const h = parseDocHeader(raw);
  if (!h.ok) return h;
  const it = parseDocItems(raw?.items);
  if (!it.ok) return it;
  return { ok: true, value: { ...h.value, items: it.value } };
}

// ---------------------------------------------------------------------------------------------------
// Upload Excel (banyak dokumen dalam satu file)
// ---------------------------------------------------------------------------------------------------
const COL = {
  container: ['container no', 'container', 'no container', 'no. container', 'container_no', 'kontainer', 'no kontainer', 'no. kontainer'],
  dn: ['dn no', 'dn', 'no dn', 'no. dn', 'dn_no', 'delivery note', 'surat jalan', 'no surat jalan', 'no. surat jalan', 'sj', 'no sj'],
  trip: ['rit', 'ritase', 'no rit', 'no. rit', 'trip', 'trip no', 'trip_no', 'bongkaran ke', 'bongkaran'],
  date: ['tanggal', 'date', 'tgl', 'doc_date', 'tanggal sj'],
  wh: ['whid', 'wh_id', 'wh', 'warehouse'],
  sku: ['sku', 'lot', 'lot_code', 'lot code'],
  qty: ['qty (box)', 'qty', 'expected qty', 'expected_qty', 'jumlah', 'qty box'],
  desc: ['deskripsi', 'description', 'sku descr(l)', 'sku descr', 'desc'],
  uom: ['uom', 'pack uom', 'satuan'],
};

export const DOC_TEMPLATE = [
  { Tanggal: '2026-12-04', 'Container No': 'TCLU1234567', 'DN No': 'DN-0001', Rit: 1, SKU: 'LQ8516', 'Qty (BOX)': 18, Deskripsi: 'LQ8516-Krosok', UOM: 'BOX', WHID: 'HMS' },
  { Tanggal: '2026-12-04', 'Container No': 'TCLU1234567', 'DN No': 'DN-0001', Rit: 1, SKU: 'LB2370', 'Qty (BOX)': 20, Deskripsi: '', UOM: 'BOX', WHID: 'HMS' },
  { Tanggal: '2026-12-04', 'Container No': 'MSKU7654321', 'DN No': 'DN-0002', Rit: 2, SKU: 'LQ8516', 'Qty (BOX)': 40, Deskripsi: '', UOM: 'BOX', WHID: 'HMS' },
];

const hasCol = (rows: Record<string, any>[], keys: string[]) =>
  rows.some(r => Object.keys(r).some(k => keys.includes(k.trim().toLowerCase())));

/** Tanggal dari sel Excel (serial / teks) -> YYYY-MM-DD, atau '' kalau kosong */
function cellDate(v: any): string {
  if (v === '' || v === null || v === undefined) return '';
  const s = parseExcelDate(v);
  const dmy = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s); // 04-12-2026 -> 2026-12-04
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return s;
}

export interface ParsedUpload {
  /** false = file tidak punya kolom Container/DN (mis. export WMS lama): semua baris = 1 dokumen, header diisi di layar */
  hasDocColumns: boolean;
  docs: (DocInput & { rows: number[] })[];
  rowErrors: { row: number; error: string }[];
  skipped: number;
}

/**
 * Kelompokkan baris Excel per WH + Container + DN. Baris Excel ke-n = n + 2 (header di baris 1).
 * `defaults` mengisi WH/tanggal/rit kalau kolomnya kosong.
 */
export function parseDocRows(raw: Record<string, any>[], defaults: { wh_id: string; doc_date: string; trip_no?: string | number }): ParsedUpload {
  const hasDocColumns = hasCol(raw, COL.container) && hasCol(raw, COL.dn);
  const rowErrors: { row: number; error: string }[] = [];
  const groups = new Map<string, { header: any; rows: number[]; items: any[] }>();
  let skipped = 0;

  raw.forEach((row, i) => {
    const rowNo = i + 2;
    const sku = getVal(row, COL.sku);
    const qty = getVal(row, COL.qty);
    if (!str(sku) && !str(qty)) { skipped += 1; return; } // baris kosong / total

    const header = {
      wh_id: str(getVal(row, COL.wh)) || defaults.wh_id,
      container_no: hasDocColumns ? getVal(row, COL.container) : '',
      dn_no: hasDocColumns ? getVal(row, COL.dn) : '',
      trip_no: str(getVal(row, COL.trip)) || str(defaults.trip_no),
      doc_date: cellDate(getVal(row, COL.date)) || defaults.doc_date,
    };
    const key = hasDocColumns ? `${normWh(header.wh_id)}|${docKey(str(header.container_no), str(header.dn_no))}` : 'single';
    const g = groups.get(key);
    if (!g) { groups.set(key, { header, rows: [rowNo], items: [{ sku, expected_qty: qty, description: getVal(row, COL.desc), uom: getVal(row, COL.uom), rowNo }] }); return; }
    if (hasDocColumns) {
      if (asTrip(header.trip_no) !== asTrip(g.header.trip_no)) rowErrors.push({ row: rowNo, error: 'Rit berbeda untuk Container+DN yang sama.' });
      else if (asYmd(header.doc_date) !== asYmd(g.header.doc_date)) rowErrors.push({ row: rowNo, error: 'Tanggal berbeda untuk Container+DN yang sama.' });
    }
    g.rows.push(rowNo);
    g.items.push({ sku, expected_qty: qty, description: getVal(row, COL.desc), uom: getVal(row, COL.uom), rowNo });
  });

  const docs: ParsedUpload['docs'] = [];
  groups.forEach(g => {
    // Validasi per baris dulu supaya nomor baris error tepat
    let bad = false;
    g.items.forEach(it => {
      const one = parseDocItems([it]);
      if (!one.ok) { bad = true; rowErrors.push({ row: it.rowNo, error: one.error.replace(' baris 1', '') }); }
    });
    if (hasDocColumns) {
      const h = parseDocHeader(g.header);
      if (!h.ok) { rowErrors.push({ row: g.rows[0], error: h.error }); return; }
      if (bad) return;
      const it = parseDocItems(g.items);
      if (!it.ok) { rowErrors.push({ row: g.rows[0], error: it.error }); return; }
      docs.push({ ...h.value, items: it.value, rows: g.rows });
    } else if (!bad) {
      // Header diisi user di layar preview
      const it = parseDocItems(g.items);
      if (!it.ok) { rowErrors.push({ row: g.rows[0], error: it.error }); return; }
      docs.push({ wh_id: normWh(g.header.wh_id), container_no: '', dn_no: '', trip_no: asTrip(g.header.trip_no), doc_date: asYmd(g.header.doc_date) || defaults.doc_date, notes: '', items: it.value, rows: g.rows });
    }
  });

  rowErrors.sort((a, b) => a.row - b.row);
  return { hasDocColumns, docs, rowErrors, skipped };
}

// ---------------------------------------------------------------------------------------------------
// Rekonsiliasi per SKU
// ---------------------------------------------------------------------------------------------------
export type LotStatus = 'OPEN' | 'PARTIAL' | 'DONE' | 'OVER' | 'DI LUAR SJ';

export interface LotRow {
  sku: string; description: string; expected: number; scannedCt: number; boxes: number;
  exceptions: number; received: number; status: LotStatus; inAsn: boolean;
}

export function buildLotRows(items: AsnItem[], logs: InboundLog[], std: (lot: string) => number): LotRow[] {
  const exp = new Map<string, AsnItem>();
  items.forEach(i => exp.set(i.sku, i));
  const agg = new Map<string, { ct: number; boxes: number; ex: number; rec: number }>();
  logs.forEach(l => {
    const a = agg.get(l.lot_code) || { ct: 0, boxes: 0, ex: 0, rec: 0 };
    a.ct += Number(l.net_weight_kg) / std(l.lot_code); a.boxes += 1;
    if (l.is_exception) a.ex += 1;
    if (l.wms_received_at) a.rec += 1;
    agg.set(l.lot_code, a);
  });
  const skus = Array.from(new Set([...exp.keys(), ...agg.keys()]));
  const rows = skus.map(sku => {
    const it = exp.get(sku);
    const a = agg.get(sku) || { ct: 0, boxes: 0, ex: 0, rec: 0 };
    const expected = Number(it?.expected_qty || 0);
    const scannedCt = r2(a.ct);
    let status: LotStatus;
    if (!it) status = 'DI LUAR SJ';
    else if (scannedCt > expected + 0.05) status = 'OVER';
    else if (scannedCt >= expected - 0.05) status = 'DONE';
    else if (scannedCt > 0) status = 'PARTIAL';
    else status = 'OPEN';
    return { sku, description: it?.description || '', expected, scannedCt, boxes: a.boxes, exceptions: a.ex, received: a.rec, status, inAsn: !!it };
  });
  return rows.sort((x, y) => Number(y.inAsn) - Number(x.inAsn) || x.sku.localeCompare(y.sku));
}

// Urutan tampil di tab Receive: LOT, lalu nomor case (numerik), lalu waktu scan
export function sortForReceive(logs: InboundLog[]): InboundLog[] {
  return [...logs].sort((a, b) =>
    a.lot_code.localeCompare(b.lot_code) ||
    (parseInt(a.case_number || '0', 10) || 0) - (parseInt(b.case_number || '0', 10) || 0) ||
    String(a.scanned_at).localeCompare(String(b.scanned_at)));
}

/** Persentase pemenuhan dokumen untuk kartu daftar */
export const docPct = (a: Pick<AsnSummary, 'scanned_ct' | 'expected_qty'>) =>
  a.expected_qty > 0 ? Math.round((Number(a.scanned_ct) / Number(a.expected_qty)) * 100) : 0;
