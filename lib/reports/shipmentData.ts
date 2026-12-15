/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/reports/shipmentData.ts - SERVER ONLY. Agregasi per PO+RIT (order) untuk report publik & export Excel.
// Dipanggil per chunk order supaya memori tetap terbatas untuk data besar.
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchByPo, fetchPaged, whOf } from '@/lib/db';
import { deriveStage, type Stage } from '@/lib/stage';
import { DEFAULT_STD_NET } from '@/lib/sku';
import { PRELOAD_TABLE, monitorProgress } from '@/lib/preloadMonitoring';
import { DISPATCH_PHOTO_TABLE, dispatchPhotoLabel } from '@/lib/dispatchPhotos';

export const ORDER_COLUMNS = 'po_number, arrival_time, arrival_date, wh_id, blend_code, dispatch_id';

export interface OrderRef {
  po_number: string; arrival_time: string; arrival_date: string;
  wh_id: string | null; blend_code: string | null; dispatch_id: number | null;
}

export type PhotoStage = 'MONITORING' | 'PRELOAD' | 'TRAP_BEFORE' | 'CONTAINER_BEFORE' | 'TRAP_AFTER' | 'CONTAINER_AFTER' | 'DOCUMENT';

export interface EvidencePhoto {
  url: string;
  label: string;
  stage: PhotoStage;
  takenAt: string | null; // ISO
  po?: string;            // untuk foto monitoring di report armada
}

export interface DispatchInfo {
  id: number; ritNumber: string; vehicle: string; container: string; etaTime: string | null;
  createdAt: string | null; photos: EvidencePhoto[];
}

export interface ShipmentRow {
  key: string; po: string; arrivalTime: string; date: string; wh: string; blend: string;
  dispatchId: number | null;
  target: number; scanned: number; loaded: number; boxes: number; loadedBoxes: number;
  groupingDone: boolean; groupingAt: string | null; qcDone: boolean; qcAt: string | null;
  firstScanAt: string | null; lastScanAt: string | null;
  firstLoadedAt: string | null; lastLoadedAt: string | null;
  stage: Stage;
  monitoringPhotos: EvidencePhoto[];
  /** Monitoring kain mori sebelum loading (null = belum diisi) */
  preload: PreloadInfo | null;
  preloadPhotos: EvidencePhoto[];
  statusUpdatedAt: string | null;
}

export interface PreloadInfo {
  beetle: number; kainMori: string; serricoQty: number | null;
  serricoDone: boolean; moriDone: boolean; complete: boolean; at: string | null;
}

const r2 = (n: number) => +n.toFixed(2);
export const pairKey = (po: string, rit: string) => `${po}|${rit}`;

const minIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const maxIso = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
export const latestIso = (vals: (string | null | undefined)[]) =>
  vals.reduce<string | null>((m, v) => maxIso(m, v ? new Date(v).toISOString() : null), null);

/** Waktu foto dari nama file upload (`<prefix>_<Date.now()>.jpg`, lib/storage.ts) */
export function photoTimeFromUrl(url: string): string | null {
  const m = /_(\d{13})\.(?:jpe?g|png|webp)(?:\?|$)/i.exec(url);
  return m ? new Date(Number(m[1])).toISOString() : null;
}

function inspectionIso(mon: any): string | null {
  for (const k of ['created_at', 'inspected_at']) if (mon?.[k]) return new Date(mon[k]).toISOString();
  if (mon?.inspection_date) {
    const d = new Date(`${mon.inspection_date}T${mon.inspection_time || '00:00:00'}${/[zZ+]/.test(mon.inspection_time || '') ? '' : '+07:00'}`);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return null;
}

const MONITOR_PHOTO_COLS: [string, string][] = [
  ['photo_mori_url', 'Material + Kain Mori'],
  ['photo_serrico_out_url', 'Serrico (Luar)'],
  ['photo_serrico_in_url', 'Serrico (Dalam)'],
];

export const TRAP_PHOTO_COLS: [string, string, PhotoStage][] = [
  ['photo_trap_out_before_url', 'Trap Luar (Before Loading)', 'TRAP_BEFORE'],
  ['photo_trap_in_before_url', 'Trap Dalam (Before Loading)', 'TRAP_BEFORE'],
  ['photo_trap_out_after_url', 'Trap Luar (After Loading)', 'TRAP_AFTER'],
  ['photo_trap_in_after_url', 'Trap Dalam (After Loading)', 'TRAP_AFTER'],
];

export function dispatchInfoOf(s: any): DispatchInfo {
  const photos: EvidencePhoto[] = TRAP_PHOTO_COLS
    .filter(([col]) => !!s[col])
    .map(([col, label, stage]) => ({ url: s[col], label, stage, takenAt: photoTimeFromUrl(s[col]) }));
  return {
    id: Number(s.id), ritNumber: s.rit_number || '', vehicle: s.vehicle_number || '', container: s.container_number || '', etaTime: s.eta_time || null,
    createdAt: s.created_at ? new Date(s.created_at).toISOString() : null, photos,
  };
}

async function loadStdWeights(db: SupabaseClient, lots: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (let i = 0; i < lots.length; i += 200) {
    const { data, error } = await db.from('vcp-op-sku_master').select('lot_code, std_net_weight_kg').in('lot_code', lots.slice(i, i + 200));
    if (error) throw error;
    (data || []).forEach((r: any) => map.set(r.lot_code, Number(r.std_net_weight_kg) || DEFAULT_STD_NET));
  }
  return map;
}

export async function loadDispatchSessions(db: SupabaseClient, ids: number[]): Promise<Map<number, DispatchInfo>> {
  const out = new Map<number, DispatchInfo>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from('vcp-op-outbound_dispatch_sessions').select('*').in('id', ids.slice(i, i + 200));
    if (error) throw error;
    (data || []).forEach((s: any) => out.set(Number(s.id), dispatchInfoOf(s)));
  }
  for (const p of await fetchDispatchExtras(db, Array.from(out.keys()))) {
    const d = out.get(Number(p.dispatch_id));
    if (!d) continue;
    const stage: PhotoStage = p.category === 'CONTAINER_BEFORE' ? 'CONTAINER_BEFORE' : p.category === 'CONTAINER_AFTER' ? 'CONTAINER_AFTER' : 'DOCUMENT';
    d.photos.push({
      url: p.url, stage,
      label: p.note ? `${dispatchPhotoLabel(p.category)} · ${p.note}` : dispatchPhotoLabel(p.category),
      takenAt: photoTimeFromUrl(p.url) || (p.created_at ? new Date(p.created_at).toISOString() : null),
    });
  }
  out.forEach(d => { d.photos = sortPhotos(d.photos); });
  return out;
}

/** Foto tambahan armada. Tabel belum ada (migration 20261208_dispatch_photos_container belum jalan) -> kosong. */
async function fetchDispatchExtras(db: SupabaseClient, ids: number[]): Promise<any[]> {
  const rows: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from(DISPATCH_PHOTO_TABLE).select('dispatch_id, category, note, url, created_at')
      .in('dispatch_id', ids.slice(i, i + 200)).order('created_at');
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') return [];
      throw error;
    }
    rows.push(...(data || []));
  }
  return rows;
}

/** Hitung ringkasan semua order yang diberikan (1 baris per PO+RIT, urutan sama dengan input). */
export async function loadShipments(db: SupabaseClient, orders: OrderRef[]): Promise<ShipmentRow[]> {
  if (orders.length === 0) return [];
  const poList = Array.from(new Set(orders.map(o => o.po_number)));
  const pairs = new Set(orders.map(o => pairKey(o.po_number, o.arrival_time)));
  const inPairs = (r: any) => pairs.has(pairKey(r.po_number, r.arrival_time));

  const [items, logs, statuses, monitors, preloads] = await Promise.all([
    fetchByPo<any>('vcp-op-order_items', 'po_number, arrival_time, lot_code, qty_usage_ct', poList, ['po_number', 'lot_code'], undefined, db),
    fetchByPo<any>('vcp-op-scan_logs', 'po_number, arrival_time, lot_code, net_weight_kg, is_loaded, scanned_at, loaded_at', poList, ['id'], undefined, db),
    fetchByPo<any>('vcp-op-po_status', '*', poList, ['po_number'], undefined, db),
    fetchByPo<any>('vcp-op-staging_monitoring_logs', '*', poList, ['po_number', 'arrival_time'], undefined, db),
    fetchPreloads(db, poList),
  ]);

  const lots = Array.from(new Set([...items, ...logs].filter(inPairs).map(r => r.lot_code).filter(Boolean)));
  const std = await loadStdWeights(db, lots);
  const stdOf = (lot: string) => std.get(lot) || DEFAULT_STD_NET;

  const target = new Map<string, number>();
  items.filter(inPairs).forEach(i => {
    const k = pairKey(i.po_number, i.arrival_time);
    target.set(k, (target.get(k) || 0) + Number(i.qty_usage_ct || 0));
  });

  type Agg = { scanned: number; loaded: number; boxes: number; loadedBoxes: number; firstScan: string | null; lastScan: string | null; firstLoad: string | null; lastLoad: string | null };
  const agg = new Map<string, Agg>();
  logs.filter(inPairs).forEach(l => {
    const k = pairKey(l.po_number, l.arrival_time);
    const a = agg.get(k) || { scanned: 0, loaded: 0, boxes: 0, loadedBoxes: 0, firstScan: null, lastScan: null, firstLoad: null, lastLoad: null };
    const ct = Number(l.net_weight_kg || 0) / stdOf(l.lot_code);
    a.scanned += ct; a.boxes += 1;
    const sAt = l.scanned_at ? new Date(l.scanned_at).toISOString() : null;
    a.firstScan = minIso(a.firstScan, sAt); a.lastScan = maxIso(a.lastScan, sAt);
    if (l.is_loaded) {
      a.loaded += ct; a.loadedBoxes += 1;
      const lAt = l.loaded_at ? new Date(l.loaded_at).toISOString() : null;
      a.firstLoad = minIso(a.firstLoad, lAt); a.lastLoad = maxIso(a.lastLoad, lAt);
    }
    agg.set(k, a);
  });

  const status = new Map<string, any>();
  statuses.filter(inPairs).forEach(s => status.set(pairKey(s.po_number, s.arrival_time), s));

  const photos = new Map<string, EvidencePhoto[]>();
  monitors.filter(inPairs).forEach(m => {
    const k = pairKey(m.po_number, m.arrival_time);
    const fallback = inspectionIso(m);
    const list = photos.get(k) || [];
    MONITOR_PHOTO_COLS.forEach(([col, label]) => {
      const url = m[col];
      if (url && !list.some(p => p.url === url)) list.push({ url, label, stage: 'MONITORING', takenAt: photoTimeFromUrl(url) || fallback });
    });
    photos.set(k, list);
  });

  const preloadOf = new Map<string, any>();
  preloads.filter(inPairs).forEach(m => preloadOf.set(pairKey(m.po_number, m.arrival_time), m));

  return orders.map(o => {
    const k = pairKey(o.po_number, o.arrival_time);
    const a = agg.get(k);
    const s = status.get(k);
    const t = r2(target.get(k) || 0);
    const scanned = r2(a?.scanned || 0);
    const loaded = r2(a?.loaded || 0);
    const groupingDone = !!s?.grouping_done;
    const qcDone = !!s?.qc_done;
    const pl = preloadOf.get(k);
    return {
      key: k, po: o.po_number, arrivalTime: o.arrival_time, date: o.arrival_date, wh: whOf(o), blend: o.blend_code || '',
      dispatchId: o.dispatch_id ? Number(o.dispatch_id) : null,
      target: t, scanned, loaded, boxes: a?.boxes || 0, loadedBoxes: a?.loadedBoxes || 0,
      groupingDone, groupingAt: groupingDone ? s?.grouping_at || null : null,
      qcDone, qcAt: qcDone ? s?.qc_at || null : null,
      firstScanAt: a?.firstScan || null, lastScanAt: a?.lastScan || null,
      firstLoadedAt: a?.firstLoad || null, lastLoadedAt: a?.lastLoad || null,
      stage: deriveStage({ target: t, scanned, loaded, qcDone, groupingDone }),
      monitoringPhotos: sortPhotos(photos.get(k) || []),
      preload: pl ? preloadInfoOf(pl) : null,
      preloadPhotos: pl ? preloadPhotosOf(pl) : [],
      statusUpdatedAt: s?.updated_at || null,
    };
  });
}

const PRELOAD_PHOTO_COLS: [string, string][] = [
  ['photo_serrico_out_url', 'Pre-Loading Serrico (Luar)'],
  ['photo_serrico_in_url', 'Pre-Loading Serrico (Dalam)'],
  ['photo_mori_url', 'Pre-Loading Kain Mori'],
];

const isoOrNull = (v: any) => (v ? new Date(v).toISOString() : null);

function preloadInfoOf(m: any): PreloadInfo {
  const p = monitorProgress(m);
  return {
    beetle: Number(m.beetle_found) || 0, kainMori: m.nomor_kain_mori || '',
    serricoQty: m.serrico_trap_qty ?? null,
    serricoDone: p.serrico, moriDone: p.mori, complete: p.complete,
    at: isoOrNull(m.updated_at) || isoOrNull(m.created_at),
  };
}

function preloadPhotosOf(m: any): EvidencePhoto[] {
  const fallback = isoOrNull(m.updated_at) || isoOrNull(m.created_at);
  return sortPhotos(PRELOAD_PHOTO_COLS.filter(([col]) => !!m[col])
    .map(([col, label]) => ({ url: m[col], label, stage: 'PRELOAD' as const, takenAt: photoTimeFromUrl(m[col]) || fallback })));
}

/** Data monitoring pre-loading. Tabel belum ada (migration 20261208 belum dijalankan) -> anggap kosong supaya report tetap jalan. */
export async function fetchPreloads(db: SupabaseClient, poList: string[]): Promise<any[]> {
  try {
    return await fetchByPo<any>(PRELOAD_TABLE, '*', poList, ['po_number', 'arrival_time'], undefined, db);
  } catch (e: any) {
    if (e?.code === '42P01' || e?.code === 'PGRST205') return [];
    throw e;
  }
}

const STAGE_RANK: Record<PhotoStage, number> = {
  MONITORING: 0, PRELOAD: 1, TRAP_BEFORE: 2, CONTAINER_BEFORE: 3, TRAP_AFTER: 4, CONTAINER_AFTER: 5, DOCUMENT: 6,
};
export const sortPhotos = (list: EvidencePhoto[]) =>
  [...list].sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage] || String(a.takenAt || '').localeCompare(String(b.takenAt || '')));

/** Semua order untuk satu armada (dispatch session) */
export async function fetchOrdersOfDispatch(db: SupabaseClient, dispatchId: number): Promise<OrderRef[]> {
  return fetchPaged<OrderRef>((f, t) => db.from('vcp-op-orders').select(ORDER_COLUMNS).eq('dispatch_id', dispatchId)
    .order('po_number').order('arrival_time').range(f, t) as any);
}
