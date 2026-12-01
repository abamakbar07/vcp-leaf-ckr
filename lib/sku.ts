/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/sku.ts - SKU Master: berat standar (net per CT) + material type
import { supabase } from './supabaseClient';
import { fetchPaged } from './db';

export interface SkuMasterRow {
  lot_code: string;
  std_net_weight_kg: number;
  material_type: string | null;
}

export const DEFAULT_STD_NET = 200;

// Type diseragamkan (trim, spasi ganda dibuang, huruf besar) supaya "Lamina" dan "LAMINA" tidak jadi dua type
export function normalizeMaterialType(v: any): string | null {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  return s === '' ? null : s;
}

// Kolom material_type baru ada setelah migration 20261201 dijalankan; sebelum itu app tetap jalan tanpa type
export async function loadSkuMaster(): Promise<{ rows: SkuMasterRow[]; hasTypeColumn: boolean }> {
  const run = (cols: string) =>
    fetchPaged<any>((f, t) => supabase.from('vcp-op-sku_master').select(cols).order('lot_code').range(f, t));
  try {
    const rows = await run('lot_code, std_net_weight_kg, material_type');
    return {
      hasTypeColumn: true,
      rows: rows.map(r => ({ lot_code: r.lot_code, std_net_weight_kg: Number(r.std_net_weight_kg), material_type: normalizeMaterialType(r.material_type) })),
    };
  } catch (e: any) {
    if (!/material_type/.test(e?.message || '')) throw e;
    const rows = await run('lot_code, std_net_weight_kg');
    return {
      hasTypeColumn: false,
      rows: rows.map(r => ({ lot_code: r.lot_code, std_net_weight_kg: Number(r.std_net_weight_kg), material_type: null })),
    };
  }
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
