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
  const [items, logs, mon] = await Promise.all([
    fetchPaged<any>((f, t) => supabase.from('vcp-op-order_items').select('lot_code, qty_usage_ct')
      .eq('po_number', po).eq('arrival_time', rit).order('lot_code').range(f, t)),
    fetchPaged<any>((f, t) => supabase.from('vcp-op-scan_logs').select('lot_code, net_weight_kg')
      .eq('po_number', po).eq('arrival_time', rit).order('id').range(f, t)),
    supabase.from('vcp-op-staging_monitoring_logs').select('po_number').eq('po_number', po).eq('arrival_time', rit).limit(1),
  ]);
  if (mon.error) throw mon.error;

  // LOT yang sama (kalau ada duplikat lama) digabung
  const merged = new Map<string, number>();
  items.forEach(i => merged.set(i.lot_code, (merged.get(i.lot_code) || 0) + Number(i.qty_usage_ct)));
  const scanned = new Map<string, { boxes: number; netKg: number }>();
  logs.forEach(l => {
    const s = scanned.get(l.lot_code) || { boxes: 0, netKg: 0 };
    s.boxes += 1; s.netKg += Number(l.net_weight_kg) || 0;
    scanned.set(l.lot_code, s);
  });
  const hasMonitoring = (mon.data || []).length > 0;
  return {
    items: Array.from(merged, ([lot_code, qty_usage_ct]) => ({ lot_code, qty_usage_ct })),
    scanned, hasMonitoring, locked: logs.length > 0 || hasMonitoring,
  };
}

const T_ORD = 'vcp-op-orders';
const T_ITEMS = 'vcp-op-order_items';
const must = ({ error }: { error: any }) => { if (error) throw error; };

/**
 * Simpan perubahan satu PO. Client-side (tanpa transaksi), urutan langkah dibuat supaya kegagalan di tengah jalan
 * tidak menghapus item: RIT sama -> diff per LOT; RIT berubah -> buat baris baru dulu, hapus yang lama paling akhir.
 */
export async function saveOrderEdit(
  original: { po_number: string; arrival_time: string },
  oldItems: OrderItemRow[],
  header: OrderHeaderEdit,
  items: OrderItemRow[],
): Promise<void> {
  const po = original.po_number;
  const oldRit = original.arrival_time;
  const newRit = header.arrival_time;
  const head = { wh_id: header.wh_id, arrival_date: header.arrival_date, blend_code: header.blend_code };
  const itemRow = (rit: string, i: OrderItemRow) => ({
    po_number: po, arrival_time: rit, blend_code: header.blend_code, lot_code: i.lot_code,
    qty_usage_ct: i.qty_usage_ct, qty_spare_ct: i.qty_usage_ct, uom: 'CT',
  });

  if (newRit === oldRit) {
    must(await supabase.from(T_ORD).update(head).eq('po_number', po).eq('arrival_time', oldRit));

    const oldMap = new Map(oldItems.map(i => [i.lot_code, i.qty_usage_ct]));
    const newLots = new Set(items.map(i => i.lot_code));
    const added = items.filter(i => !oldMap.has(i.lot_code));
    const changed = items.filter(i => oldMap.has(i.lot_code) && oldMap.get(i.lot_code) !== i.qty_usage_ct);
    const removed = oldItems.map(i => i.lot_code).filter(l => !newLots.has(l));

    // Tambah dulu, ubah, baru hapus: kalau gagal di tengah, PO tidak pernah kosong
    if (added.length) must(await supabase.from(T_ITEMS).insert(added.map(i => itemRow(oldRit, i))));
    for (const i of changed) {
      must(await supabase.from(T_ITEMS).update({ qty_usage_ct: i.qty_usage_ct, qty_spare_ct: i.qty_usage_ct })
        .eq('po_number', po).eq('arrival_time', oldRit).eq('lot_code', i.lot_code));
    }
    if (removed.length) must(await supabase.from(T_ITEMS).delete().eq('po_number', po).eq('arrival_time', oldRit).in('lot_code', removed));
    must(await supabase.from(T_ITEMS).update({ blend_code: header.blend_code }).eq('po_number', po).eq('arrival_time', oldRit));
    return;
  }

  // ---- RIT berubah (hanya untuk PO yang belum di-scan) ----
  // Cek ulang saat simpan: bisa saja ada scan masuk setelah form dibuka
  const { data: scans, error: scanErr } = await supabase.from('vcp-op-scan_logs').select('id').eq('po_number', po).eq('arrival_time', oldRit).limit(1);
  if (scanErr) throw scanErr;
  if ((scans || []).length) throw new Error(`PO ${po} sudah di-scan, RIT tidak bisa diubah.`);

  const { data: dup, error: dupErr } = await supabase.from(T_ORD).select('po_number').eq('po_number', po).eq('arrival_time', newRit).limit(1);
  if (dupErr) throw dupErr;
  if ((dup || []).length) throw new Error(`PO ${po} dengan RIT ${newRit} sudah ada. Hapus / edit PO tersebut dulu.`);

  must(await supabase.from(T_ORD).insert({ po_number: po, arrival_time: newRit, ...head }));
  try {
    must(await supabase.from(T_ITEMS).insert(items.map(i => itemRow(newRit, i))));
    // po_status (centang grouping / QC) ikut pindah; tabel ini opsional
    await supabase.from('vcp-op-po_status').update({ arrival_time: newRit }).eq('po_number', po).eq('arrival_time', oldRit);
  } catch (err) {
    // Gagal sebelum data lama dihapus: buang baris baru (best effort), data lama tetap utuh
    await supabase.from(T_ITEMS).delete().eq('po_number', po).eq('arrival_time', newRit);
    await supabase.from(T_ORD).delete().eq('po_number', po).eq('arrival_time', newRit);
    throw err;
  }
  must(await supabase.from(T_ITEMS).delete().eq('po_number', po).eq('arrival_time', oldRit));
  must(await supabase.from(T_ORD).delete().eq('po_number', po).eq('arrival_time', oldRit));
}
