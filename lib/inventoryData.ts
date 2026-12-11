/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/inventoryData.ts - SERVER ONLY. Inventory Balance (snapshot WMS), pengaturan umur fumigasi, IB per LOT.
// Dipanggil dari /api/inventory/*, /api/settings/fumigation, /api/admin/inventory/* setelah requireApiAuth.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { DEFAULT_FUM_LIMIT, type IbImportRow, type IbRow, type SnapshotMeta } from '@/lib/inventory';

export class InventoryError extends ApiError {}

const FUM_KEY = 'fumigation_max_age_days';

export async function fumigationLimit(): Promise<number> {
  const { data, error } = await supabaseAdmin.from('app_settings').select('value').eq('key', FUM_KEY).maybeSingle();
  if (error) throw error;
  const n = parseInt(data?.value ?? '', 10);
  return n > 0 ? n : DEFAULT_FUM_LIMIT;
}

export async function saveFumigationLimit(days: unknown, by: string): Promise<number> {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 365) throw new InventoryError('Batas hari harus 1 sampai 365.');
  const { error } = await supabaseAdmin.from('app_settings')
    .upsert({ key: FUM_KEY, value: String(n), updated_by: by, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw error;
  return n;
}

export async function currentSnapshot(): Promise<SnapshotMeta | null> {
  const { data, error } = await supabaseAdmin.from('inventory_snapshots').select('*').eq('is_current', true).maybeSingle();
  if (error) throw error;
  return (data as SnapshotMeta) || null;
}

const IB_COLS = 'id, customer_id, sku, sku_desc, product_type, location_id, zone_group, serial_no, fumigation_date_eff, fum_from_registry, qty_fm, qty_availed, inventory_type, uom';
export const BALANCE_MAX_LOTS = 200;

/** Baris IB aktif untuk daftar LOT (cache scanner / picking) */
export async function balanceForLots(lots: string[]): Promise<IbRow[]> {
  const out: IbRow[] = [];
  for (let i = 0; i < lots.length; i += 40) {
    const chunk = lots.slice(i, i + 40);
    out.push(...await fetchPaged<IbRow>((f, t) => supabaseAdmin.from('inventory_balance_current').select(IB_COLS).in('sku', chunk).order('id').range(f, t)));
  }
  return out;
}

/**
 * FFFO: SN yang sudah di-picking setelah IB aktif di-upload (masih tercatat "tersedia" di IB),
 * supaya tidak dihitung sebagai stok tersisa.
 */
export async function pickedSerialsSinceSnapshot(lots: string[], snapshot?: SnapshotMeta | null): Promise<string[]> {
  const snap = snapshot === undefined ? await currentSnapshot() : snapshot;
  const since = snap?.finalized_at || snap?.created_at;
  if (!since || lots.length === 0) return [];
  const out = new Set<string>();
  for (let i = 0; i < lots.length; i += 40) {
    const chunk = lots.slice(i, i + 40);
    const rows = await fetchPaged<any>((f, t) => supabaseAdmin.from('vcp-op-picking_logs').select('serial_number')
      .in('lot_code', chunk).gte('scanned_at', since).order('id').range(f, t));
    rows.forEach(r => { if (r.serial_number) out.add(r.serial_number); });
  }
  return Array.from(out);
}

// ---------------------------------------------------------------------------------------------
// Import IB (Admin): buat snapshot -> kirim baris per potongan -> finalize. Gagal di tengah -> snapshot dibuang.
// ---------------------------------------------------------------------------------------------

export async function recentSnapshots(): Promise<SnapshotMeta[]> {
  const { data, error } = await supabaseAdmin.from('inventory_snapshots').select('*').not('finalized_at', 'is', null).order('id', { ascending: false }).limit(5);
  if (error) throw error;
  return (data || []) as SnapshotMeta[];
}

export async function createSnapshot(body: any, uploadedBy: string): Promise<number> {
  const asOf = String(body?.as_of_date || '');
  const rowCount = Number(body?.row_count);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new InventoryError('Tanggal IB harus format YYYY-MM-DD.');
  if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > 1_000_000) throw new InventoryError('Jumlah baris tidak valid.');
  const sourceFile = typeof body?.source_file === 'string' ? body.source_file.slice(0, 255) : null;
  const { data, error } = await supabaseAdmin.from('inventory_snapshots')
    .insert([{ as_of_date: asOf, source_file: sourceFile, row_count: rowCount, uploaded_by: uploadedBy }]).select('id').single();
  if (error) throw error;
  return data.id as number;
}

async function openSnapshot(id: number) {
  const { data, error } = await supabaseAdmin.from('inventory_snapshots').select('id, finalized_at').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new InventoryError('Snapshot tidak ditemukan.', 404);
  if (data.finalized_at) throw new InventoryError('Snapshot sudah aktif dan tidak bisa diubah.', 409);
}

// Hanya kolom IbImportRow yang diterima (snapshot_id selalu dari URL, bukan dari klien)
const ROW_COLS: (keyof IbImportRow)[] = [
  'warehouse_id', 'customer_id', 'sku', 'sku_desc', 'product_type', 'lotnum_fm', 'location_id', 'zone_id', 'zone_group', 'serial_no',
  'fumigation_release_date', 'production_date', 'warehousing_date', 'asn_id', 'uom', 'qty_fm', 'qty_allocated', 'qty_holded', 'qty_availed',
  'gross_weight_kg', 'inventory_type', 'quality_status',
];
const NUM_COLS = new Set<keyof IbImportRow>(['qty_fm', 'qty_allocated', 'qty_holded', 'qty_availed', 'gross_weight_kg']);
const DATE_COLS = new Set<keyof IbImportRow>(['fumigation_release_date', 'production_date', 'warehousing_date']);
export const SNAPSHOT_ROWS_PER_CALL = 1000;

export async function appendSnapshotRows(id: number, v: unknown): Promise<number> {
  if (!Array.isArray(v) || v.length === 0) throw new InventoryError('Tidak ada baris.');
  if (v.length > SNAPSHOT_ROWS_PER_CALL) throw new InventoryError(`Maksimal ${SNAPSHOT_ROWS_PER_CALL} baris per permintaan.`);
  await openSnapshot(id);
  const rows = v.map((r: any) => {
    const out: Record<string, unknown> = { snapshot_id: id };
    for (const c of ROW_COLS) {
      const val = r?.[c];
      if (val === null || val === undefined || val === '') { out[c] = c === 'sku' ? undefined : (NUM_COLS.has(c) && c !== 'gross_weight_kg' ? 0 : null); continue; }
      if (NUM_COLS.has(c)) { const n = Number(val); out[c] = Number.isFinite(n) ? n : null; continue; }
      if (DATE_COLS.has(c)) { out[c] = /^\d{4}-\d{2}-\d{2}$/.test(String(val)) ? String(val) : null; continue; }
      out[c] = String(val).slice(0, 255);
    }
    if (!out.sku) throw new InventoryError('Baris tanpa SKU tidak diterima.');
    return out;
  });
  const { error } = await supabaseAdmin.from('inventory_balance').insert(rows);
  if (error) throw error;
  return rows.length;
}

export async function finalizeSnapshot(id: number): Promise<void> {
  await openSnapshot(id);
  const { error } = await supabaseAdmin.rpc('finalize_inventory_snapshot', { p_snapshot_id: id, p_keep: 3 });
  if (error) throw error;
}

/** Buang upload setengah jadi. Snapshot yang sudah aktif tidak bisa dihapus lewat sini. */
export async function abortSnapshot(id: number): Promise<void> {
  await openSnapshot(id);
  const { error } = await supabaseAdmin.from('inventory_snapshots').delete().eq('id', id).is('finalized_at', null);
  if (error) throw error;
}
