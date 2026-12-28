/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/sku.ts - SKU Master: berat standar (net per CT) + material type
import { api } from './apiClient';

export interface SkuMasterRow {
  lot_code: string;
  std_net_weight_kg: number;
  material_type: string | null;
}

export const DEFAULT_STD_NET = 200;
/** Type untuk SKU baru yang tidak menyebut type (sama dengan default kolom di database, yang wajib diisi) */
export const DEFAULT_MATERIAL_TYPE = 'REGULER';

/** Kode dari form manual: huruf besar tanpa spasi, sama dengan semua kode yang ada (pencocokan LOT peka huruf besar/kecil) */
export const cleanLotCode = (v: unknown) => String(v ?? '').replace(/\s+/g, '').toUpperCase();
export const LOT_CODE_RE = /^[A-Z0-9][A-Z0-9._/-]{1,19}$/;

// Type diseragamkan (trim, spasi ganda dibuang, huruf besar) supaya "Lamina" dan "LAMINA" tidak jadi dua type
export function normalizeMaterialType(v: any): string | null {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  return s === '' ? null : s;
}

// SKU Master dibaca lewat /api/sku-master (server: lib/skuData.ts). hasTypeColumn = false kalau migration 20261201 belum jalan.
export async function loadSkuMaster(): Promise<{ rows: SkuMasterRow[]; hasTypeColumn: boolean }> {
  return api<{ rows: SkuMasterRow[]; hasTypeColumn: boolean }>('/api/sku-master');
}

/** Upsert banyak SKU (Admin), dikirim per 500 baris */
export async function saveSkuRows(rows: { lot_code: string; std_net_weight_kg: number; material_type?: string | null }[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) await api('/api/sku-master', { method: 'POST', json: { rows: rows.slice(i, i + 500) } });
}

/** Tambah satu SKU baru (Admin). Ditolak kalau sudah terdaftar, tidak menimpa. */
export async function addSku(sku: { lot_code: string; std_net_weight_kg: number; material_type?: string | null }): Promise<void> {
  await api('/api/sku-master', { method: 'POST', json: { sku } });
}

/** Ubah satu SKU (Admin) */
export async function updateSkuRow(lot_code: string, update: { std_net_weight_kg?: number; material_type?: string | null }): Promise<void> {
  await api('/api/sku-master', { method: 'PATCH', json: { lot_code, ...update } });
}

export const toWeightMap = (rows: SkuMasterRow[]) => new Map(rows.map(r => [r.lot_code, r.std_net_weight_kg] as const));
export const toTypeMap = (rows: SkuMasterRow[]) => {
  const m = new Map<string, string>();
  rows.forEach(r => { if (r.material_type) m.set(r.lot_code, r.material_type); });
  return m;
};

export async function loadSkuMaps(): Promise<{ weights: Map<string, number>; types: Map<string, string>; hasTypeColumn: boolean }> {
  const { rows, hasTypeColumn } = await loadSkuMaster();
  return { weights: toWeightMap(rows), types: toTypeMap(rows), hasTypeColumn };
}

// Qty (CT) = net hasil scan / net standar di SKU Master. Hasilnya bisa pecahan (0.25, 0.5, 0.75 untuk half bale)
export function qtyCt(netKg: number, stdNetKg: number): number {
  if (!stdNetKg || stdNetKg <= 0) return 0;
  return +(netKg / stdNetKg).toFixed(2);
}

// Tampilan qty: 1 -> "1", 0.5 -> "0.5", 0.25 -> "0.25"
export function fmtQty(n: number): string {
  return String(+Number(n).toFixed(2));
}
