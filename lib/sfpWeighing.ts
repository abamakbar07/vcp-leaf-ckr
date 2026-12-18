// lib/sfpWeighing.ts - perhitungan + kolom export penimbangan box SFP (dipakai browser dan server).
// Migration: supabase/migrations/20261218_sfp_weighing.sql
// Semua perhitungan berbasis NET weight (bukan gross):
//   Carton = Gross - Net; Actual Net = Actual - Carton; GAP = Actual Net - Net; GAP % = GAP / Net * 100
//   Tol (kg) = Net * Tol % / 100; Top = Net + Tol; Bottom = Net - Tol; OK kalau Bottom <= Actual Net <= Top

export const SFP_WEIGHING_TABLE = 'vcp-op-sfp_weighing_logs';
export const SFP_PHOTOS_TABLE = 'vcp-op-sfp_weighing_photos';

/** Folder foto per TANGGAL-PO-RIT di bucket staging-evidence (sama dengan hasil sanitasi uploadPhoto() di lib/storage.ts) */
export const SFP_PHOTO_FOLDER = (date: string, po: string, rit: string) =>
  `sfpw_${date || 'nodate'}_${po}_${rit.slice(0, 5)}`.replace(/[^a-zA-Z0-9_-]/g, '_');

export type SfpPhotoCategory = 'WEIGHT' | 'BOTTOM';
export const SFP_PHOTO_LABEL: Record<SfpPhotoCategory, string> = { WEIGHT: 'Foto Timbangan', BOTTOM: 'Foto Bottom' };

export interface SfpPhoto {
  id: number;
  arrival_date: string | null;
  po_number: string;
  arrival_time: string;
  wh_id: string;
  category: SfpPhotoCategory;
  photo_url: string;
  taken_by: string | null;
  created_at: string;
}

export type SfpStatus = 'OK' | 'NOT OK';

export interface SfpCalc {
  cartonWeight: number;
  actualNetWeight: number;
  gap: number;
  gapPct: number;
  toleranceWeight: number;
  top: number;
  bottom: number;
  status: SfpStatus;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** null kalau input belum lengkap / tidak valid (net harus > 0) */
export function calcSfp(gross: number, net: number, actual: number, tolerancePct: number): SfpCalc | null {
  if (![gross, net, actual, tolerancePct].every(Number.isFinite) || net <= 0 || actual <= 0) return null;
  const cartonWeight = r3(gross - net);
  const actualNetWeight = r3(actual - cartonWeight);
  const gap = r3(actualNetWeight - net);
  const gapPct = r2((gap / net) * 100);
  const toleranceWeight = r3((net * tolerancePct) / 100);
  const top = r3(net + toleranceWeight);
  const bottom = r3(net - toleranceWeight);
  const status: SfpStatus = actualNetWeight >= bottom && actualNetWeight <= top ? 'OK' : 'NOT OK';
  return { cartonWeight, actualNetWeight, gap, gapPct, toleranceWeight, top, bottom, status };
}

/** Satu baris tabel vcp-op-sfp_weighing_logs (kolom angka bisa datang sebagai string dari Postgres numeric) */
export interface SfpRecord {
  id: number;
  po_number: string;
  arrival_time: string;
  arrival_date: string | null;
  wh_id: string;
  serial_number: string;
  item: string;
  gross_weight_kg: number | string;
  net_weight_kg: number | string;
  actual_weight_kg: number | string;
  tolerance_pct: number | string;
  status: SfpStatus;
  weighed_by: string | null;
  weighed_at: string;
}

export const recordCalc = (r: SfpRecord) =>
  calcSfp(Number(r.gross_weight_kg), Number(r.net_weight_kg), Number(r.actual_weight_kg), Number(r.tolerance_pct));

export const fmtKg = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Waktu WIB dd/mm/yyyy hh:mm */
export const fmtWib = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
