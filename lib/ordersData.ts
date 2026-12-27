/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/ordersData.ts - SERVER ONLY. Query & mutasi master order (vcp-op-orders / vcp-op-order_items) lewat service role.
// Dipanggil dari /api/orders/* dan /api/admin/orders/* setelah requireApiAuth. Logika edit dipindah dari lib/orders.ts
// (dulu jalan di browser dengan anon key); data item lama kini dibaca ulang di server, bukan dipercaya dari klien.
import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchByPo, fetchPaged } from '@/lib/db';
import { ApiError } from '@/lib/apiError';
import type { OrderHeaderEdit, OrderItemRow, ScanLogsPage } from '@/lib/orders';
import { withSfpWeights } from '@/lib/sfpWeighingData';
import { SCAN_QUERY_MAX_DAYS, SCAN_QUERY_SELECT, type ScanQueryPage, type ScanQueryRow } from '@/lib/scanQuery';

const T_ORD = 'vcp-op-orders';
const T_ITEMS = 'vcp-op-order_items';
const T_SCAN = 'vcp-op-scan_logs';
const T_MON = 'vcp-op-staging_monitoring_logs';
const T_STATUS = 'vcp-op-po_status';

export class OrderError extends ApiError {}

const must = ({ error }: { error: any }) => { if (error) throw error; };

// ---- validasi input ----
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim() : String(v ?? '').trim()).slice(0, max + 1);

export function reqText(v: unknown, label: string, max = 60): string {
  const s = text(v, max);
  if (!s) throw new OrderError(`${label} wajib diisi.`);
  if (s.length > max) throw new OrderError(`${label} terlalu panjang (maks ${max}).`);
  return s;
}

export function reqTime(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!TIME_RE.test(s)) throw new OrderError(`RIT / jam tidak valid: ${s || '(kosong)'}`);
  return s;
}

export function reqDate(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!DATE_RE.test(s)) throw new OrderError(`Tanggal harus format YYYY-MM-DD: ${s || '(kosong)'}`);
  return s;
}

/** Rentang tanggal from s/d to (kedua tanggal ikut) */
export function parseDateRange(fromRaw: unknown, toRaw: unknown): { from: string; to: string } {
  const [from, to] = [reqDate(fromRaw), reqDate(toRaw)];
  const [a, b] = [from, to].map(d => {
    const t = Date.parse(`${d}T00:00:00Z`);
    // Tanggal seperti 2026-02-30 ditolak, bukan digeser ke bulan berikutnya
    if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) throw new OrderError(`Tanggal tidak valid: ${d}`);
    return t;
  });
  if (a > b) throw new OrderError('Tanggal from tidak boleh setelah tanggal to.');
  if ((b - a) / 86_400_000 + 1 > SCAN_QUERY_MAX_DAYS) throw new OrderError(`Rentang tanggal maksimal ${SCAN_QUERY_MAX_DAYS} hari.`);
  return { from, to };
}

function reqQty(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) throw new OrderError('Qty harus angka lebih dari 0.');
  return +n.toFixed(4);
}

export function stringList(v: unknown, label: string, max: number, itemMax = 60): string[] {
  if (!Array.isArray(v)) throw new OrderError(`Daftar ${label} tidak valid.`);
  const out = Array.from(new Set(v.map(x => String(x ?? '').trim()).filter(Boolean)));
  if (out.length > max) throw new OrderError(`Maksimal ${max} ${label} per permintaan.`);
  if (out.some(x => x.length > itemMax)) throw new OrderError(`${label} terlalu panjang.`);
  return out;
}

/** Lot code yang tidak terdaftar di SKU Master */
async function unknownLots(lots: string[]): Promise<string[]> {
  const known = new Set<string>();
  for (let i = 0; i < lots.length; i += 100) {
    const { data, error } = await supabaseAdmin.from('vcp-op-sku_master').select('lot_code').in('lot_code', lots.slice(i, i + 100));
    if (error) throw error;
    (data || []).forEach(r => known.add(r.lot_code));
  }
  return lots.filter(l => !known.has(l));
}

// ---------------------------------------------------------------------------------------------
// Baca
// ---------------------------------------------------------------------------------------------

/** Order dengan arrival_date >= since (YYYY-MM-DD, null = semua). Order masa depan selalu ikut. */
export async function listOrders(since: string | null, ascending: boolean): Promise<any[]> {
  return fetchPaged<any>((f, t) => {
    let q: any = supabaseAdmin.from(T_ORD).select('*');
    if (since) q = q.gte('arrival_date', since);
    return q.order('arrival_date', { ascending }).order('arrival_time').order('po_number').range(f, t);
  });
}

export async function findOrdersByPo(po: string): Promise<any[]> {
  const { data, error } = await supabaseAdmin.from(T_ORD).select('*').eq('po_number', po).order('arrival_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

/** PO + RIT yang sudah ada untuk daftar PO (preview import) */
export async function existingOrderKeys(pos: string[]): Promise<{ po_number: string; arrival_time: string }[]> {
  return fetchByPo<any>(T_ORD, 'po_number, arrival_time', pos, ['po_number'], undefined, supabaseAdmin);
}

/** Jumlah LOT + total CT per PO___RIT, hanya untuk pasangan yang diminta */
export async function itemStats(pairs: { po_number: string; arrival_time: string }[]): Promise<Record<string, { lots: number; ct: number }>> {
  const poList = Array.from(new Set(pairs.map(o => o.po_number)));
  const want = new Set(pairs.map(o => `${o.po_number}___${o.arrival_time}`));
  const items = await fetchByPo<any>(T_ITEMS, 'po_number, arrival_time, qty_usage_ct', poList, ['po_number', 'arrival_time', 'lot_code'], undefined, supabaseAdmin);
  const out: Record<string, { lots: number; ct: number }> = {};
  items.forEach(i => {
    const k = `${i.po_number}___${i.arrival_time}`;
    if (!want.has(k)) return;
    const cur = out[k] || { lots: 0, ct: 0 };
    cur.lots += 1; cur.ct += Number(i.qty_usage_ct);
    out[k] = cur;
  });
  return out;
}

async function currentItems(po: string, rit: string): Promise<OrderItemRow[]> {
  const rows = await fetchPaged<any>((f, t) => supabaseAdmin.from(T_ITEMS).select('lot_code, qty_usage_ct')
    .eq('po_number', po).eq('arrival_time', rit).order('lot_code').range(f, t));
  // LOT yang sama (kalau ada duplikat lama) digabung
  const merged = new Map<string, number>();
  rows.forEach(i => merged.set(i.lot_code, (merged.get(i.lot_code) || 0) + Number(i.qty_usage_ct)));
  return Array.from(merged, ([lot_code, qty_usage_ct]) => ({ lot_code, qty_usage_ct }));
}

/** Detail PO untuk form edit. `scanned` dikirim sebagai array pasangan (Map tidak bisa di-JSON-kan). */
export async function orderDetail(po: string, rit: string) {
  const [items, logs, mon] = await Promise.all([
    currentItems(po, rit),
    fetchPaged<any>((f, t) => supabaseAdmin.from(T_SCAN).select('lot_code, net_weight_kg')
      .eq('po_number', po).eq('arrival_time', rit).order('id').range(f, t)),
    supabaseAdmin.from(T_MON).select('po_number').eq('po_number', po).eq('arrival_time', rit).limit(1),
  ]);
  if (mon.error) throw mon.error;
  const scanned = new Map<string, { boxes: number; netKg: number }>();
  logs.forEach(l => {
    const s = scanned.get(l.lot_code) || { boxes: 0, netKg: 0 };
    s.boxes += 1; s.netKg += Number(l.net_weight_kg) || 0;
    scanned.set(l.lot_code, s);
  });
  const hasMonitoring = (mon.data || []).length > 0;
  return { items, scanned: Array.from(scanned), hasMonitoring, locked: logs.length > 0 || hasMonitoring };
}

/**
 * Halaman scan log untuk export (urut id, lanjut setelah id `after`). Tanpa `until` = halaman pertama: ikut `total`
 * dan batas id, supaya scan yang masuk selama export tidak ikut terhitung. Isi halaman bisa kurang dari `limit`
 * (setelan max-rows project), jadi selesai atau belum ditentukan dari `total`.
 */
export async function scanLogsPage(pos: string[], after: number, until: number | null, limit: number): Promise<ScanLogsPage> {
  let total: number | undefined;
  if (until === null) {
    const last = await supabaseAdmin.from(T_SCAN).select('id').in('po_number', pos).order('id', { ascending: false }).limit(1);
    if (last.error) throw last.error;
    until = Number(last.data?.[0]?.id ?? 0);
    const { count, error } = await supabaseAdmin.from(T_SCAN).select('id', { count: 'exact', head: true }).in('po_number', pos).lte('id', until);
    if (error) throw error;
    if (count === null) throw new Error('Jumlah scan tidak terbaca.');
    total = count;
  }
  const { data, error } = await supabaseAdmin.from(T_SCAN).select('*').in('po_number', pos).gt('id', after).lte('id', until).order('id').limit(limit);
  if (error) throw error;
  // Box WH SFP yang ditimbang: ikut kolom berat aktual + status timbang
  return { rows: await withSfpWeights(data || []), until, ...(total === undefined ? {} : { total }) };
}

const SCAN_QUERY_ORDERS = 100;

/** Data scan untuk order ber-arrival_date from s/d to, per 100 order (JOIN lewat po_number + arrival_time) */
export async function scanQueryPage(from: string, to: string, offset: number): Promise<ScanQueryPage> {
  // head: hitung dulu, karena .range() di luar jumlah baris menghasilkan error 416
  const { count, error: countError } = await supabaseAdmin.from(T_ORD).select('id', { count: 'exact', head: true })
    .gte('arrival_date', from).lte('arrival_date', to);
  if (countError) throw countError;
  const totalOrders = count ?? 0;
  if (offset >= totalOrders) return { rows: [], next: null, totalOrders };

  const { data, error } = await supabaseAdmin.from(T_ORD).select('po_number, arrival_time, arrival_date, wh_id')
    .gte('arrival_date', from).lte('arrival_date', to)
    .order('arrival_date').order('id').range(offset, offset + SCAN_QUERY_ORDERS - 1);
  if (error) throw error;
  const orderOf = new Map((data || []).map(o => [`${o.po_number}___${o.arrival_time}`, o] as const));
  const logs = await fetchByPo<any>(T_SCAN, SCAN_QUERY_SELECT, Array.from(new Set((data || []).map(o => o.po_number))), ['id'], undefined, supabaseAdmin);

  const rows: ScanQueryRow[] = [];
  logs.forEach(({ po_number, arrival_time, ...l }) => {
    // PO yang sama dengan RIT lain (di luar rentang / halaman ini) dilewati
    const o = orderOf.get(`${po_number}___${arrival_time}`);
    if (o) rows.push({ ...l, wh_id: o.wh_id, po_reference: po_number, arrival_date: o.arrival_date });
  });
  const end = offset + SCAN_QUERY_ORDERS;
  return { rows, next: end < totalOrders ? end : null, totalOrders };
}

// ---------------------------------------------------------------------------------------------
// Tulis
// ---------------------------------------------------------------------------------------------

export function parseOrderEdit(body: any) {
  const po = reqText(body?.original?.po_number, 'PO');
  const oldRit = reqTime(body?.original?.arrival_time);
  const header: OrderHeaderEdit = {
    wh_id: reqText(body?.header?.wh_id, 'WHID', 20),
    arrival_date: reqDate(body?.header?.arrival_date),
    arrival_time: reqTime(body?.header?.arrival_time),
    blend_code: text(body?.header?.blend_code, 60) || '-',
  };
  if (!Array.isArray(body?.items) || body.items.length === 0) throw new OrderError('Minimal 1 LOT.');
  if (body.items.length > 2000) throw new OrderError('Terlalu banyak LOT dalam satu PO.');
  const items: OrderItemRow[] = body.items.map((i: any) => ({ lot_code: reqText(i?.lot_code, 'LOT'), qty_usage_ct: reqQty(i?.qty_usage_ct) }));
  if (new Set(items.map(i => i.lot_code)).size !== items.length) throw new OrderError('Ada LOT dobel.');
  return { po, oldRit, header, items };
}

/**
 * Simpan perubahan satu PO (tanpa transaksi), urutan langkah dibuat supaya kegagalan di tengah jalan tidak menghapus item:
 * RIT sama -> diff per LOT; RIT berubah -> buat baris baru dulu, hapus yang lama paling akhir.
 */
export async function saveOrderEdit(po: string, oldRit: string, header: OrderHeaderEdit, items: OrderItemRow[]): Promise<void> {
  const missing = await unknownLots(items.map(i => i.lot_code));
  if (missing.length) throw new OrderError(`SKU belum terdaftar di SKU Master: ${missing.slice(0, 10).join(', ')}`);

  const { data: exists, error: exErr } = await supabaseAdmin.from(T_ORD).select('po_number').eq('po_number', po).eq('arrival_time', oldRit).limit(1);
  if (exErr) throw exErr;
  if (!(exists || []).length) throw new OrderError(`PO ${po} (RIT ${oldRit}) tidak ditemukan.`, 404);

  const oldItems = await currentItems(po, oldRit);
  const newRit = header.arrival_time;
  const head = { wh_id: header.wh_id, arrival_date: header.arrival_date, blend_code: header.blend_code };
  const itemRow = (rit: string, i: OrderItemRow) => ({
    po_number: po, arrival_time: rit, blend_code: header.blend_code, lot_code: i.lot_code,
    qty_usage_ct: i.qty_usage_ct, qty_spare_ct: i.qty_usage_ct, uom: 'CT',
  });

  if (newRit === oldRit) {
    must(await supabaseAdmin.from(T_ORD).update(head).eq('po_number', po).eq('arrival_time', oldRit));

    const oldMap = new Map(oldItems.map(i => [i.lot_code, i.qty_usage_ct]));
    const newLots = new Set(items.map(i => i.lot_code));
    const added = items.filter(i => !oldMap.has(i.lot_code));
    const changed = items.filter(i => oldMap.has(i.lot_code) && oldMap.get(i.lot_code) !== i.qty_usage_ct);
    const removed = oldItems.map(i => i.lot_code).filter(l => !newLots.has(l));

    // Tambah dulu, ubah, baru hapus: kalau gagal di tengah, PO tidak pernah kosong
    if (added.length) must(await supabaseAdmin.from(T_ITEMS).insert(added.map(i => itemRow(oldRit, i))));
    for (const i of changed) {
      must(await supabaseAdmin.from(T_ITEMS).update({ qty_usage_ct: i.qty_usage_ct, qty_spare_ct: i.qty_usage_ct })
        .eq('po_number', po).eq('arrival_time', oldRit).eq('lot_code', i.lot_code));
    }
    if (removed.length) must(await supabaseAdmin.from(T_ITEMS).delete().eq('po_number', po).eq('arrival_time', oldRit).in('lot_code', removed));
    must(await supabaseAdmin.from(T_ITEMS).update({ blend_code: header.blend_code }).eq('po_number', po).eq('arrival_time', oldRit));
    return;
  }

  // ---- RIT berubah (hanya untuk PO yang belum di-scan / belum ada monitoring / belum dispatch) ----
  const [scans, mon, ord] = await Promise.all([
    supabaseAdmin.from(T_SCAN).select('id').eq('po_number', po).eq('arrival_time', oldRit).limit(1),
    supabaseAdmin.from(T_MON).select('po_number').eq('po_number', po).eq('arrival_time', oldRit).limit(1),
    supabaseAdmin.from(T_ORD).select('*').eq('po_number', po).eq('arrival_time', oldRit).maybeSingle(),
  ]);
  if (scans.error) throw scans.error;
  if (mon.error) throw mon.error;
  if (ord.error) throw ord.error;
  if ((scans.data || []).length || (mon.data || []).length || (ord.data as any)?.dispatch_id) {
    throw new OrderError(`PO ${po} sudah di-scan / ada monitoring / dispatch, RIT tidak bisa diubah.`, 409);
  }

  const { data: dup, error: dupErr } = await supabaseAdmin.from(T_ORD).select('po_number').eq('po_number', po).eq('arrival_time', newRit).limit(1);
  if (dupErr) throw dupErr;
  if ((dup || []).length) throw new OrderError(`PO ${po} dengan RIT ${newRit} sudah ada. Hapus / edit PO tersebut dulu.`, 409);

  must(await supabaseAdmin.from(T_ORD).insert({ po_number: po, arrival_time: newRit, ...head }));
  try {
    must(await supabaseAdmin.from(T_ITEMS).insert(items.map(i => itemRow(newRit, i))));
    // po_status (centang grouping / QC) ikut pindah; tabel ini opsional
    await supabaseAdmin.from(T_STATUS).update({ arrival_time: newRit }).eq('po_number', po).eq('arrival_time', oldRit);
  } catch (err) {
    // Gagal sebelum data lama dihapus: buang baris baru (best effort), data lama tetap utuh
    await supabaseAdmin.from(T_ITEMS).delete().eq('po_number', po).eq('arrival_time', newRit);
    await supabaseAdmin.from(T_ORD).delete().eq('po_number', po).eq('arrival_time', newRit);
    throw err;
  }
  must(await supabaseAdmin.from(T_ITEMS).delete().eq('po_number', po).eq('arrival_time', oldRit));
  must(await supabaseAdmin.from(T_ORD).delete().eq('po_number', po).eq('arrival_time', oldRit));
}

export const IMPORT_MAX_ITEMS = 20000;

/** Validasi baris import (hasil parsing Excel di browser) */
export function parseImportItems(v: unknown) {
  if (!Array.isArray(v) || v.length === 0) throw new OrderError('Tidak ada baris order untuk disimpan.');
  if (v.length > IMPORT_MAX_ITEMS) throw new OrderError(`Maksimal ${IMPORT_MAX_ITEMS} baris per import.`);
  return v.map((i: any, idx: number) => {
    try {
      const qty = reqQty(i?.qty_usage_ct);
      return {
        wh_id: text(i?.wh_id, 20) || 'WH01',
        po_number: reqText(i?.po_number, 'PO'),
        blend_code: text(i?.blend_code, 60) || '-',
        lot_code: reqText(i?.lot_code, 'LOT'),
        qty_usage_ct: qty,
        qty_spare_ct: Number.isFinite(Number(i?.qty_spare_ct)) && Number(i?.qty_spare_ct) > 0 ? +Number(i.qty_spare_ct).toFixed(4) : qty,
        arrival_date: reqDate(i?.arrival_date),
        arrival_time: reqTime(i?.arrival_time),
      };
    } catch (e) {
      if (e instanceof OrderError) throw new OrderError(`Baris ${idx + 1}: ${e.message}`);
      throw e;
    }
  });
}

/** Import order dalam satu transaksi (fungsi import_orders): header di-upsert, item PO + RIT yang di-upload ulang diganti, scan log tidak tersentuh */
export async function importOrders(items: ReturnType<typeof parseImportItems>): Promise<{ orders: number; items: number }> {
  const missing = await unknownLots(Array.from(new Set(items.map(i => i.lot_code))));
  if (missing.length) throw new OrderError(`SKU belum terdaftar di SKU Master: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ` (+${missing.length - 10})` : ''}`);

  const seen = new Set<string>();
  for (const i of items) {
    const k = `${i.po_number}___${i.arrival_time}___${i.lot_code}`;
    if (seen.has(k)) throw new OrderError(`LOT ${i.lot_code} dobel di PO ${i.po_number} (RIT ${i.arrival_time}).`);
    seen.add(k);
  }

  const { data, error } = await supabaseAdmin.rpc('import_orders', { p_items: items });
  if (error) throw error;
  return data as { orders: number; items: number };
}

export function parseOrderGroups(raw: unknown): { rit: string; pos: string[] }[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 500) throw new OrderError('Daftar PO yang dihapus tidak valid.');
  return raw.map((g: { rit?: unknown; pos?: unknown }) => ({ rit: reqTime(g?.rit), pos: stringList(g?.pos, 'PO', 20000) }));
}

/** Jumlah PO dan scan log yang akan ikut terhapus oleh deleteOrderGroups (untuk konfirmasi hapus massal) */
export async function countOrderGroups(groups: { rit: string; pos: string[] }[]): Promise<{ orders: number; scans: number }> {
  const count = async (table: string) => {
    let sum = 0;
    for (const g of groups) {
      for (let i = 0; i < g.pos.length; i += 100) {
        const { count: n, error } = await supabaseAdmin.from(table).select('id', { count: 'exact', head: true })
          .in('po_number', g.pos.slice(i, i + 100)).eq('arrival_time', g.rit);
        if (error) throw error;
        if (n === null) throw new Error(`Jumlah baris ${table} tidak terbaca.`);
        sum += n;
      }
    }
    return sum;
  };
  const [orders, scans] = await Promise.all([count(T_ORD), count(T_SCAN)]);
  return { orders, scans };
}

const CHILD_TABLES = [T_SCAN, T_MON, T_STATUS, T_ITEMS];

/** Hapus PO per kelompok RIT beserta item, scan log, monitoring, status. PO yang sama di RIT lain tidak ikut. */
export async function deleteOrderGroups(groups: { rit: string; pos: string[] }[]): Promise<number> {
  let count = 0;
  for (const g of groups) {
    for (let i = 0; i < g.pos.length; i += 100) {
      const chunk = g.pos.slice(i, i + 100);
      for (const table of CHILD_TABLES) {
        const { error } = await supabaseAdmin.from(table).delete().in('po_number', chunk).eq('arrival_time', g.rit);
        // po_status opsional: abaikan kalau tabelnya belum dibuat
        if (error && table !== T_STATUS) throw error;
      }
      must(await supabaseAdmin.from(T_ORD).delete().in('po_number', chunk).eq('arrival_time', g.rit));
      count += chunk.length;
    }
  }
  return count;
}
