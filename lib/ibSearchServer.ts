/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/ibSearchServer.ts - SERVER ONLY. Query Inventory Balance (halaman /inventory) lewat service role:
// pencarian detail ber-filter, ringkasan stok per SKU (rpc inventory_summary), lokasi per SKU, cari SN, kartu stok.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { shiftDays } from '@/lib/orders';
import { IB_COLUMNS, type FumFilter, type IbSearchFilters, type IbSort } from '@/lib/inventorySearch';

export class IbError extends ApiError {}

const V_IB = 'inventory_balance_current';
export const IB_PAGE_MAX = 5000;
const SKU_LIST_MAX = 3000;
const DETAIL_COLS = 'id, customer_id, sku, zone_id, zone_group, serial_no, fumigation_date_eff, fum_from_registry, qty_fm, qty_availed, inventory_type';

// Buang karakter yang punya arti khusus di filter PostgREST (koma, kurung, %, *)
const clean = (s: string) => s.replace(/[^A-Za-z0-9_\-./ ]/g, '').trim();
const tokens = (s: string) => s.split(/[\s,;]+/).map(clean).filter(Boolean).slice(0, 50);
const str = (v: unknown, max = 200) => String(v ?? '').slice(0, max);
const ymd = (v: unknown) => { const s = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; };

const FUM: FumFilter[] = ['all', 'valid', 'expired', 'nodate'];
const SORT: IbSort[] = ['fum_asc', 'location', 'sku'];

/** Filter dari browser -> nilai aman (tipe & panjang dibatasi) */
export function parseIbFilters(f: any): IbSearchFilters {
  if (!f || typeof f !== 'object') throw new IbError('Filter tidak valid.');
  let skuList: string[] | null = null;
  if (Array.isArray(f.skuList)) {
    if (f.skuList.length > SKU_LIST_MAX) throw new IbError(`Maksimal ${SKU_LIST_MAX} SKU per filter.`);
    skuList = f.skuList.map((s: unknown) => clean(str(s, 60))).filter(Boolean);
  }
  const limit = Number(f.limit);
  return {
    sku: str(f.sku, 2000), location: str(f.location, 500), serial: str(f.serial, 100), customer: clean(str(f.customer, 60)),
    skuList,
    fumFrom: ymd(f.fumFrom), fumTo: ymd(f.fumTo),
    fumStatus: FUM.includes(f.fumStatus) ? f.fumStatus : 'all',
    delivery: ymd(f.delivery),
    limit: Number.isInteger(limit) && limit > 0 && limit <= 3650 ? limit : 90,
    onlyAvailable: f.onlyAvailable === true,
    sort: SORT.includes(f.sort) ? f.sort : 'sku',
  };
}

function buildIbQuery(f: IbSearchFilters, count: boolean) {
  let q: any = db.from(V_IB).select(IB_COLUMNS, count ? { count: 'exact' } : undefined);
  if (f.onlyAvailable) q = q.gt('qty_availed', 0);
  if (f.customer) q = q.eq('customer_id', f.customer);

  const skuTokens = tokens(f.sku);
  if (skuTokens.length > 0) q = q.or(skuTokens.map(t => `sku.ilike.${t}%`).join(','));
  if (f.skuList) q = q.in('sku', f.skuList.length > 0 ? f.skuList : ['__NO_MATCH__']);

  const locTokens = tokens(f.location);
  if (locTokens.length > 0) q = q.or(locTokens.flatMap(t => [`location_id.ilike.%${t}%`, `zone_id.ilike.%${t}%`]).join(','));

  const sn = clean(f.serial);
  if (sn) q = q.ilike('serial_no', `%${sn}%`);

  if (f.fumFrom) q = q.gte('fumigation_date_eff', f.fumFrom);
  if (f.fumTo) q = q.lte('fumigation_date_eff', f.fumTo);

  // Valid = umur <= batas pada tanggal pengiriman  <=>  tanggal fumigasi >= pengiriman - batas
  const cutoff = f.delivery ? shiftDays(f.delivery, -f.limit) : '';
  if (f.fumStatus === 'nodate') q = q.is('fumigation_date_eff', null);
  else if (f.fumStatus === 'valid' && cutoff) q = q.gte('fumigation_date_eff', cutoff);
  else if (f.fumStatus === 'expired' && cutoff) q = q.lt('fumigation_date_eff', cutoff);

  if (f.sort === 'fum_asc') q = q.order('fumigation_date_eff', { ascending: true, nullsFirst: false });
  else if (f.sort === 'location') q = q.order('zone_id', { ascending: true }).order('sku', { ascending: true });
  else q = q.order('sku', { ascending: true }).order('fumigation_date_eff', { ascending: true, nullsFirst: false });
  return q.order('id', { ascending: true });
}

const DB_PAGE = 1000; // batas baris per request PostgREST (max-rows Supabase)

/** Satu halaman hasil pencarian (+ total kalau count). Halaman > 1000 baris diambil per 1000 dari database. */
export async function searchIbPage(f: IbSearchFilters, page: number, pageSize: number, count: boolean) {
  const start = page * pageSize;
  const end = start + pageSize; // eksklusif
  const rows: any[] = [];
  let total: number | null = null;
  for (let from = start; from < end; from += DB_PAGE) {
    const to = Math.min(from + DB_PAGE, end) - 1;
    const withCount = count && from === start;
    const { data, error, count: c } = await buildIbQuery(f, withCount).range(from, to);
    if (error) throw error;
    if (withCount) total = c ?? null;
    rows.push(...(data || []));
    if (!data || data.length < to - from + 1) break;
  }
  return { rows, total: count ? total ?? rows.length : null };
}

/** Ringkasan stok per SKU + customer pada tanggal pengiriman (rpc inventory_summary) */
export async function ibSummary(delivery: string, limit: number) {
  const { data, error } = await db.rpc('inventory_summary', { p_delivery: delivery, p_limit: limit });
  if (error) throw error;
  return data || [];
}

/** Lokasi stok tersedia untuk satu SKU + customer (maks 5000 baris) */
export async function ibLocations(sku: string, customer: string | null) {
  let q: any = db.from(V_IB).select(DETAIL_COLS).eq('sku', sku).gt('qty_availed', 0);
  q = customer ? q.eq('customer_id', customer) : q.is('customer_id', null);
  const { data, error } = await q.order('id').limit(5000);
  if (error) throw error;
  return data || [];
}

export async function ibBySerial(sn: string) {
  const { data, error } = await db.from(V_IB).select(DETAIL_COLS).eq('serial_no', sn);
  if (error) throw error;
  return data || [];
}

/** Kartu stok: total qty tersedia per Zone + SKU (diagregasi di server supaya respons kecil) */
export async function ibStockCard() {
  const rows = await fetchPaged<any>((f, t) => db.from(V_IB).select('id, zone_id, sku, qty_availed, warehousing_date').gt('qty_availed', 0).order('id').range(f, t));
  const agg = new Map<string, { id: string; location: string; lot_code: string; stock_box: number; wh_dates: string[] }>();
  for (const r of rows) {
    const qty = Number(r.qty_availed) || 0;
    if (qty <= 0) continue;
    const location = String(r.zone_id ?? '').trim().toUpperCase() || 'UNASSIGNED';
    const lot = String(r.sku ?? '').trim() || '-';
    const whDate = String(r.warehousing_date ?? '').slice(0, 10);
    const key = `${location}::${lot}`;
    let cur = agg.get(key);
    if (cur) cur.stock_box += qty;
    else agg.set(key, (cur = { id: key, location, lot_code: lot, stock_box: qty, wh_dates: [] }));
    // Warehousing date unik per Zone + SKU, dipakai filter tanggal masuk di modal print
    if (/^\d{4}-\d{2}-\d{2}$/.test(whDate) && !cur.wh_dates.includes(whDate)) cur.wh_dates.push(whDate);
  }
  for (const v of agg.values()) v.wh_dates.sort();
  return Array.from(agg.values()).sort((a, b) => a.location.localeCompare(b.location) || a.lot_code.localeCompare(b.lot_code));
}
