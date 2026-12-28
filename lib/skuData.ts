/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/skuData.ts - SERVER ONLY. SKU Master (vcp-op-sku_master) lewat service role, untuk /api/sku-master.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { cleanLotCode, DEFAULT_MATERIAL_TYPE, LOT_CODE_RE, normalizeMaterialType, type SkuMasterRow } from '@/lib/sku';

const T = 'vcp-op-sku_master';
export const SKU_MAX_ROWS_PER_CALL = 1000;

export class SkuError extends ApiError {}

// Kolom material_type baru ada setelah migration 20261201 dijalankan; sebelum itu app tetap jalan tanpa type
export async function loadSkuMasterRows(): Promise<{ rows: SkuMasterRow[]; hasTypeColumn: boolean }> {
  const run = (cols: string) => fetchPaged<any>((f, t) => supabaseAdmin.from(T).select(cols).order('lot_code').range(f, t));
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

function lotCode(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s || s.length > 60) throw new SkuError(`Lot code tidak valid: ${s || '(kosong)'}`);
  return s;
}

function weight(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 100000) throw new SkuError('Berat standar harus lebih dari 0.');
  return n;
}

/** Upsert banyak SKU. material_type hanya ditulis kalau dikirim (kolom bisa belum ada). */
export async function upsertSkus(v: unknown): Promise<number> {
  if (!Array.isArray(v) || v.length === 0) throw new SkuError('Tidak ada SKU untuk disimpan.');
  if (v.length > SKU_MAX_ROWS_PER_CALL) throw new SkuError(`Maksimal ${SKU_MAX_ROWS_PER_CALL} SKU per permintaan.`);
  const rows = v.map((r: any) => ({
    lot_code: lotCode(r?.lot_code),
    std_net_weight_kg: weight(r?.std_net_weight_kg),
    ...(r && 'material_type' in r ? { material_type: normalizeMaterialType(r.material_type) } : {}),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabaseAdmin.from(T).upsert(rows.slice(i, i + 500), { onConflict: 'lot_code' });
    if (error) throw error;
  }
  return rows.length;
}

/** Tambah satu SKU dari form. insert, bukan upsert: SKU yang sudah ada (mis. baru ditambah admin lain) tidak tertimpa. */
export async function insertSku(v: any): Promise<string> {
  const lot = cleanLotCode(v?.lot_code);
  if (!LOT_CODE_RE.test(lot)) throw new SkuError(`Kode SKU tidak valid: ${lot || '(kosong)'}`);
  const std = weight(v?.std_net_weight_kg);
  if (std >= 10000) throw new SkuError('Berat standar harus di bawah 10.000 kg.');
  const row = { lot_code: lot, std_net_weight_kg: std, ...(v && 'material_type' in v ? { material_type: normalizeMaterialType(v.material_type) ?? DEFAULT_MATERIAL_TYPE } : {}) };
  const { error } = await supabaseAdmin.from(T).insert([row]);
  if (error?.code === '23505') throw new SkuError(`SKU ${lot} sudah terdaftar. Ubah lewat tabel Daftar SKU.`, 409);
  if (error) throw error;
  return lot;
}

/** Ubah satu SKU (berat standar atau material type) */
export async function updateSku(body: any): Promise<void> {
  const lot = lotCode(body?.lot_code);
  const update: Record<string, unknown> = {};
  if (body && 'std_net_weight_kg' in body) update.std_net_weight_kg = weight(body.std_net_weight_kg);
  if (body && 'material_type' in body) update.material_type = normalizeMaterialType(body.material_type);
  if (Object.keys(update).length === 0) throw new SkuError('Tidak ada perubahan.');
  const { data, error } = await supabaseAdmin.from(T).update(update).eq('lot_code', lot).select('lot_code');
  if (error) throw error;
  if (!(data || []).length) throw new SkuError(`SKU ${lot} tidak ditemukan.`, 404);
}
