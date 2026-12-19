// lib/dcc.ts - tipe & konstanta modul DCC (cycle count), dipakai browser dan server.

export type DccLocStatus = 'BELUM' | 'SEDANG' | 'SELESAI';
export type DccResult = 'PENDING' | 'MATCH' | 'BEDA_LOKASI' | 'BEDA_WH' | 'TAK_DIKENAL' | 'TIDAK_DITEMUKAN';
export type DccScanResult = DccResult | 'DUPLIKAT';
export type DccReconcile = 'KOREKSI_LOKASI' | 'CEK_DATA' | 'SUDAH_KELUAR' | 'SELISIH_BERSIH' | string;

export const DCC_RESULT_LABEL: Record<DccScanResult, string> = {
  PENDING: 'Belum ter-scan',
  MATCH: 'Match',
  BEDA_LOKASI: 'Beda lokasi',
  BEDA_WH: 'Beda warehouse',
  TAK_DIKENAL: 'Tak dikenal',
  TIDAK_DITEMUKAN: 'Tidak ditemukan',
  DUPLIKAT: 'Sudah di-scan',
};

/** Kelas warna hasil scan (kotak hasil terakhir & badge) */
export const DCC_RESULT_CLS: Record<DccScanResult, string> = {
  PENDING: 'bg-gray-100 text-gray-700',
  MATCH: 'bg-green-600 text-white',
  BEDA_LOKASI: 'bg-orange-400 text-gray-900',
  BEDA_WH: 'bg-red-600 text-white',
  TAK_DIKENAL: 'bg-purple-600 text-white',
  TIDAK_DITEMUKAN: 'bg-gray-700 text-white',
  DUPLIKAT: 'bg-amber-300 text-gray-900',
};

export const DCC_STATUS_LABEL: Record<DccLocStatus, string> = { BELUM: 'Belum', SEDANG: 'Sedang', SELESAI: 'Selesai' };

export function reconcileLabel(r: string | null | undefined): string {
  if (!r) return '';
  if (r.startsWith('KETEMU_DI_LOKASI_LAIN:')) return `Ketemu di lokasi lain (${r.split(':')[1]})`;
  return ({
    KOREKSI_LOKASI: 'Perlu koreksi lokasi',
    CEK_DATA: 'Cek data (tidak ada di IB)',
    SUDAH_KELUAR: 'Sudah keluar (IB terbaru)',
    SELISIH_BERSIH: 'Selisih bersih',
  } as Record<string, string>)[r] ?? r;
}

/** Saran tindakan untuk export rekonsiliasi (per SN). */
export function remarkSuggestion(result: string, reconcile: string | null | undefined): string {
  if (result === 'BEDA_LOKASI') return 'Need update WMS';
  if (result === 'BEDA_WH') return 'Need Investigation';
  if (result === 'TIDAK_DITEMUKAN') {
    // SN ini ternyata ter-scan di lokasi lain: cukup koreksi lokasi, bukan pindah ke virtual.
    if (reconcile?.startsWith('KETEMU_DI_LOKASI_LAIN:')) return `Need update WMS (ketemu di ${reconcile.split(':')[1]})`;
    if (reconcile === 'SUDAH_KELUAR') return 'No action (sudah keluar di IB terbaru)';
    return 'Need Move to Virtual Loc';
  }
  return '';
}

export interface DccCycle {
  id: number;
  name: string;
  zone_groups: string[];
  status: 'OPEN' | 'CLOSED';
  total_locations: number;
  note: string | null;
  started_at: string;
  started_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
}

export interface DccIbInfo {
  snapshot_id: number | null;
  as_of_date: string | null;
  finalized_at: string | null;
  /** IB aktif masih IB lama (sebelum DCC dipasang): DCC belum boleh dimulai */
  needs_new: boolean;
  /** as_of_date IB aktif bukan hari ini (WIB) */
  stale: boolean;
}

/** Satu lokasi di dashboard/heatmap */
export interface DccLocRow {
  location_id: string;
  zone_group: string;
  layout: string;
  active: boolean;
  included: boolean;
  in_cycle: boolean;
  status: DccLocStatus | null;
  planned_date: string | null;
  ib_boxes: number;
  accuracy: number | null;
  done_at: string | null;
  done_by: string | null;
  attempts: number;
  /** angka hitungan terakhir (Selesai) atau hitungan terbuka (Sedang) */
  count_id: number | null;
  work_date: string | null;
  baseline: number | null;
  scanned: number | null;
  n_match: number | null;
  n_beda_lokasi: number | null;
  n_beda_wh: number | null;
  n_tak_dikenal: number | null;
  n_tidak_ditemukan: number | null;
  ib_as_of_date: string | null;
}

export interface DccDailyRow {
  work_date: string;
  locations: number;
  scanned: number;
  baseline: number;
  n_match: number;
  n_selisih: number;
  accuracy: number | null;
  checkers: string[];
  ib_dates: string[];
}

export interface DccOverview {
  cycles: DccCycle[];
  cycle: DccCycle | null;
  ib: DccIbInfo;
  locations: DccLocRow[];
  daily: DccDailyRow[];
  today: string;
}

export interface DccCountItem {
  serial_no: string;
  in_baseline: boolean;
  result: DccResult;
  sku: string | null;
  lotnum: string | null;
  ib_location_id: string | null;
  ib_zone_group: string | null;
  dup_location_id: string | null;
  scanned_at: string | null;
  scanned_by: string | null;
}

export interface DccCountDetail {
  id: number;
  cycle_id: number;
  location_id: string;
  attempt_no: number;
  status: 'OPEN' | 'CLOSED' | 'VOID';
  ib_snapshot_id: number | null;
  ib_as_of_date: string | null;
  work_date: string;
  started_at: string;
  started_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  baseline_boxes: number;
  scanned_boxes: number;
  n_match: number;
  n_beda_lokasi: number;
  n_beda_wh: number;
  n_tak_dikenal: number;
  n_tidak_ditemukan: number;
  accuracy: number | null;
  /** OPEN: hanya scan di luar baseline + jumlah; CLOSED: semua selain Match */
  items: DccCountItem[];
}

export interface DccScanResponse {
  serial_no: string;
  result: DccScanResult;
  in_baseline: boolean;
  ib_location_id: string | null;
  ib_zone_group: string | null;
  sku: string | null;
  dup_location_id: string | null;
  scanned: number;
  baseline: number;
}

export interface DccMasterLocation {
  location_id: string;
  warehouse_id: string | null;
  zone_group: string;
  zone_id: string | null;
  layout: string | null;
  active: boolean;
  dcc_included: boolean;
  updated_at: string;
  updated_by: string | null;
}

/** Baris export detail (Admin) */
export interface DccExportRow {
  count_location_id: string;
  count_zone_group: string | null;
  work_date: string;
  ib_as_of_date: string | null;
  closed_by: string | null;
  serial_no: string;
  in_baseline: boolean;
  result: DccResult;
  sku: string | null;
  lotnum: string | null;
  qty: number | null;
  ib_location_id: string | null;
  ib_zone_id: string | null;
  ib_zone_group: string | null;
  dup_location_id: string | null;
  scanned_at: string | null;
  scanned_by: string | null;
  reconcile: string | null;
}

export const DCC_EXPORT_MAX = 60000;

/** Akurasi = Match / (Match + semua jenis selisih) */
export function accuracyOf(m: number, selisih: number): number | null {
  const d = m + selisih;
  return d === 0 ? null : Math.round((m / d) * 10000) / 100;
}

/** Tanggal hari ini di WIB, format YYYY-MM-DD */
export function todayWib(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
}
