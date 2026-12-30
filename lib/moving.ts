/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/moving.ts - tipe, konstanta & validasi modul Moving (pindah box antar lokasi per SN), dipakai browser dan server.
import { getVal } from '@/lib/excel';

export type MovingFlag = 'TUJUAN_BEDA' | 'LUAR_PLAN' | 'SN_LUAR_PLAN' | 'ASAL_BEDA' | 'LEBIH_QTY' | 'TAK_DIKENAL' | 'LOKASI_TAK_DIKENAL' | 'LEWAT_KAPASITAS';

/** Beda dari plan (sisanya = "Perlu cek"). Sama dengan daftar di moving_jobs_list() */
export const PLAN_FLAGS: MovingFlag[] = ['TUJUAN_BEDA', 'LUAR_PLAN', 'SN_LUAR_PLAN', 'ASAL_BEDA', 'LEBIH_QTY'];

export const FLAG_LABEL: Record<MovingFlag, string> = {
  TUJUAN_BEDA: 'Tujuan beda dari plan',
  LUAR_PLAN: 'SKU tidak ada di plan',
  SN_LUAR_PLAN: 'SN tidak ada di plan',
  ASAL_BEDA: 'Lokasi asal beda dari plan',
  LEBIH_QTY: 'Qty baris sudah penuh',
  TAK_DIKENAL: 'SN tidak ada di IB',
  LOKASI_TAK_DIKENAL: 'Lokasi tujuan tidak dikenal / tidak aktif',
  LEWAT_KAPASITAS: 'Isi lokasi lewat 99 box',
};

/** Batas box per lokasi (peringatan saja). Sama dengan angka di moving_evaluate() */
export const LOCATION_CAPACITY = 99;
export const PLAN_MAX_LINES = 5000;

export type MovingMode = 'PLAN' | 'MANUAL';
/** QTY = plan per SKU + qty; SN = plan berisi daftar serial number */
export type MovingPlanLevel = 'QTY' | 'SN';

export interface MovingJob {
  id: number;
  mode: MovingMode;
  plan_level: MovingPlanLevel;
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
  /** Terisi di plan per SN: satu baris = satu box, sku boleh kosong */
  serial_no?: string | null;
  source_location: string | null;
  dest_location: string;
  sku: string;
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

/** Box di satu lokasi tujuan (sesi ini). total = semua box, matched = yang cocok dengan pencarian SN */
export interface MovingLocationScans { scans: MovingScan[]; total: number; matched: number; /** Isi lokasi sekarang; null = tidak bisa dicek */ fill: number | null }

export interface MovingRemaining { serial_no: string; sku: string; sku_desc: string | null; source_location: string | null; dest_location?: string }

/** Satu SN di plan per SN. line_key menunjuk baris rangkumannya, lihat lineKey() */
export interface MovingPlanSn { serial_no: string; line_key: string; moved: boolean }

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
  /** Plan per SN: SN yang tidak ada di IB, dan SN yang SKU / lokasi asalnya di file beda dari IB (yang dipakai: IB) */
  unknown_serials: string[];
  sn_diff: { serial_no: string; plan: string; ib: string }[];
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

export interface DestProgress { dest: string; done: number; qty: number; complete: boolean }

/** Progres per lokasi tujuan di plan. wave = hanya lokasi yang punya baris di wave itu; angkanya tetap untuk seluruh lokasi. */
export function destProgress(lines: MovingLine[], wave?: number): DestProgress[] {
  const m = new Map<string, DestProgress & { inWave: boolean }>();
  for (const l of lines) {
    if (l.removed) continue;
    const d = m.get(l.dest_location) ?? { dest: l.dest_location, done: 0, qty: 0, complete: true, inWave: false };
    d.done += Math.min(l.done, l.qty);
    d.qty += l.qty;
    d.complete &&= l.done >= l.qty;
    d.inWave ||= !wave || l.wave === wave;
    m.set(l.dest_location, d);
  }
  return [...m.values()].filter(d => d.inWave).map(({ dest, done, qty, complete }) => ({ dest, done, qty, complete }))
    .sort((a, b) => a.dest.localeCompare(b.dest));
}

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
  { 'Serial No': '', 'Wave': 1, 'Source Location': 'FSUB-FUM02-A006-01', 'New Location': 'KR04-HMS-A001-01', 'SKU': 'LQ8695', 'Qty (box)': 3, 'Status': '' },
  { 'Serial No': '', 'Wave': 1, 'Source Location': '', 'New Location': 'KR04-HMS-A002-01', 'SKU': 'LQ8817', 'Qty (box)': 30, 'Status': '' },
];

/** Contoh plan per SN (sheet kedua di template): cukup Serial No + New Location */
export const MOVING_SN_EXAMPLE = [
  { 'Serial No': 'LQ869500000000000000000001', 'Wave': 1, 'Source Location': '', 'New Location': 'FSUB-FUM02-A006-01', 'SKU': '', 'Qty (box)': '', 'Status': '' },
  { 'Serial No': 'LQ869500000000000000000002', 'Wave': 1, 'Source Location': '', 'New Location': 'FSUB-FUM02-A006-01', 'SKU': '', 'Qty (box)': '', 'Status': '' },
];

/** Baris di layar edit: semua teks, divalidasi saat pratinjau / simpan */
export interface MovingDraftLine { serial_no: string; wave: string; source_location: string; dest_location: string; sku: string; qty: string }

const str = (v: unknown, max = 60) => String(v ?? '').trim().slice(0, max);

export function draftFromSheet(raw: Record<string, any>[]): MovingDraftLine[] {
  return raw.map(r => ({
    serial_no: str(getVal(r, ['Serial No', 'Serial Number', 'SN']), 80).toUpperCase(),
    wave: str(getVal(r, ['Wave'])),
    source_location: str(getVal(r, ['Source Location', 'Lokasi Asal'])).toUpperCase(),
    dest_location: str(getVal(r, ['New Location', 'Lokasi Tujuan'])).toUpperCase(),
    sku: str(getVal(r, ['SKU'])).toUpperCase(),
    qty: str(getVal(r, ['Qty (box)', 'Qty'])),
  })).filter(l => l.serial_no || l.source_location || l.dest_location || l.sku || l.qty);
}

export const isSnPlan = (rows: { serial_no?: unknown }[]) => rows.some(r => str(r?.serial_no) !== '');

/** Validasi baris plan. Satu SN terisi = seluruh plan per SN: SKU dan Qty jadi opsional. Nomor baris = urutan di plan (mulai 1). */
export function validateLines(v: unknown): { lines: MovingLineInput[]; errors: { row: number; error: string }[] } {
  const rows: any[] = Array.isArray(v) ? v : [];
  const lines: MovingLineInput[] = [];
  const errors: { row: number; error: string }[] = [];
  const seen = new Map<string, number>();
  const bySn = isSnPlan(rows);
  rows.forEach((r, i) => {
    const row = i + 1;
    const source = str(r?.source_location).toUpperCase();
    const dest = str(r?.dest_location).toUpperCase();
    const sku = str(r?.sku).toUpperCase();
    const serial = str(r?.serial_no, 80).toUpperCase();
    const qtyEmpty = str(r?.qty) === '';
    const qty = bySn && qtyEmpty ? 1 : Number(r?.qty === '' || r?.qty === null || r?.qty === undefined ? NaN : r.qty);
    const waveRaw = str(r?.wave);
    const wave = waveRaw === '' ? 1 : Number(waveRaw);
    const bad: string[] = [];
    if (!dest) bad.push('New Location wajib diisi');
    if (bySn && !serial) bad.push('Serial No kosong, plan per SN harus mengisi SN di semua baris');
    if (!bySn && !sku) bad.push('SKU wajib diisi');
    if (bySn && qty !== 1) bad.push('Qty plan per SN harus 1 atau kosong');
    else if (!Number.isInteger(qty) || qty < 1 || qty > 100000) bad.push('Qty harus angka bulat minimal 1');
    if (!Number.isInteger(wave) || wave < 1 || wave > 999) bad.push('Wave harus angka 1 sampai 999');
    if (source && source === dest) bad.push('lokasi asal dan tujuan sama');
    const key = bySn ? serial : `${source}|${sku}|${dest}`;
    if (bySn ? serial : dest && sku) {
      const first = seen.get(key);
      if (first) bad.push(bySn ? `SN sama dengan baris ${first}` : `sama dengan baris ${first} (asal, SKU, tujuan), gabungkan qty-nya`);
      else seen.set(key, row);
    }
    if (bad.length) errors.push({ row, error: bad.join('; ') });
    else lines.push({ ...(bySn ? { serial_no: serial } : {}), wave, source_location: source || null, dest_location: dest, sku, qty });
  });
  return { lines, errors };
}
