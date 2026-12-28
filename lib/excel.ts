/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/excel.ts - parsing Excel/CSV + template + tulis workbook (SheetJS dimuat dinamis, hanya di browser)

export function parseExcelDate(val: any): string {
  if (!val && val !== 0) return new Date().toISOString().split('T')[0];
  if (typeof val === 'string' && (val.includes('-') || val.includes('/'))) return val.replace(/\//g, '-');
  const num = parseFloat(val);
  if (!isNaN(num) && num > 10000) {
    const utcDays = num - 25569;
    return new Date(utcDays * 86400 * 1000).toISOString().split('T')[0];
  }
  return String(val);
}

export function parseExcelTime(val: any): string {
  if (!val && val !== 0) return '06:00:00';
  if (typeof val === 'string' && val.includes(':')) return val.length === 5 ? `${val}:00` : val;
  const num = parseFloat(val);
  if (!isNaN(num) && num >= 0 && num < 1) {
    const total = Math.round(num * 86400);
    const h = String(Math.floor(total / 3600)).padStart(2, '0');
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }
  return String(val);
}

// Cari nilai kolom dengan beberapa kemungkinan nama header (case-insensitive)
export function getVal(row: Record<string, any>, keys: string[]): any {
  for (const k of keys) {
    const found = Object.keys(row).find(rk => rk.trim().toLowerCase() === k.toLowerCase());
    if (found && row[found] !== undefined) return row[found];
  }
  return '';
}

export async function readFirstSheet(file: File): Promise<Record<string, any>[]> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }) as Record<string, any>[];
}

/**
 * Seperti readFirstSheet, ditambah nomor baris di file dan `source` = isi sel seperti tertulis.
 * Di file teks (CSV) SheetJS mengubah "12,5" menjadi 125; `source` tetap "12,5". Di Excel `source` sama dengan `row`.
 */
export async function readFirstSheetRows(file: File): Promise<{ no: number; row: Record<string, any>; source: Record<string, any> }[]> {
  const XLSX = await import('xlsx');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const wb = XLSX.read(bytes, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '' }) as Record<string, any>[];
  const isExcel = (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03) || (bytes[0] === 0xd0 && bytes[1] === 0xcf); // .xlsx (zip) / .xls
  const source = isExcel ? rows : XLSX.utils.sheet_to_json(ws, { defval: '', raw: false }) as Record<string, any>[];
  return rows.map((row, i) => ({ no: Number(row.__rowNum__) + 1, row, source: source[i] }));
}

/**
 * Qty dari sel Excel / CSV. Angka asli dipakai apa adanya; teks memakai penulisan Indonesia ("12,5" = 12.5).
 * null = kosong, bukan angka, nol / minus, atau bisa dibaca dua cara ("1.250" / "1,250" = 1250 atau 1,25).
 */
export function parseQtyCell(v: unknown): number | null {
  let n = NaN;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    const s = v.trim();
    if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(s)) return null;
    if (/^\d+([.,]\d+)?$/.test(s)) n = Number(s.replace(',', '.'));
    else if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));
  }
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Baca sheet dengan nama tertentu (tidak peka huruf besar/kecil); kalau tidak ada, sheet pertama */
export async function readNamedSheet(file: File, name: string): Promise<{ sheet: string; rows: Record<string, any>[] }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
  const sheet = wb.SheetNames.find(n => n.trim().toLowerCase() === name.toLowerCase()) ?? wb.SheetNames[0];
  return { sheet, rows: XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: '' }) as Record<string, any>[] };
}

export async function writeWorkbook(sheets: { name: string; rows: any[] }[], filename: string) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  sheets.forEach(s => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.rows), s.name.slice(0, 31)));
  XLSX.writeFile(wb, filename);
}

export const SKU_TEMPLATE = [
  { lot_code: 'LB2370', std_net_weight_kg: 180, material_type: 'LAMINA' },
  { lot_code: 'LB2625', std_net_weight_kg: 200, material_type: 'STEM' },
];

export const ORDER_TEMPLATE = [
  { wh_id: 'WH01', po_number: '101412213', lot_code: 'LB8333', qty_usage_ct: 10, arrival_date: '2026-09-08', arrival_time: '06:00', blend_code: 'AA60R' },
];