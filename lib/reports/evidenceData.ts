/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/reports/evidenceData.ts - SERVER ONLY. DTO report evidence publik.
// Hanya field aman untuk publik: TIDAK ADA nama user/checker, serial number, data fumigasi, catatan internal.
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { STAGE_LABEL, STAGE_ORDER, type Stage } from '@/lib/stage';
import { MIN_EVIDENCE_PHOTOS } from '@/config/reportShare';
import { isSfpWh } from '@/config/sfpWeighing';
import { loadSfpWeighingSummary, type SfpWeighingSummary } from './sfpWeighingReport';
import {
  ORDER_COLUMNS, fetchOrdersOfDispatch, latestIso, loadDispatchSessions, loadShipments, sortPhotos,
  type DispatchInfo, type EvidencePhoto, type OrderRef, type PreloadInfo, type ShipmentRow,
} from './shipmentData';

export interface TimelineItem { key: string; label: string; done: boolean; at: string | null; detail?: string }
export interface Progress { target: number; scanned: number; loaded: number; boxes: number; loadedBoxes: number }

interface ReportBase {
  date: string; eta: string; wh: string; ritLabel: string; vehicle: string; container: string;
  stage: Stage; stageLabel: string; timeline: TimelineItem[]; photos: EvidencePhoto[]; photoCount: number;
  lastUpdated: string | null; eligible: boolean;
}

export interface OrderReport extends ReportBase {
  kind: 'order'; po: string; blend: string; progress: Progress; dispatchId: number | null;
  preload: PreloadInfo | null;
  /** Penimbangan box (hanya order WH SFP; null = bukan SFP). Detail di /r/<token>/timbang */
  weighing: SfpWeighingSummary | null;
}

export interface DispatchReport extends ReportBase {
  kind: 'dispatch'; dispatchId: number; progress: Progress;
  orders: { po: string; blend: string; stage: Stage; stageLabel: string; progress: Progress; photos: EvidencePhoto[]; preload: PreloadInfo | null }[];
}

export type EvidenceReport = OrderReport | DispatchReport;

const progressOf = (rows: ShipmentRow[]): Progress => ({
  target: +rows.reduce((s, r) => s + r.target, 0).toFixed(2),
  scanned: +rows.reduce((s, r) => s + r.scanned, 0).toFixed(2),
  loaded: +rows.reduce((s, r) => s + r.loaded, 0).toFixed(2),
  boxes: rows.reduce((s, r) => s + r.boxes, 0),
  loadedBoxes: rows.reduce((s, r) => s + r.loadedBoxes, 0),
});

const earliest = (v: (string | null)[]) => v.filter(Boolean).sort()[0] || null;
const latest = (v: (string | null)[]) => v.filter(Boolean).sort().reverse()[0] || null;

/** Timeline gabungan untuk 1..n order (+ armada). Untuk >1 order: selesai kalau semua order selesai. */
function buildTimeline(rows: ShipmentRow[], dispatch: DispatchInfo | null): TimelineItem[] {
  const n = rows.length;
  const all = (f: (r: ShipmentRow) => boolean) => rows.every(f);
  const count = (f: (r: ShipmentRow) => boolean) => rows.filter(f).length;
  const multi = (done: number) => (n > 1 ? `${done}/${n} PO` : undefined);
  const p = progressOf(rows);
  const monPhotos = rows.flatMap(r => r.monitoringPhotos);
  const before = dispatch?.photos.filter(x => x.stage === 'TRAP_BEFORE') || [];
  const after = dispatch?.photos.filter(x => x.stage === 'TRAP_AFTER') || [];
  const contBefore = dispatch?.photos.filter(x => x.stage === 'CONTAINER_BEFORE').length || 0;
  const contAfter = dispatch?.photos.filter(x => x.stage === 'CONTAINER_AFTER').length || 0;
  const docs = dispatch?.photos.filter(x => x.stage === 'DOCUMENT') || [];
  const plus = (n: number) => (n > 0 ? ` + ${n} foto container` : '');
  const allLoaded = n > 0 && all(r => r.stage === 'LOADED');
  const preDone = count(r => !!r.preload?.complete);
  const beetle = rows.reduce((s, r) => s + (r.preload?.beetle || 0), 0);
  const preChecked = rows.some(r => r.preload);

  return [
    { key: 'grouping', label: 'Grouping', done: n > 0 && all(r => r.groupingDone), at: latest(rows.map(r => r.groupingAt)), detail: multi(count(r => r.groupingDone)) },
    { key: 'qc', label: 'QC', done: n > 0 && all(r => r.qcDone), at: latest(rows.map(r => r.qcAt)), detail: multi(count(r => r.qcDone)) },
    {
      key: 'scan', label: 'Scan monitoring', done: n > 0 && all(r => r.stage === 'READY' || r.stage === 'LOADED'),
      at: earliest(rows.map(r => r.firstScanAt)), detail: `${p.boxes} boks · ${p.scanned} / ${p.target} CT`,
    },
    { key: 'evidence', label: 'Foto bukti staging', done: monPhotos.length > 0, at: earliest(monPhotos.map(x => x.takenAt)), detail: `${monPhotos.length} foto` },
    {
      key: 'preload', label: 'Monitoring kain mori sebelum muat', done: n > 0 && preDone === n,
      at: latest(rows.map(r => r.preload?.at || null)),
      detail: [n > 1 ? `${preDone}/${n} PO lengkap` : preChecked && !preDone ? 'Sebagian' : undefined,
        preChecked ? `temuan beetle ${beetle}` : 'Belum dicek'].filter(Boolean).join(' · '),
    },
    { key: 'trap_before', label: 'Foto trap armada (sebelum muat)', done: before.length > 0, at: earliest(before.map(x => x.takenAt)), detail: dispatch ? `${before.length}/2 foto${plus(contBefore)}` : 'Armada belum dicatat' },
    { key: 'load_start', label: 'Mulai muat ke truk', done: p.loadedBoxes > 0, at: earliest(rows.map(r => r.firstLoadedAt)), detail: `${p.loadedBoxes} / ${p.boxes} boks` },
    { key: 'load_done', label: 'Selesai muat', done: allLoaded, at: allLoaded ? latest(rows.map(r => r.lastLoadedAt)) : null, detail: `${p.loaded} / ${p.target} CT` },
    { key: 'trap_after', label: 'Foto trap armada (setelah muat)', done: after.length > 0, at: latest(after.map(x => x.takenAt)), detail: dispatch ? `${after.length}/2 foto${plus(contAfter)}` : undefined },
    ...(docs.length > 0 ? [{ key: 'documents', label: 'Surat jalan & bukti lain', done: true, at: latest(docs.map(x => x.takenAt)), detail: `${docs.length} foto` }] : []),
  ];
}

function lastUpdatedOf(rows: ShipmentRow[], dispatch: DispatchInfo | null, photos: EvidencePhoto[]): string | null {
  return latestIso([
    ...rows.flatMap(r => [r.groupingAt, r.qcAt, r.lastScanAt, r.lastLoadedAt, r.statusUpdatedAt, r.preload?.at || null]),
    dispatch?.createdAt, ...photos.map(p => p.takenAt),
  ]);
}

const minStage = (rows: ShipmentRow[]): Stage =>
  rows.length === 0 ? 'OPEN' : rows.reduce<Stage>((m, r) => (STAGE_ORDER.indexOf(r.stage) < STAGE_ORDER.indexOf(m) ? r.stage : m), 'LOADED');

export async function loadOrderReport(po: string, arrivalTime: string): Promise<OrderReport | null> {
  const { data: order, error } = await supabaseAdmin.from('vcp-op-orders').select(ORDER_COLUMNS)
    .eq('po_number', po).eq('arrival_time', arrivalTime).maybeSingle();
  if (error) throw error;
  if (!order) return null;
  const o = order as unknown as OrderRef;

  const [[row], weighing] = await Promise.all([
    loadShipments(supabaseAdmin, [o]),
    isSfpWh(o.wh_id) ? loadSfpWeighingSummary(o.po_number, o.arrival_time) : Promise.resolve(null),
  ]);
  const dispatch = row.dispatchId ? (await loadDispatchSessions(supabaseAdmin, [row.dispatchId])).get(row.dispatchId) || null : null;
  const photos = sortPhotos([...row.monitoringPhotos, ...row.preloadPhotos, ...(dispatch?.photos || [])]);

  return {
    kind: 'order', po: row.po, blend: row.blend, preload: row.preload, weighing, date: row.date, eta: row.arrivalTime, wh: row.wh,
    ritLabel: dispatch?.ritNumber || '', vehicle: dispatch?.vehicle || '', container: dispatch?.container || '', dispatchId: row.dispatchId,
    stage: row.stage, stageLabel: STAGE_LABEL[row.stage], progress: progressOf([row]),
    timeline: buildTimeline([row], dispatch), photos, photoCount: photos.length,
    lastUpdated: lastUpdatedOf([row], dispatch, photos),
    eligible: photos.length >= MIN_EVIDENCE_PHOTOS,
  };
}

export async function loadDispatchReport(dispatchId: number): Promise<DispatchReport | null> {
  const dispatch = (await loadDispatchSessions(supabaseAdmin, [dispatchId])).get(dispatchId);
  if (!dispatch) return null;
  const orders = await fetchOrdersOfDispatch(supabaseAdmin, dispatchId);
  const rows = await loadShipments(supabaseAdmin, orders);
  const photos = sortPhotos([
    ...rows.flatMap(r => [...r.monitoringPhotos, ...r.preloadPhotos].map(p => ({ ...p, po: r.po }))), ...dispatch.photos,
  ]);
  const stage = minStage(rows);

  return {
    kind: 'dispatch', dispatchId,
    date: rows[0]?.date || '', eta: dispatch.etaTime || rows[0]?.arrivalTime || '', wh: rows[0]?.wh || '',
    ritLabel: dispatch.ritNumber, vehicle: dispatch.vehicle, container: dispatch.container,
    stage, stageLabel: STAGE_LABEL[stage], progress: progressOf(rows),
    orders: rows.map(r => ({ po: r.po, blend: r.blend, stage: r.stage, stageLabel: STAGE_LABEL[r.stage], progress: progressOf([r]), photos: sortPhotos([...r.monitoringPhotos, ...r.preloadPhotos]), preload: r.preload })),
    timeline: buildTimeline(rows, dispatch), photos, photoCount: photos.length,
    lastUpdated: lastUpdatedOf(rows, dispatch, photos),
    eligible: photos.length >= MIN_EVIDENCE_PHOTOS,
  };
}

/** Cari armada untuk WH + tanggal + RIT (sama seperti DispatchModal: lewat orders.dispatch_id) */
export async function findDispatchId(wh: string, date: string, arrivalTime: string): Promise<number | null> {
  let q: any = supabaseAdmin.from('vcp-op-orders').select('dispatch_id, wh_id')
    .eq('arrival_date', date).eq('arrival_time', arrivalTime).not('dispatch_id', 'is', null);
  q = wh === 'WH01' ? q.or('wh_id.eq.WH01,wh_id.is.null') : q.eq('wh_id', wh);
  const { data, error } = await q.limit(1);
  if (error) throw error;
  return data?.[0]?.dispatch_id ? Number(data[0].dispatch_id) : null;
}
