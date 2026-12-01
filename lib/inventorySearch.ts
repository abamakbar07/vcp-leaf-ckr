/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/inventorySearch.ts - pencarian detail Inventory Balance (filter dikerjakan di database, hasil di-page)
import { supabase } from './supabaseClient';
import { fetchPaged } from './db';
import { shiftDays } from './orders';

export type FumFilter = 'all' | 'valid' | 'expired' | 'nodate';
export type IbSort = 'fum_asc' | 'location' | 'sku';

export interface IbSearchFilters {
  sku: string;            // satu atau beberapa token, dipisah spasi / koma / baris baru (awalan cocok)
  location: string;       // cocok ke Location ID atau Zone ID (mengandung teks)
  serial: string;
  customer: string;
  skuList: string[] | null; // hasil resolusi Material Type -> daftar SKU (null = tidak difilter)
  fumFrom: string;        // YYYY-MM-DD atau ''
  fumTo: string;
  fumStatus: FumFilter;
  delivery: string;       // tanggal pengiriman acuan umur fumigasi
  limit: number;          // batas umur fumigasi (hari)
  onlyAvailable: boolean; // qty_availed > 0
  sort: IbSort;
}

export interface IbDetail {
  id: number; customer_id: string | null; sku: string; sku_desc: string | null;
  location_id: string | null; zone_id: string | null; zone_group: string | null; serial_no: string | null;
  fumigation_date_eff: string | null; fum_from_registry: boolean; qty_fm: number; qty_availed: number; inventory_type: string | null;
}

export const IB_COLUMNS = 'id, customer_id, sku, sku_desc, location_id, zone_id, zone_group, serial_no, fumigation_date_eff, fum_from_registry, qty_fm, qty_availed, inventory_type';

// Buang karakter yang punya arti khusus di filter PostgREST (koma, kurung, %, *)
const clean = (s: string) => s.replace(/[^A-Za-z0-9_\-./ ]/g, '').trim();
const tokens = (s: string) => s.split(/[\s,;]+/).map(clean).filter(Boolean);

export function buildIbQuery(f: IbSearchFilters, opts: { count?: boolean } = {}) {
  let q: any = supabase.from('inventory_balance_current').select(IB_COLUMNS, opts.count ? { count: 'exact' } : undefined);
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

const num = (r: any): IbDetail => ({ ...r, qty_fm: Number(r.qty_fm) || 0, qty_availed: Number(r.qty_availed) || 0 });

export async function searchIb(f: IbSearchFilters, page: number, pageSize: number): Promise<{ rows: IbDetail[]; total: number }> {
  const { data, error, count } = await buildIbQuery(f, { count: true }).range(page * pageSize, page * pageSize + pageSize - 1);
  if (error) throw error;
  return { rows: (data || []).map(num), total: count ?? (data || []).length };
}

export async function exportAllIb(f: IbSearchFilters, cap = 50000): Promise<IbDetail[]> {
  const rows = await fetchPaged<any>((from, to) => buildIbQuery(f).range(from, Math.min(to, cap - 1)));
  return rows.slice(0, cap).map(num);
}
