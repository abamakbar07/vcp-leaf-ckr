/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/outboundData.ts - SERVER ONLY. Data mentah outbound untuk Dashboard (+ export Excel) dan Surat Jalan,
// lewat service role. Perhitungan (progress PO / RIT / LOT) tetap di lib/dashboardData.ts (browser).
import 'server-only';
import { ApiError, logServerError } from '@/lib/apiError';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { fetchByPo, fetchPaged, whOf } from '@/lib/db';
import { balanceForLots, currentSnapshot, pickedSerialsSinceSnapshot } from '@/lib/inventoryData';
import type { IbRow, SnapshotMeta } from '@/lib/inventory';

export class OutboundError extends ApiError {}

const T_ORD = 'vcp-op-orders';
const T_ITEMS = 'vcp-op-order_items';
const T_SCAN = 'vcp-op-scan_logs';
const T_STATUS = 'vcp-op-po_status';
const T_DISPATCH = 'vcp-op-outbound_dispatch_sessions';
const T_MON = 'vcp-op-staging_monitoring_logs';
const T_PICK = 'vcp-op-picking_logs';
const T_MANUAL = 'vcp-op-picking_manual';

const FUM_COLS_RE = /fum_status|fumigation_date|aging_days/;

export const reqDate = (v: unknown, label = 'Tanggal'): string => {
  const s = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new OutboundError(`${label} harus format YYYY-MM-DD.`);
  return s;
};
export const reqWh = (v: unknown): string => {
  const s = String(v ?? '').trim() || 'ALL';
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(s)) throw new OutboundError('WHID tidak valid.');
  return s;
};

/** Pilihan tanggal + WH di dashboard (order sejak `since`) */
export async function orderDates(since: string) {
  return fetchPaged<any>((f, t) => db.from(T_ORD).select('wh_id, arrival_date').gte('arrival_date', since)
    .order('arrival_date', { ascending: false }).order('po_number').range(f, t));
}

/** Kolom fumigasi baru: kalau SQL belum dijalankan, ambil tanpa kolom itu */
async function withFum<T>(cols: string, extra: string, run: (c: string) => Promise<T[]>): Promise<T[]> {
  try { return await run(`${cols}, ${extra}`); }
  catch (e: any) { if (FUM_COLS_RE.test(e?.message || '')) return run(cols); throw e; }
}

const picksQuery = (cols: string, date: string, wh: string) => fetchPaged<any>((f, t) => {
  let q: any = db.from(T_PICK).select(cols).eq('order_date', date);
  if (wh !== 'ALL') q = q.eq('wh_id', wh);
  return q.order('id').range(f, t);
});
const manualQuery = (cols: string, date: string, wh: string) => fetchPaged<any>((f, t) => {
  let q: any = db.from(T_MANUAL).select(cols).eq('order_date', date).gt('qty_ct', 0);
  if (wh !== 'ALL') q = q.eq('wh_id', wh);
  return q.order('id').range(f, t);
});
async function sessionsByIds(ids: number[], cols: string) {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(T_DISPATCH).select(cols).in('id', ids.slice(i, i + 100));
    if (error) throw error;
    out.push(...(data || []));
  }
  return out;
}

/** Semua data mentah dashboard untuk satu tanggal (+ filter WH). Tabel opsional yang gagal -> [] + tableErrors. */
export async function dashboardRaw(date: string, wh: string) {
  const tableErrors: string[] = [];
  const allOrders = await fetchPaged<any>((f, t) => db.from(T_ORD).select('*')
    .eq('arrival_date', date).order('po_number').order('arrival_time').range(f, t));
  const orders = allOrders.filter(o => wh === 'ALL' || whOf(o) === wh);
  const poList = Array.from(new Set(orders.map(o => o.po_number as string)));
  const dispatchIds = Array.from(new Set(orders.map(o => o.dispatch_id).filter(Boolean))) as number[];

  const safe = async <T,>(label: string, fn: () => Promise<T[]>): Promise<T[]> => {
    try { return await fn(); }
    catch (e) { logServerError(`[dashboard] ${label}`, e); tableErrors.push(`${label}: gagal dimuat`); return []; }
  };

  const [items, logs, statuses, monitors, picks, sessions, manualRows] = await Promise.all([
    safe('order_items', () => fetchByPo<any>(T_ITEMS, 'po_number, arrival_time, lot_code, qty_usage_ct', poList, ['po_number', 'lot_code'], undefined, db)),
    safe('scan_logs', () => withFum<any>('po_number, arrival_time, lot_code, net_weight_kg, is_loaded, is_bypassed', 'fum_status, aging_days',
      c => fetchByPo<any>(T_SCAN, c, poList, ['id'], undefined, db))),
    safe('po_status', () => fetchByPo<any>(T_STATUS, '*', poList, ['po_number'], undefined, db)),
    safe('staging_monitoring_logs', () => fetchByPo<any>(T_MON, '*', poList, ['po_number', 'arrival_time'], undefined, db)),
    safe('picking_logs', () => withFum<any>('wh_id, lot_code, net_weight_kg', 'fum_status, aging_days', c => picksQuery(c, date, wh))),
    safe('dispatch_sessions', () => sessionsByIds(dispatchIds, '*')),
    safe('picking_manual', () => manualQuery('wh_id, lot_code, qty_ct, fum_flag, eligible_ct', date, wh)),
  ]);
  return { orders, items, logs, statuses, monitors, picks, sessions, manualRows, tableErrors };
}

const EXPORT_SCAN_COLS = 'po_number, arrival_time, serial_number, lot_code, pmi_run_no, case_number, net_weight_kg, is_bypassed, scanned_at, scanned_by, is_loaded, loaded_at, loaded_by';
const EXPORT_PICK_COLS = 'wh_id, order_date, lot_code, pmi_run_no, case_number, serial_number, net_weight_kg, scanned_at, scanned_by';
const EXPORT_MANUAL_COLS = 'wh_id, order_date, lot_code, qty_ct, eligible_ct, fum_flag, updated_by, updated_at';
const EXPORT_DISPATCH_COLS = 'id, dispatch_code, dispatch_date, rit_number, vehicle_number, created_by, photo_trap_out_before_url, photo_trap_in_before_url, photo_trap_out_after_url, photo_trap_in_after_url';
export const EXPORT_MAX_PO = 2000;

/** Data detail untuk export Excel dashboard (log box, evidence, picking, armada) */
export async function dashboardExportRaw(date: string, wh: string, poList: string[], dispatchIds: number[], lots: string[] = []) {
  // Kolom FFFO (migration 20261209_picking_fffo.sql) opsional: kalau belum ada, ambil tanpa kolom itu
  const picksWithFffo = (c: string) => picksQuery(`${c}, fffo_status, fffo_ref_date, fffo_gap_days`, date, wh)
    .catch((e: any) => { if (/fffo_/.test(e?.message || '')) return picksQuery(c, date, wh); throw e; });
  const [logs, staging, picks, manualRows, dispatches] = await Promise.all([
    withFum<any>(EXPORT_SCAN_COLS, 'fumigation_date, aging_days, fum_status', c => fetchByPo<any>(T_SCAN, c, poList, ['id'], undefined, db)),
    fetchByPo<any>(T_MON, '*', poList, ['po_number', 'arrival_time'], undefined, db),
    withFum<any>(EXPORT_PICK_COLS, 'fumigation_date, aging_days, fum_status', picksWithFffo).catch(e => { logServerError('[export] picking', e); return [] as any[]; }),
    manualQuery(EXPORT_MANUAL_COLS, date, wh).catch(e => { logServerError('[export] picking_manual', e); return [] as any[]; }),
    sessionsByIds(dispatchIds, EXPORT_DISPATCH_COLS),
  ]);

  // FFFO: baris IB aktif + SN yang sudah di-picking setelah IB di-upload, untuk LOT di export ini
  let ib: { snapshot: SnapshotMeta | null; rows: IbRow[]; picked: string[] } = { snapshot: null, rows: [], picked: [] };
  try {
    const allLots = Array.from(new Set([...lots, ...picks.map((p: any) => p.lot_code), ...manualRows.map((m: any) => m.lot_code)].filter(Boolean))) as string[];
    const snapshot = await currentSnapshot();
    if (snapshot && allLots.length > 0) {
      const [rows, picked] = await Promise.all([balanceForLots(allLots), pickedSerialsSinceSnapshot(allLots, snapshot)]);
      ib = { snapshot, rows, picked };
    } else ib.snapshot = snapshot;
  } catch (e) { logServerError('[export] ib fffo', e); }
  return { logs, staging, picks, manualRows, dispatches, ib };
}

// ---------------------------------------------------------------------------------------------
// Surat Jalan
// ---------------------------------------------------------------------------------------------
export async function sjOrders(date: string) {
  return fetchPaged<any>((f, t) => db.from(T_ORD).select('po_number, arrival_time, arrival_date, wh_id, blend_code, dispatch_id')
    .eq('arrival_date', date).order('arrival_time').order('po_number').range(f, t));
}

export async function sjLines(po: string, rit: string) {
  return fetchPaged<any>((f, t) => db.from(T_SCAN)
    .select('id, serial_number, lot_code, pmi_run_no, case_number, net_weight_kg, is_loaded')
    .eq('po_number', po).eq('arrival_time', rit).order('id').range(f, t));
}

export async function sjDispatch(id: number) {
  const { data, error } = await db.from(T_DISPATCH).select('vehicle_number, rit_number').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}
