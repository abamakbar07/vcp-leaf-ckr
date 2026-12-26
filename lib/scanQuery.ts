// lib/scanQuery.ts - tipe & kolom "Query Data Scan" (Admin), dipakai server dan browser.
// Kolom dan urutannya mengikuti query SQL user: scan_logs JOIN orders (po_number + arrival_time), filter orders.arrival_date.

/** Kolom scan log yang dibaca dari vcp-op-scan_logs (po_number ditampilkan sebagai po_reference) */
export const SCAN_QUERY_SELECT = 'id, po_number, arrival_time, serial_number, lot_code, pmi_run_no, case_number, gross_weight_kg, net_weight_kg, moisture, grade_code, is_bypassed, scanned_by, scanned_at, is_loaded, loaded_at, loaded_by, fumigation_date, aging_days, fum_status';

/** Urutan kolom di tabel dan Excel */
export const SCAN_QUERY_COLUMNS = [
  'id', 'wh_id', 'po_reference', 'serial_number', 'lot_code', 'pmi_run_no', 'case_number', 'gross_weight_kg', 'net_weight_kg',
  'moisture', 'grade_code', 'is_bypassed', 'scanned_by', 'scanned_at', 'is_loaded', 'loaded_at', 'loaded_by',
  'fumigation_date', 'aging_days', 'fum_status',
] as const;
export type ScanQueryColumn = (typeof SCAN_QUERY_COLUMNS)[number];

export type ScanQueryCell = string | number | boolean | null;
/** arrival_date hanya untuk pengurutan (tidak ditampilkan) */
export type ScanQueryRow = Record<ScanQueryColumn, ScanQueryCell> & { arrival_date: string };

export interface ScanQueryPage {
  rows: ScanQueryRow[];
  /** Offset order untuk permintaan berikutnya; null = selesai */
  next: number | null;
  totalOrders: number;
}

/** Rentang tanggal maksimal per query (hari, termasuk kedua ujungnya) */
export const SCAN_QUERY_MAX_DAYS = 366;

/** ORDER BY o.arrival_date, s.scanned_at (id sebagai pembeda supaya urutan stabil) */
export function compareScanRows(a: ScanQueryRow, b: ScanQueryRow): number {
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return cmp(a.arrival_date, b.arrival_date) || cmp(String(a.scanned_at ?? '~'), String(b.scanned_at ?? '~')) || Number(a.id) - Number(b.id);
}
