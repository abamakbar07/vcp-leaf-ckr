/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/db.ts - helper query: paging (batas 1000 baris/request di Supabase) + chunk untuk .in()
// Dipakai di server dengan supabaseAdmin (client wajib dikirim); whOf aman dipakai di browser.
import type { SupabaseClient } from '@supabase/supabase-js';

const PAGE = 1000;
const CHUNK = 100;

// Respons terbesar yang baru diterima = bukti minimal setelan max-rows project (bisa di bawah PAGE).
// Dilupakan tiap menit supaya perubahan setelan itu ikut terbaca oleh server yang sedang jalan.
let biggestPage = 0;
let biggestPageAt = 0;

export async function fetchPaged<T = any>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>
): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    if (Date.now() - biggestPageAt > 60_000) { biggestPage = 0; biggestPageAt = Date.now(); }
    const { data, error } = await build(out.length, out.length + PAGE - 1);
    if (error) throw error;
    const n = data?.length ?? 0;
    out.push(...(data || []));
    // Halaman pendek belum tentu yang terakhir: bisa dipotong max-rows. Yakin habis hanya kalau kosong,
    // atau lebih pendek dari respons yang terbukti bisa lolos.
    if (n < biggestPage || n === 0) return out;
    biggestPage = n;
  }
}

// Ambil semua baris dari tabel untuk daftar PO (di-chunk supaya URL tidak kepanjangan, di-page per 1000)
export async function fetchByPo<T = any>(
  table: string,
  select: string,
  poList: string[],
  orderBy: string[] = ['id'],
  extra: ((q: any) => any) | undefined,
  client: SupabaseClient // supabaseAdmin
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < poList.length; i += CHUNK) {
    const chunk = poList.slice(i, i + CHUNK);
    const rows = await fetchPaged<T>((from, to) => {
      let q: any = client.from(table).select(select).in('po_number', chunk);
      if (extra) q = extra(q);
      orderBy.forEach(col => { q = q.order(col); });
      return q.range(from, to);
    });
    out.push(...rows);
  }
  return out;
}

export const whOf = (o: { wh_id?: string | null }) => o.wh_id || 'WH01';