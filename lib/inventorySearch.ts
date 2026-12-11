/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/inventorySearch.ts - pencarian detail Inventory Balance (filter dikerjakan di server/database, hasil di-page).
// Query-nya ada di lib/ibSearchServer.ts (POST /api/inventory/search); file ini hanya tipe + pemanggil API.
import { api } from './apiClient';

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

const num = (r: any): IbDetail => ({ ...r, qty_fm: Number(r.qty_fm) || 0, qty_availed: Number(r.qty_availed) || 0 });
const SEARCH_URL = '/api/inventory/search';

export async function searchIb(f: IbSearchFilters, page: number, pageSize: number): Promise<{ rows: IbDetail[]; total: number }> {
  const res = await api<{ rows: any[]; total: number | null }>(SEARCH_URL, { method: 'POST', json: { filters: f, page, pageSize, count: true } });
  return { rows: res.rows.map(num), total: res.total ?? res.rows.length };
}

// Export: diambil per halaman 5000 baris (batas ukuran respons server), sampai habis atau cap tercapai
const EXPORT_PAGE = 5000;
export async function exportAllIb(f: IbSearchFilters, cap = 50000): Promise<IbDetail[]> {
  const out: IbDetail[] = [];
  for (let page = 0; out.length < cap; page++) {
    const { rows } = await api<{ rows: any[] }>(SEARCH_URL, { method: 'POST', json: { filters: f, page, pageSize: EXPORT_PAGE, count: false } });
    out.push(...rows.map(num));
    if (rows.length < EXPORT_PAGE) break;
  }
  return out.slice(0, cap);
}
