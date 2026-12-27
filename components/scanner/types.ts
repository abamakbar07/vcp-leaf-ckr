// components/scanner/types.ts
export interface Order {
  wh_id: string;
  po_number: string;
  blend_code: string;
  arrival_date: string;
  arrival_time: string; // RIT
}

export interface OrderItem {
  lot_code: string;
  qty_usage_ct: number;
  blend_code?: string;
  scanned_ct?: number;
}

export type FeedbackType = 'success' | 'error' | 'warning';

/** Judul besar di panel hasil scan: apa yang terjadi, pada box mana */
export interface ScanMark { word: string; box: string }

// silent = true -> hanya toast, tanpa suara/getar/kilat dan tidak mengganti hasil scan terakhir
export type Notify = (msg: string, type: FeedbackType, silent?: boolean, mark?: ScanMark) => void;

export interface ScanNote { msg: string; type: FeedbackType; mark?: ScanMark }
/** Hasil terakhir; tetap tampil sampai scan berikutnya / diketuk. items[0] = yang utama (box ditolak didahulukan). */
export interface ScanResult { seq: number; items: ScanNote[] }

/** Popup persetujuan; hasilnya true kalau operator mengetuk tombol setuju */
export type AskOperator = (q: { title?: string; message: string; confirmLabel?: string }) => Promise<boolean>;

/** Status data untuk pilihan yang sedang tampil. Scan hanya diterima saat 'ready'. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'error';

export type PoStatus = {
  grouping_done: boolean;
  grouping_at: string | null;
  grouping_by: string | null;
  qc_done: boolean;
  qc_at: string | null;
  qc_by: string | null;
};