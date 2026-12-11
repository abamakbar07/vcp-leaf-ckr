/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/inboundData.ts - SERVER ONLY. Akses dokumen inbound (header + item) dan scan SN (inbound_scan_logs)
// lewat service role. Nama scanner / receiver WMS selalu dari sesi login.
import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { scanFields } from '@/lib/scannerData';
import { docKey, type AsnItem, type AsnSummary, type DocInput, type DocStatus, type InputSource } from '@/lib/inbound';
import { handleApiError } from '@/lib/apiError';

const T_HEAD = 'inbound_asn';
const T_ITEMS = 'inbound_asn_items';
const T_SCAN = 'inbound_scan_logs';
const V_SUMMARY = 'inbound_asn_summary';
const HEAD_COLS = 'id, container_no, dn_no, trip_no, input_source, notes, created_by, updated_by, updated_at';

export class InboundError extends Error {
  constructor(message: string, public status = 400, public extra?: Record<string, unknown>) { super(message); }
}

const db = () => supabaseAdmin;
const fail = (error: any) => {
  if (!error) return;
  if (/column .* does not exist|function .* does not exist|Could not find the function/i.test(error.message || '')) {
    throw new InboundError('Database belum diperbarui: jalankan migration 20261204_inbound_container_dn.sql.', 500);
  }
  throw error;
};

/** Gabungkan baris view summary dengan kolom header baru */
async function withHeaders(rows: any[]): Promise<AsnSummary[]> {
  if (rows.length === 0) return [];
  const { data, error } = await db().from(T_HEAD).select(HEAD_COLS).in('id', rows.map(r => r.asn_id));
  fail(error);
  const byId = new Map((data || []).map((h: any) => [h.id, h]));
  return rows.map(r => {
    const h: any = byId.get(r.asn_id) || {};
    return {
      ...r,
      expected_qty: Number(r.expected_qty || 0), scanned_ct: Number(r.scanned_ct || 0),
      container_no: h.container_no ?? null, dn_no: h.dn_no ?? null, trip_no: h.trip_no ?? null,
      input_source: h.input_source ?? null, notes: h.notes ?? null,
      created_by: h.created_by ?? null, updated_by: h.updated_by ?? null, updated_at: h.updated_at ?? null,
    } as AsnSummary;
  });
}

/** Karakter aman untuk filter ilike PostgREST */
const safeQ = (q: string) => q.replace(/[^A-Za-z0-9\-/. ]/g, '').trim().slice(0, 40);

export async function listDocs(opts: { q?: string; status?: DocStatus | 'ALL'; limit?: number }): Promise<AsnSummary[]> {
  const limit = Math.min(Math.max(opts.limit || 100, 1), 300);
  let ids: number[] | null = null;
  const q = safeQ(opts.q || '');
  if (q) {
    const compact = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const ors = [`container_no.ilike.*${q}*`, `dn_no.ilike.*${q}*`, `asn_no.ilike.*${q}*`];
    if (compact && compact !== q) ors.push(`asn_no.ilike.*${compact}*`);
    const { data, error } = await db().from(T_HEAD).select('id').or(ors.join(',')).order('id', { ascending: false }).limit(limit);
    fail(error);
    ids = (data || []).map((r: any) => r.id);
    if (ids.length === 0) return [];
  }
  let qb = db().from(V_SUMMARY).select('*');
  if (ids) qb = qb.in('asn_id', ids);
  if (opts.status && opts.status !== 'ALL') qb = qb.eq('status', opts.status);
  const { data, error } = await qb.order('asn_date', { ascending: false }).order('asn_id', { ascending: false }).limit(limit);
  fail(error);
  return withHeaders(data || []);
}

export async function getDoc(id: number): Promise<{ doc: AsnSummary; items: AsnItem[] } | null> {
  const { data, error } = await db().from(V_SUMMARY).select('*').eq('asn_id', id).maybeSingle();
  fail(error);
  if (!data) return null;
  const [doc] = await withHeaders([data]);
  const { data: items, error: e2 } = await db().from(T_ITEMS).select('id, asn_id, line_no, sku, description, expected_qty, uom').eq('asn_id', id).order('line_no');
  fail(e2);
  return { doc, items: (items || []).map((i: any) => ({ ...i, expected_qty: Number(i.expected_qty) })) };
}

/** Dokumen yang sudah ada untuk kunci WH + asn_no (dipakai preview upload & cek duplikat) */
export async function existingByKeys(keys: { wh_id: string; asn_no: string }[]): Promise<Map<string, AsnSummary>> {
  const out = new Map<string, AsnSummary>();
  const asnNos = Array.from(new Set(keys.map(k => k.asn_no)));
  for (let i = 0; i < asnNos.length; i += 200) {
    const { data, error } = await db().from(V_SUMMARY).select('*').in('asn_no', asnNos.slice(i, i + 200));
    fail(error);
    (await withHeaders(data || [])).forEach(d => out.set(`${d.wh_id}|${d.asn_no}`, d));
  }
  return out;
}

const toRpcItems = (items: DocInput['items']) =>
  items.map((it, i) => ({ line_no: i + 1, sku: it.sku, description: it.description, expected_qty: it.expected_qty, uom: it.uom }));

const toRpcHeader = (d: Omit<DocInput, 'items'>) => ({
  wh_id: d.wh_id, asn_no: docKey(d.container_no, d.dn_no), container_no: d.container_no, dn_no: d.dn_no,
  trip_no: d.trip_no, asn_date: d.doc_date, notes: d.notes,
});

/** Simpan banyak dokumen (upsert per WH + Container + DN) dalam satu transaksi */
export async function saveDocs(docs: DocInput[], user: string, source: InputSource, sourceFile?: string): Promise<{ id: number; asn_no: string; created: boolean }[]> {
  const payload = docs.map(d => ({ ...toRpcHeader(d), input_source: source, source_file: sourceFile || '', items: toRpcItems(d.items) }));
  const { data, error } = await db().rpc('inbound_save_docs', { p_docs: payload, p_user: user });
  fail(error);
  return (data || []) as { id: number; asn_no: string; created: boolean }[];
}

/** Ubah satu dokumen: header (opsional), item (opsional), status (opsional) */
export async function updateDoc(id: number, patch: { header?: Omit<DocInput, 'items'>; items?: DocInput['items']; status?: DocStatus }, user: string): Promise<boolean> {
  const p: Record<string, unknown> = {};
  if (patch.header) Object.assign(p, toRpcHeader(patch.header));
  if (patch.items) p.items = toRpcItems(patch.items);
  if (patch.status) p.status = patch.status;
  const { data, error } = await db().rpc('inbound_update_doc', { p_id: id, p_doc: p, p_user: user });
  if ((error as any)?.code === '23505') throw new InboundError('Container + DN ini sudah dipakai dokumen lain.', 409);
  fail(error);
  return data !== null;
}

export async function deleteDoc(id: number): Promise<{ deleted: boolean; scans: number }> {
  const { count, error: eC } = await db().from('inbound_scan_logs').select('id', { count: 'exact', head: true }).eq('asn_id', id);
  fail(eC);
  // Hapus anak dulu (aman walaupun FK sudah ON DELETE CASCADE)
  fail((await db().from('inbound_scan_logs').delete().eq('asn_id', id)).error);
  fail((await db().from(T_ITEMS).delete().eq('asn_id', id)).error);
  const { data, error } = await db().from(T_HEAD).delete().eq('id', id).select('id');
  fail(error);
  return { deleted: (data || []).length > 0, scans: count || 0 };
}

/** Respons error JSON untuk route /api/inbound/* */
export function inboundErrorResponse(e: any, fallback: string) {
  if (e instanceof InboundError) return Response.json({ error: e.message, ...(e.extra || {}) }, { status: e.status });
  return handleApiError(e, fallback); // ApiError (mis. validasi barcode) -> pesannya; lainnya -> 500 generik + log
}

/** Dokumen bertanggal `date` + dokumen 7 hari sebelumnya yang masih OPEN (untuk dashboard) */
export async function listDocsForDate(date: string): Promise<(AsnSummary & { carry_over: boolean })[]> {
  const [y, m, d] = date.split('-').map(Number);
  const since = new Date(Date.UTC(y, m - 1, d - 7)).toISOString().slice(0, 10);
  const { data, error } = await db().from(V_SUMMARY).select('*')
    .or(`asn_date.eq.${date},and(asn_date.gte.${since},asn_date.lt.${date},status.eq.OPEN)`)
    .order('asn_date').order('asn_id').limit(1000);
  fail(error);
  return (await withHeaders(data || [])).map(r => ({ ...r, carry_over: r.asn_date !== date }));
}

// ---------------------------------------------------------------------------------------------
// Scan SN inbound (tab Record + Receive WMS)
// ---------------------------------------------------------------------------------------------
export async function listInboundScans(asnId: number) {
  return fetchPaged<any>((f, t) => db().from(T_SCAN).select('*').eq('asn_id', asnId).order('id').range(f, t));
}

/** Dokumen lain tempat SN ini sudah tercatat (untuk peringatan bypass) */
export async function serialInOtherDoc(sn: string, excludeAsnId: number) {
  const { data, error } = await db().from(T_SCAN)
    .select('asn_id, inbound_asn(asn_no, container_no, dn_no, trip_no)').eq('serial_number', sn).neq('asn_id', excludeAsnId).limit(1);
  fail(error);
  const row: any = data?.[0];
  return row ? { asn_id: row.asn_id, header: row.inbound_asn || null } : null;
}

export async function insertInboundScan(asnId: number, body: any, by: string) {
  const { data: doc, error: dErr } = await db().from(V_SUMMARY).select('status').eq('asn_id', asnId).maybeSingle();
  fail(dErr);
  if (!doc) throw new InboundError('Dokumen tidak ditemukan.', 404);
  if (doc.status === 'CLOSED') throw new InboundError('Dokumen sudah ditutup. Buka lagi untuk scan.', 409);

  const reasons = Array.isArray(body?.reasons)
    ? body.reasons.map((r: unknown) => String(r ?? '').trim().slice(0, 200)).filter(Boolean).slice(0, 10) as string[]
    : [];
  const { data, error } = await db().from(T_SCAN).insert([{
    asn_id: asnId, ...scanFields(body?.scan),
    is_exception: reasons.length > 0, exception_reason: reasons.length ? reasons.join('; ') : null,
    scanned_by: by,
  }]).select().single();
  if (error && (error as any).code === '23505') throw new InboundError('DUPLICATE SN! Sudah tercatat di dokumen ini.', 409);
  fail(error);
  return data;
}

export async function setInboundReceived(id: number, on: boolean, by: string) {
  const patch = on ? { wms_received_at: new Date().toISOString(), wms_received_by: by } : { wms_received_at: null, wms_received_by: null };
  const { data, error } = await db().from(T_SCAN).update(patch).eq('id', id).select('id, wms_received_at, wms_received_by').maybeSingle();
  fail(error);
  if (!data) throw new InboundError('Scan tidak ditemukan.', 404);
  return data;
}

export async function deleteInboundScan(id: number) {
  const { data, error } = await db().from(T_SCAN).delete().eq('id', id).select('id, asn_id, serial_number, lot_code, wms_received_at').maybeSingle();
  fail(error);
  if (!data) throw new InboundError('Scan tidak ditemukan.', 404);
  return data;
}
