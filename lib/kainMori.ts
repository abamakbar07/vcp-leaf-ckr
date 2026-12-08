// lib/kainMori.ts - nomor kain mori default: KM-<WH>-<urutan PO+RIT di hari order itu pada WH tsb, 2 digit>
// Contoh: KM-HMS-04 = order ke-4 tanggal itu di WH HMS (urut ETA/RIT lalu No. PO, sama dengan urutan daftar order).
import { supabase } from './supabaseClient';
import { whOf } from './db';

type OrderKey = { po_number: string; arrival_time: string | null; wh_id?: string | null };

export function kainMoriNumber(wh: string, seq: number): string {
  return `KM-${wh.trim().toUpperCase()}-${String(seq).padStart(2, '0')}`;
}

/** Hitung dari daftar order SATU tanggal (semua WH boleh, difilter di sini). null kalau PO+RIT tidak ada. */
export function kainMoriFromOrders(dayOrders: OrderKey[], po: string, rit: string): string | null {
  const target = dayOrders.find(o => o.po_number === po && (o.arrival_time || '-') === rit);
  if (!target) return null;
  const wh = whOf(target);
  const list = dayOrders
    .filter(o => whOf(o) === wh)
    .map(o => ({ po: o.po_number, rit: o.arrival_time || '-' }))
    .sort((a, b) => a.rit.localeCompare(b.rit) || a.po.localeCompare(b.po));
  const seen = new Set<string>();
  const uniq = list.filter(o => { const k = `${o.po}|${o.rit}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const idx = uniq.findIndex(o => o.po === po && o.rit === rit);
  return idx < 0 ? null : kainMoriNumber(wh, idx + 1);
}

/** Ambil langsung dari DB (semua order di tanggal PO itu), supaya urutan benar walau daftar lokal terpotong. */
export async function fetchDefaultKainMori(po: string, rit: string): Promise<string | null> {
  const { data: ord, error } = await supabase.from('vcp-op-orders').select('arrival_date')
    .eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
  if (error) throw error;
  if (!ord?.arrival_date) return null;
  const { data, error: e2 } = await supabase.from('vcp-op-orders').select('po_number, arrival_time, wh_id')
    .eq('arrival_date', ord.arrival_date).limit(5000);
  if (e2) throw e2;
  return kainMoriFromOrders(data || [], po, rit);
}
