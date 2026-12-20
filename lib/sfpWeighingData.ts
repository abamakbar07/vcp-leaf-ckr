/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/sfpWeighingData.ts - SERVER ONLY. Query record penimbangan box SFP (vcp-op-sfp_weighing_logs) lewat service role.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { fetchByPo } from '@/lib/db';
import { sjDnFor } from '@/lib/tools/orderDnServer';
import { isSfpWh } from '@/config/sfpWeighing';
import { SFP_PHOTOS_TABLE, SFP_WEIGHING_TABLE, recordCalc, type SfpPhoto, type SfpRecord } from '@/lib/sfpWeighing';

export const SFP_MAX_ROWS = 5000;
const PAGE = 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface SfpFilter { po: string; rit: string; from: string; to: string; status: string; wh: string }

/** Baca + validasi filter dari query string. po tanpa rit = cari sebagian nomor PO; from/to = tanggal order (arrival_date). */
export function readSfpFilter(sp: URLSearchParams): SfpFilter {
  const f: SfpFilter = {
    po: (sp.get('po') || '').trim(), rit: (sp.get('rit') || '').trim(),
    from: sp.get('from') || '', to: sp.get('to') || '', status: sp.get('status') || '', wh: (sp.get('wh') || '').trim(),
  };
  if (f.po.length > 200 || f.rit.length > 20 || f.wh.length > 40) throw new ApiError('Parameter tidak valid.');
  if ((f.from && !DATE_RE.test(f.from)) || (f.to && !DATE_RE.test(f.to))) throw new ApiError('Format tanggal tidak valid.');
  if (f.from && f.to && f.from > f.to) throw new ApiError('Tanggal "dari" harus sebelum "sampai".');
  if (f.status && f.status !== 'OK' && f.status !== 'NOT OK') throw new ApiError('Status tidak valid.');
  if (!f.po && !f.from && !f.to) throw new ApiError('Isi PO atau tanggal.');
  return f;
}

/** Record terbaru dulu, maksimal SFP_MAX_ROWS (truncated = true kalau terpotong) */
export async function querySfpRecords(f: SfpFilter): Promise<{ rows: SfpRecord[]; truncated: boolean }> {
  const rows: SfpRecord[] = [];
  for (let off = 0; ; off += PAGE) {
    let q: any = db.from(SFP_WEIGHING_TABLE).select('*');
    if (f.po && f.rit) q = q.eq('po_number', f.po).eq('arrival_time', f.rit);
    else if (f.po) q = q.ilike('po_number', `%${f.po.replace(/[%_\\]/g, m => `\\${m}`)}%`);
    // Tanggal = tanggal order (arrival_date), sama dengan report lain (bukan tanggal proses timbang)
    if (f.from) q = q.gte('arrival_date', f.from);
    if (f.to) q = q.lte('arrival_date', f.to);
    if (f.status) q = q.eq('status', f.status);
    if (f.wh) q = q.eq('wh_id', f.wh);
    const { data, error } = await q.order('arrival_date', { ascending: false }).order('weighed_at', { ascending: false }).order('id', { ascending: false }).range(off, off + PAGE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return { rows, truncated: false };
    if (rows.length >= SFP_MAX_ROWS) return { rows, truncated: true };
  }
}

/** Semua record untuk daftar PO (dipakai Export Rekap Pengiriman). Tabel belum dibuat -> [] (export lain tetap jalan). */
export async function sfpRecordsByPo(poList: string[]): Promise<SfpRecord[]> {
  if (poList.length === 0) return [];
  try {
    return await fetchByPo<SfpRecord>(SFP_WEIGHING_TABLE, '*', poList, ['id'], undefined, db);
  } catch (e: any) {
    if (/sfp_weighing_logs/.test(String(e?.message || '')) || e?.code === '42P01' || e?.code === 'PGRST205') return [];
    throw e;
  }
}

/** Hasil timbang 1 box (untuk kolom tambahan di report per box) */
export interface SfpWeight { actualKg: number; actualNetKg: number | null; status: string }

/** Kunci box: PO | RIT | SN (SN uppercase, sama dengan sheet Outbound Report SFP) */
export const sfpBoxKey = (po: unknown, rit: unknown, sn: unknown) =>
  `${String(po ?? '').trim()}|${String(rit ?? '').trim()}|${String(sn ?? '').trim().toUpperCase()}`;

/**
 * Hasil timbang box SFP untuk baris scan (po_number, arrival_time, serial_number).
 * Hanya PO yang ada di baris yang di-query. Tabel belum ada / box tidak ditimbang -> tidak ada di map.
 */
export async function sfpWeightsFor(rows: { po_number?: unknown; arrival_time?: unknown; serial_number?: unknown }[]): Promise<Map<string, SfpWeight>> {
  const out = new Map<string, SfpWeight>();
  const pos = Array.from(new Set(rows.map(r => String(r.po_number ?? '').trim()).filter(Boolean)));
  for (const r of await sfpRecordsByPo(pos)) {
    const c = recordCalc(r);
    out.set(sfpBoxKey(r.po_number, r.arrival_time, r.serial_number), {
      actualKg: Number(r.actual_weight_kg), actualNetKg: c ? c.actualNetWeight : null, status: r.status,
    });
  }
  return out;
}

/** Tambahkan kolom hasil timbang SFP ke baris scan log (sfp_actual_weight_kg, sfp_actual_net_kg, sfp_weigh_status). */
export async function withSfpWeights<T extends { po_number?: unknown; arrival_time?: unknown; serial_number?: unknown }>(rows: T[]) {
  const w = rows.length ? await sfpWeightsFor(rows) : new Map<string, SfpWeight>();
  return rows.map(r => {
    const x = w.get(sfpBoxKey(r.po_number, r.arrival_time, r.serial_number));
    return { ...r, sfp_actual_weight_kg: x ? x.actualKg : null, sfp_actual_net_kg: x ? x.actualNetKg : null, sfp_weigh_status: x ? x.status : null };
  });
}

/** Order PO + RIT, wajib ada dan WH SFP */
export async function sfpOrder(po: string, rit: string): Promise<{ wh_id: string; arrival_date: string | null }> {
  const { data, error } = await db.from('vcp-op-orders').select('wh_id, arrival_date')
    .eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError('PO + RIT tidak ditemukan di master order.', 404);
  if (!isSfpWh(data.wh_id)) throw new ApiError(`Penimbangan box hanya untuk WH SFP (PO ini WH ${data.wh_id || '-'}).`);
  return data as { wh_id: string; arrival_date: string | null };
}

/** Foto evidence untuk pasangan PO + RIT (urutan waktu upload). Tabel belum dibuat -> []. */
export async function sfpPhotosOf(pairs: { po: string; rit: string }[]): Promise<SfpPhoto[]> {
  if (pairs.length === 0) return [];
  const want = new Set(pairs.map(p => `${p.po}|${p.rit}`));
  try {
    const rows = await fetchByPo<SfpPhoto>(SFP_PHOTOS_TABLE, '*', Array.from(new Set(pairs.map(p => p.po))), ['id'], undefined, db);
    return rows.filter(r => want.has(`${r.po_number}|${r.arrival_time}`));
  } catch (e: any) {
    if (/sfp_weighing_photos/.test(String(e?.message || '')) || e?.code === '42P01' || e?.code === 'PGRST205') return [];
    throw e;
  }
}

/** No. DN dari email order (vcp-op-order_dn_links) untuk header report, per PO + RIT. Tidak ketemu -> tidak ada di map. */
export async function sfpDnLookup(pairs: { po: string; rit: string; date: string | null }[], max = 60): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const uniq = Array.from(new Map(pairs.filter(p => p.date).map(p => [`${p.po}|${p.rit}`, p])).values()).slice(0, max);
  await Promise.all(uniq.map(async p => {
    try {
      const dns = await sjDnFor(p.date!, p.po, p.rit);
      const match = dns.filter(d => d.match).map(d => d.dn);
      const list = match.length ? match : dns.length === 1 ? [dns[0].dn] : [];
      if (list.length) out.set(`${p.po}|${p.rit}`, list);
    } catch { /* tabel DN belum ada / gagal: header DN kosong */ }
  }));
  return out;
}
