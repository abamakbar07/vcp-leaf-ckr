/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/moving.ts - tipe, konstanta & validasi modul Moving (pindah box antar lokasi per SN), dipakai browser dan server.
import { getVal } from '@/lib/excel';

export type MovingFlag = 'TUJUAN_BEDA' | 'LUAR_PLAN' | 'ASAL_BEDA' | 'LEBIH_QTY' | 'TAK_DIKENAL' | 'LOKASI_TAK_DIKENAL' | 'LEWAT_KAPASITAS';

/** Beda dari plan (sisanya = "Perlu cek"). Sama dengan daftar di moving_jobs_list() */
export const PLAN_FLAGS: MovingFlag[] = ['TUJUAN_BEDA', 'LUAR_PLAN', 'ASAL_BEDA', 'LEBIH_QTY'];

export const FLAG_LABEL: Record<MovingFlag, string> = {
  TUJUAN_BEDA: 'Tujuan beda dari plan',
  LUAR_PLAN: 'SKU tidak ada di plan',
  ASAL_BEDA: 'Lokasi asal beda dari plan',
  LEBIH_QTY: 'Qty baris sudah penuh',
  TAK_DIKENAL: 'SN tidak ada di IB',
  LOKASI_TAK_DIKENAL: 'Lokasi tujuan tidak dikenal / tidak aktif',
  LEWAT_KAPASITAS: 'Isi lokasi lewat 99 box',
};

/** Batas box per lokasi (peringatan saja). Sama dengan angka di moving_evaluate() */
export const LOCATION_CAPACITY = 99;
export const PLAN_MAX_LINES = 3000;

export type MovingMode = 'PLAN' | 'MANUAL';

export interface MovingJob {
  id: number;
  mode: MovingMode;
  name: string;
  status: 'OPEN' | 'CLOSED';
  version: number;
  ib_as_of_date: string | null;
  created_at: string;
  created_by: string | null;
  revised_at: string | null;
  revised_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  plan_qty: number;
  scanned: number;
  off_plan: number;
  to_check: number;
}

export interface MovingLineInput {
  wave: number;
  source_location: string | null;
  dest_location: string;
  sku: string;
  sku_desc: string | null;
  family: string | null;
  qty: number;
}

export interface MovingLine extends MovingLineInput {
  line_no: number;
  done: number;
  /** Baris versi lama yang sudah dihapus dari plan, tetapi pernah terisi scan */
  removed: boolean;
}

export interface MovingScan {
  id: number;
  serial_no: string;
  sku: string | null;
  sku_desc: string | null;
  lotnum: string | null;
  source_location: string | null;
  dest_location: string;
  plan_dest_location: string | null;
  previous_dest: string | null;
  plan_version: number | null;
  flags: MovingFlag[];
  note: string | null;
  scanned_at: string;
  scanned_by: string | null;
}

export interface MovingBox {
  serial_no: string;
  known: boolean;
  sku: string | null;
  sku_desc: string | null;
  source_location: string | null;
  dest_location: string | null;
  plan_dest: string | null;
  dests: { dest: string; source: string | null; wave: number; qty: number; done: number }[];
  /** asal|sku|tujuan dari baris plan yang terpenuhi, lihat lineKey() */
  line_key: string | null;
  line_qty: number | null;
  line_done: number | null;
  /** Isi lokasi tujuan setelah box ini masuk; null = tidak bisa dicek */
  fill: number | null;
  flags: MovingFlag[];
}

export interface MovingScanResponse {
  status: 'SAVED' | 'CONFIRM' | 'DUPLICATE';
  id: number | null;
  previous_dest: string | null;
  box: MovingBox;
}

export interface MovingCheckResponse {
  box: MovingBox;
  scan: { dest_location: string; scanned_at: string; scanned_by: string | null } | null;
}

export interface MovingDetail {
  job: MovingJob;
  lines: MovingLine[];
  recent: MovingScan[];
  flagged: MovingScan[];
}

export interface MovingRemaining { serial_no: string; sku: string; sku_desc: string | null; source_location: string }

export interface MovingExport { job: MovingJob; lines: MovingLine[]; scans: MovingScan[]; remaining: MovingRemaining[] }

export interface MovingLocation { location_id: string; active: boolean }

/** Hasil pratinjau plan terhadap IB terbaru */
export interface MovingPlanCheck {
  ib_as_of_date: string | null;
  lines: number;
  boxes: number;
  unknown_locations: string[];
  /** Qty plan beda dari jumlah box di IB (per asal + SKU; asal kosong = semua lokasi) */
  qty_diff: { source_location: string | null; sku: string; plan: number; ib: number }[];
  over_capacity: { location_id: string; fill: number; incoming: number }[];
  unchecked_locations: string[];
}

/** Sama dengan line_key di moving_save_plan() */
export const lineKey = (l: Pick<MovingLineInput, 'source_location' | 'sku' | 'dest_location'>) => `${l.source_location ?? ''}|${l.sku}|${l.dest_location}`;

export const isOffPlan = (flags: MovingFlag[]) => flags.some(f => PLAN_FLAGS.includes(f));

/** Tanda satu box di report */
export function scanMark(mode: MovingMode, flags: MovingFlag[]): string {
  if (isOffPlan(flags)) return 'Tidak sesuai plan';
  if (flags.length) return mode === 'MANUAL' ? 'Manual, perlu cek' : 'Perlu cek';
  return mode === 'MANUAL' ? 'Manual' : 'Sesuai plan';
}

export function lineStatus(l: Pick<MovingLine, 'qty' | 'done' | 'removed'>): string {
  if (l.removed) return 'Baris dihapus dari plan';
  if (l.done === 0) return 'Belum';
  if (l.done < l.qty) return 'Kurang';
  return l.done > l.qty ? 'Lebih' : 'Selesai';
}

/** Sisa box plan: dihitung per baris, jadi kelebihan di satu baris tidak menutup baris lain */
export const remainingQty = (lines: MovingLine[]) => lines.reduce((s, l) => s + (l.removed ? 0 : Math.max(0, l.qty - l.done)), 0);

export function verdict(job: MovingJob, lines: MovingLine[]): { ok: boolean; text: string } {
  if (job.mode === 'MANUAL') return { ok: job.to_check === 0, text: job.to_check ? `MANUAL (${job.to_check} box perlu cek)` : 'MANUAL' };
  if (job.off_plan > 0) return { ok: false, text: `TIDAK SESUAI PLAN (${job.off_plan} box)` };
  const rest = remainingQty(lines);
  if (rest > 0 && job.status === 'CLOSED') return { ok: false, text: `TIDAK SESUAI PLAN (${rest} box belum dipindah)` };
  if (job.scanned === 0) return { ok: true, text: 'BELUM ADA SCAN' };
  return { ok: true, text: rest > 0 ? 'SESUAI PLAN (belum selesai)' : 'SESUAI PLAN' };
}

// ---------------------------------------------------------------------------------------------
// Template & validasi baris plan
// ---------------------------------------------------------------------------------------------

export const MOVING_SHEET = 'Moving List';

export const MOVING_TEMPLATE = [
  { 'Wave': 1, 'Source Location': 'FSUB-FUM02-A006-01', 'New Location': 'KR04-HMS-A001-01', 'SKU': 'LQ8695', 'Deskripsi': 'LQ8695-Krosok', 'Family': 'R1', 'Qty (box)': 3, 'Status': '' },
  { 'Wave': 1, 'Source Location': '', 'New Location': 'KR04-HMS-A002-01', 'SKU': 'LQ8817', 'Deskripsi': 'LQ8817-Rajangan', 'Family': 'R1', 'Qty (box)': 30, 'Status': '' },
];

/** Baris di layar edit: semua teks, divalidasi saat pratinjau / simpan */
export interface MovingDraftLine { wave: string; source_location: string; dest_location: string; sku: string; sku_desc: string; family: string; qty: string }

const str = (v: unknown, max = 60) => String(v ?? '').trim().slice(0, max);

export function draftFromSheet(raw: Record<string, any>[]): MovingDraftLine[] {
  return raw.map(r => ({
    wave: str(getVal(r, ['Wave'])),
    source_location: str(getVal(r, ['Source Location', 'Lokasi Asal'])).toUpperCase(),
    dest_location: str(getVal(r, ['New Location', 'Lokasi Tujuan'])).toUpperCase(),
    sku: str(getVal(r, ['SKU'])).toUpperCase(),
    sku_desc: str(getVal(r, ['Deskripsi', 'Description']), 120),
    family: str(getVal(r, ['Family'])),
    qty: str(getVal(r, ['Qty (box)', 'Qty'])),
  })).filter(l => l.source_location || l.dest_location || l.sku || l.qty);
}

/** Validasi baris plan. Nomor baris = urutan di plan (mulai 1). */
export function validateLines(v: unknown): { lines: MovingLineInput[]; errors: { row: number; error: string }[] } {
  const rows: any[] = Array.isArray(v) ? v : [];
  const lines: MovingLineInput[] = [];
  const errors: { row: number; error: string }[] = [];
  const seen = new Map<string, number>();
  rows.forEach((r, i) => {
    const row = i + 1;
    const source = str(r?.source_location).toUpperCase();
    const dest = str(r?.dest_location).toUpperCase();
    const sku = str(r?.sku).toUpperCase();
    const qty = Number(r?.qty === '' || r?.qty === null || r?.qty === undefined ? NaN : r.qty);
    const waveRaw = str(r?.wave);
    const wave = waveRaw === '' ? 1 : Number(waveRaw);
    const bad: string[] = [];
    if (!dest) bad.push('New Location wajib diisi');
    if (!sku) bad.push('SKU wajib diisi');
    if (!Number.isInteger(qty) || qty < 1 || qty > 100000) bad.push('Qty harus angka bulat minimal 1');
    if (!Number.isInteger(wave) || wave < 1 || wave > 999) bad.push('Wave harus angka 1 sampai 999');
    if (source && source === dest) bad.push('lokasi asal dan tujuan sama');
    const key = `${source}|${sku}|${dest}`;
    if (dest && sku) {
      const first = seen.get(key);
      if (first) bad.push(`sama dengan baris ${first} (asal, SKU, tujuan), gabungkan qty-nya`);
      else seen.set(key, row);
    }
    if (bad.length) errors.push({ row, error: bad.join('; ') });
    else lines.push({ wave, source_location: source || null, dest_location: dest, sku, sku_desc: str(r?.sku_desc, 120) || null, family: str(r?.family) || null, qty });
  });
  return { lines, errors };
}
