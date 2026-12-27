/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/orders.ts - query order berbasis rentang tanggal (tidak lagi menarik seluruh riwayat order)
// Data diambil lewat /api/orders* dan /api/admin/orders* (sesi login), bukan query Supabase langsung dari browser.
import { api } from './apiClient';
import { compareScanRows, type ScanQueryPage, type ScanQueryRow } from './scanQuery';

export const todayLocal = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, zona waktu perangkat

export function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

// Order dengan arrival_date >= (hari ini - sinceDays). sinceDays = null -> semua. Order masa depan selalu ikut.
export async function fetchOrders(sinceDays: number | null, ascending = false): Promise<any[]> {
  // Batas tanggal dihitung dari zona waktu perangkat (sama seperti sebelumnya)
  const params = new URLSearchParams();
  if (sinceDays !== null) params.set('since', shiftDays(todayLocal(), -sinceDays));
  if (ascending) params.set('asc', '1');
  return (await api<{ orders: any[] }>(`/api/orders?${params}`)).orders;
}

// Cari satu PO langsung ke database (dipakai kalau PO tidak ada di rentang yang sudah dimuat)
export async function findOrdersByPo(po: string): Promise<any[]> {
  return (await api<{ orders: any[] }>(`/api/orders?po=${encodeURIComponent(po)}`)).orders;
}

// Ringkasan item (jumlah LOT + total CT) hanya untuk PO yang diminta
export async function fetchItemStats(orders: { po_number: string; arrival_time: string }[]): Promise<Map<string, { lots: number; ct: number }>> {
  const m = new Map<string, { lots: number; ct: number }>();
  const pairs = orders.map(o => ({ po_number: o.po_number, arrival_time: o.arrival_time }));
  for (let i = 0; i < pairs.length; i += 1000) {
    const { stats } = await api<{ stats: Record<string, { lots: number; ct: number }> }>('/api/orders/item-stats', { method: 'POST', json: { orders: pairs.slice(i, i + 1000) } });
    Object.entries(stats).forEach(([k, v]) => m.set(k, v));
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// Edit PO dari Master Data Order (admin)
// ---------------------------------------------------------------------------------------------

export interface OrderItemRow { lot_code: string; qty_usage_ct: number }
export interface OrderDetail {
  items: OrderItemRow[];
  /** hasil scan per LOT (scan log tidak pernah diubah oleh edit) */
  scanned: Map<string, { boxes: number; netKg: number }>;
  hasMonitoring: boolean;
  /** PO sudah di-scan / ada monitoring: RIT tidak boleh diubah */
  locked: boolean;
}
export interface OrderHeaderEdit { wh_id: string; arrival_date: string; arrival_time: string; blend_code: string }

/** Format RIT yang disimpan: HH:mm:ss (sama seperti hasil import Excel) */
export const normRit = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? `${t}:00` : t);

export async function loadOrderDetail(po: string, rit: string): Promise<OrderDetail> {
  const params = new URLSearchParams({ po, rit });
  const d = await api<{ items: OrderItemRow[]; scanned: [string, { boxes: number; netKg: number }][]; hasMonitoring: boolean; locked: boolean }>(
    `/api/admin/orders/detail?${params}`);
  return { items: d.items, scanned: new Map(d.scanned), hasMonitoring: d.hasMonitoring, locked: d.locked };
}

/**
 * Simpan perubahan satu PO. Diproses di server (lib/ordersData.ts): item lama dibaca ulang di sana,
 * RIT hanya boleh berubah kalau PO belum di-scan / monitoring / dispatch.
 */
export async function saveOrderEdit(
  original: { po_number: string; arrival_time: string },
  header: OrderHeaderEdit,
  items: OrderItemRow[],
): Promise<void> {
  await api('/api/admin/orders/detail', { method: 'PUT', json: { original, header, items } });
}

/** Import order hasil parsing Excel (server memvalidasi & mengganti item PO + RIT yang di-upload ulang) */
export async function importOrders(items: unknown[]): Promise<{ orders: number; items: number }> {
  return api('/api/admin/orders', { method: 'POST', json: { items } });
}

/** PO + RIT yang sudah ada di database untuk daftar PO */
export async function existingOrderKeys(pos: string[]): Promise<{ po_number: string; arrival_time: string }[]> {
  return (await api<{ rows: { po_number: string; arrival_time: string }[] }>('/api/admin/orders/existing', { method: 'POST', json: { pos } })).rows;
}

type OrderGroup = { rit: string; pos: string[] };

// Maks 200 PO per request supaya hapus massal tidak kena batas waktu fungsi server
function orderGroupBatches(groups: OrderGroup[]): OrderGroup[][] {
  const MAX = 200;
  const batches: OrderGroup[][] = [];
  let cur: OrderGroup[] = [];
  let size = 0;
  for (const g of groups) {
    for (let i = 0; i < g.pos.length; i += MAX) {
      const part = g.pos.slice(i, i + MAX);
      if (size + part.length > MAX && cur.length) { batches.push(cur); cur = []; size = 0; }
      cur.push({ rit: g.rit, pos: part }); size += part.length;
    }
  }
  if (cur.length) batches.push(cur);
  return batches;
}

/** Jumlah PO dan scan log di database yang akan ikut terhapus oleh deleteOrderGroups */
export async function countOrderGroups(groups: OrderGroup[]): Promise<{ orders: number; scans: number }> {
  const sum = { orders: 0, scans: 0 };
  for (const b of orderGroupBatches(groups)) {
    const n = await api<{ orders: number; scans: number }>('/api/admin/orders/delete-preview', { method: 'POST', json: { groups: b } });
    sum.orders += n.orders; sum.scans += n.scans;
  }
  return sum;
}

/** Hapus PO per RIT beserta item, scan log, monitoring, status */
export async function deleteOrderGroups(groups: OrderGroup[]): Promise<number> {
  let deleted = 0;
  for (const b of orderGroupBatches(groups)) deleted += (await api<{ deleted: number }>('/api/admin/orders', { method: 'DELETE', json: { groups: b } })).deleted;
  return deleted;
}

/** Data scan semua order dengan tanggal kirim from s/d to, urut tanggal kirim lalu waktu scan */
export async function fetchScanQuery(from: string, to: string, onProgress?: (doneOrders: number, totalOrders: number) => void): Promise<ScanQueryRow[]> {
  // Map per id: order yang bergeser halaman saat data berubah tidak menghasilkan baris dobel
  const byId = new Map<number, ScanQueryRow>();
  for (let offset: number | null = 0; offset !== null;) {
    const page: ScanQueryPage = await api<ScanQueryPage>(`/api/admin/scan-query?${new URLSearchParams({ from, to, offset: String(offset) })}`);
    page.rows.forEach(r => byId.set(Number(r.id), r));
    onProgress?.(page.next ?? page.totalOrders, page.totalOrders);
    offset = page.next;
  }
  return Array.from(byId.values()).sort(compareScanRows);
}

/** Satu halaman scan log. `total` hanya ada di halaman pertama; `until` = batas id yang dikirim lagi untuk halaman berikutnya. */
export interface ScanLogsPage { rows: any[]; until: number; total?: number }

/** Semua scan log untuk daftar PO (semua RIT). Error kalau jumlahnya tidak sama dengan hitungan database. */
export async function fetchScanLogs(pos: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < pos.length; i += 100) {
    const group = pos.slice(i, i + 100);
    let after = 0, until: number | undefined, total = 0, got = 0;
    do {
      const page: ScanLogsPage = await api<ScanLogsPage>('/api/admin/scan-logs', { method: 'POST', json: { pos: group, after, until, limit: 1000 } });
      if (until === undefined) { until = page.until; total = page.total ?? NaN; }
      if (page.rows.length === 0) break;
      out.push(...page.rows);
      got += page.rows.length;
      after = Number(page.rows[page.rows.length - 1].id);
    } while (got < total);
    if (got !== total) throw new Error(`Data scan tidak lengkap (${got} dari ${total}). File tidak dibuat, coba export lagi.`);
  }
  return out;
}
