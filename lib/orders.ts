/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/orders.ts - query order berbasis rentang tanggal (tidak lagi menarik seluruh riwayat order)
import { supabase } from './supabaseClient';
import { fetchByPo, fetchPaged } from './db';

export const todayLocal = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, zona waktu perangkat

export function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

// Order dengan arrival_date >= (hari ini - sinceDays). sinceDays = null -> semua. Order masa depan selalu ikut.
export async function fetchOrders(sinceDays: number | null, ascending = false): Promise<any[]> {
  const since = sinceDays === null ? null : shiftDays(todayLocal(), -sinceDays);
  return fetchPaged<any>((f, t) => {
    let q: any = supabase.from('vcp-op-orders').select('*');
    if (since) q = q.gte('arrival_date', since);
    return q.order('arrival_date', { ascending }).order('arrival_time').order('po_number').range(f, t);
  });
}

// Cari satu PO langsung ke database (dipakai kalau PO tidak ada di rentang yang sudah dimuat)
export async function findOrdersByPo(po: string): Promise<any[]> {
  const { data, error } = await supabase.from('vcp-op-orders').select('*').eq('po_number', po).order('arrival_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

// Ringkasan item (jumlah LOT + total CT) hanya untuk PO yang diminta
export async function fetchItemStats(orders: { po_number: string; arrival_time: string }[]): Promise<Map<string, { lots: number; ct: number }>> {
  const poList = Array.from(new Set(orders.map(o => o.po_number)));
  const want = new Set(orders.map(o => `${o.po_number}___${o.arrival_time}`));
  const items = await fetchByPo<any>('vcp-op-order_items', 'po_number, arrival_time, qty_usage_ct', poList, ['po_number', 'arrival_time', 'lot_code']);
  const m = new Map<string, { lots: number; ct: number }>();
  items.forEach(i => {
    const k = `${i.po_number}___${i.arrival_time}`;
    if (!want.has(k)) return;
    const cur = m.get(k) || { lots: 0, ct: 0 };
    cur.lots += 1; cur.ct += Number(i.qty_usage_ct);
    m.set(k, cur);
  });
  return m;
}
