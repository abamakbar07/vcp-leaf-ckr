// lib/kainMori.ts - nomor kain mori default: KM-<WH>-<urutan PO+RIT di hari order itu pada WH tsb, 2 digit>
// Contoh: KM-HMS-04 = order ke-4 tanggal itu di WH HMS (urut ETA/RIT lalu No. PO, sama dengan urutan daftar order).
import { api } from './apiClient';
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

/** Ambil dari server (semua order di tanggal PO itu), supaya urutan benar walau daftar lokal terpotong. */
export async function fetchDefaultKainMori(po: string, rit: string): Promise<string | null> {
  const q = new URLSearchParams({ po, rit });
  const { kainMori } = await api<{ kainMori: string | null }>(`/api/scanner/kain-mori?${q}`);
  return kainMori;
}
