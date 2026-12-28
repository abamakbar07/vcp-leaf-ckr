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

// silent = true -> hanya toast, tanpa suara/getar/flash (setara showFeedback di versi statis)
export type Notify = (msg: string, type: FeedbackType, silent?: boolean) => void;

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