/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/reports/monitoringReport.ts - SERVER ONLY. Data Report Monitoring Terpadu (template "EVIDENCE MONITORING MATERIAL"):
// 1 baris per PO + RIT untuk satu tanggal order (dashboard) atau rentang s.d. 31 hari (bulanan, menu Admin), + filter WH / RIT, lengkap dengan URL foto per kolom.
// Foto TIDAK diunduh di server: browser yang mengambil foto langsung dari Storage (bucket publik) untuk Excel/ZIP,
// jadi function serverless tidak kena batas ukuran response / timeout walau fotonya ratusan.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { fetchByPo, fetchPaged, whOf } from '@/lib/db';
import { STAGE_LABEL } from '@/lib/stage';
import {
  ORDER_COLUMNS, TRAP_PHOTO_COLS, fetchPreloads, loadDispatchSessions, loadShipments, photoTimeFromUrl,
  type DispatchInfo, type EvidencePhoto, type OrderRef,
} from './shipmentData';
import {
  type MonitoringPhoto, type MonitoringPhotoSlot, type MonitoringReport, type MonitoringReportRow,
} from './monitoringReportTypes';

export const MONITORING_REPORT_MAX_ORDERS = 5000;
export const MONITORING_REPORT_MAX_DAYS = 31;

const isoOrNull = (v: any) => (v ? new Date(v).toISOString() : null);

/** Gabungkan beberapa baris monitoring untuk PO+RIT yang sama: nilai terisi terakhir yang dipakai */
function mergeRows(rows: any[]): Map<string, any> {
  const out = new Map<string, any>();
  [...rows].sort((a, b) => Number(a.id || 0) - Number(b.id || 0)).forEach(r => {
    const k = `${r.po_number}|${r.arrival_time}`;
    const cur = out.get(k) || {};
    Object.entries(r).forEach(([col, v]) => { if (v !== null && v !== undefined && v !== '') cur[col] = v; });
    out.set(k, cur);
  });
  return out;
}

const photoOf = (row: any, col: string, label: string): MonitoringPhoto[] => {
  const url = row?.[col];
  if (!url) return [];
  return [{ url, label, takenAt: photoTimeFromUrl(url) || isoOrNull(row.updated_at) || isoOrNull(row.created_at) }];
};

const fromEvidence = (list: EvidencePhoto[]): MonitoringPhoto[] => list.map(p => ({ url: p.url, label: p.label, takenAt: p.takenAt }));

const [OUT_BEFORE, IN_BEFORE, OUT_AFTER, IN_AFTER] = TRAP_PHOTO_COLS.map(c => c[1]);

function dispatchPhotos(d: DispatchInfo | null) {
  const ph = d?.photos || [];
  const byLabel = (label: string) => fromEvidence(ph.filter(p => p.label === label));
  return {
    beforeOut: byLabel(OUT_BEFORE),
    beforeIn: byLabel(IN_BEFORE),
    beforeOther: fromEvidence(ph.filter(p => p.stage === 'CONTAINER_BEFORE')),
    afterOut: byLabel(OUT_AFTER),
    afterIn: byLabel(IN_AFTER),
    afterOther: fromEvidence(ph.filter(p => p.stage === 'CONTAINER_AFTER' || p.stage === 'DOCUMENT')),
  };
}

/** Foto wajib yang dicek untuk kolom Catatan (foto lainnya opsional) */
const REQUIRED: { key: MonitoringPhotoSlot; text: string }[] = [
  { key: 'prepMori', text: 'kain mori (preparation)' },
  { key: 'prepOut', text: 'serrico luar (preparation)' },
  { key: 'prepIn', text: 'serrico dalam (preparation)' },
  { key: 'preMori', text: 'kain mori (sebelum loading)' },
  { key: 'preOut', text: 'serrico luar (sebelum loading)' },
  { key: 'preIn', text: 'serrico dalam (sebelum loading)' },
  { key: 'beforeOut', text: 'serrico luar armada (sebelum muat)' },
  { key: 'beforeIn', text: 'serrico dalam armada (sebelum muat)' },
  { key: 'afterOut', text: 'serrico luar armada (setelah muat)' },
  { key: 'afterIn', text: 'serrico dalam armada (setelah muat)' },
];

/** Report untuk rentang tanggal order from..to (harian: from = to; bulanan dari menu Admin). */
export async function loadMonitoringReport(from: string, to: string, wh: string, rit: string): Promise<MonitoringReport> {
  if (from > to) throw new ApiError('Tanggal awal harus sebelum tanggal akhir.');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
  if (days > MONITORING_REPORT_MAX_DAYS) throw new ApiError(`Rentang maksimal ${MONITORING_REPORT_MAX_DAYS} hari.`);
  const all = await fetchPaged<OrderRef>((f, t) => {
    let q: any = db.from('vcp-op-orders').select(ORDER_COLUMNS).gte('arrival_date', from).lte('arrival_date', to);
    // WH01 juga mencakup order lama tanpa wh_id (sama dengan whOf)
    if (wh !== 'ALL') q = wh === 'WH01' ? q.or('wh_id.eq.WH01,wh_id.is.null') : q.eq('wh_id', wh);
    return q.order('arrival_date').order('po_number').order('arrival_time').range(f, t);
  });
  const orders = all
    .filter(o => (wh === 'ALL' || whOf(o) === wh) && (rit === 'ALL' || o.arrival_time === rit))
    .sort((a, b) => String(a.arrival_date).localeCompare(String(b.arrival_date)) || whOf(a).localeCompare(whOf(b))
      || String(a.arrival_time).localeCompare(String(b.arrival_time)) || a.po_number.localeCompare(b.po_number));
  if (orders.length > MONITORING_REPORT_MAX_ORDERS) {
    throw new ApiError(`Terlalu banyak order (${orders.length}). Pilih WH atau rentang lebih pendek.`);
  }
  const base: MonitoringReport = { from, to, wh, rit, generatedAt: new Date().toISOString(), rows: [] };
  if (orders.length === 0) return base;

  const poList = Array.from(new Set(orders.map(o => o.po_number)));
  const dispatchIds = Array.from(new Set(orders.map(o => Number(o.dispatch_id)).filter(n => n > 0)));
  const [shipments, items, staging, preloads, dispatches] = await Promise.all([
    loadShipments(db, orders),
    fetchByPo<any>('vcp-op-order_items', 'po_number, arrival_time, lot_code', poList, ['po_number', 'lot_code'], undefined, db),
    fetchByPo<any>('vcp-op-staging_monitoring_logs', '*', poList, ['po_number', 'arrival_time'], undefined, db),
    fetchPreloads(db, poList),
    loadDispatchSessions(db, dispatchIds),
  ]);

  const skus = new Map<string, Set<string>>();
  items.forEach(i => {
    const k = `${i.po_number}|${i.arrival_time}`;
    if (!i.lot_code) return;
    const s = skus.get(k) || new Set<string>();
    s.add(String(i.lot_code));
    skus.set(k, s);
  });
  const stg = mergeRows(staging);
  const pre = mergeRows(preloads);

  base.rows = shipments.map((s): MonitoringReportRow => {
    const k = `${s.po}|${s.arrivalTime}`;
    const m = stg.get(k);
    const p = pre.get(k);
    const d = s.dispatchId ? dispatches.get(s.dispatchId) || null : null;
    const photos: MonitoringReportRow['photos'] = {
      prepMori: photoOf(m, 'photo_mori_url', 'Preparation - Kain Mori'),
      prepOut: photoOf(m, 'photo_serrico_out_url', 'Preparation - Serrico Luar'),
      prepIn: photoOf(m, 'photo_serrico_in_url', 'Preparation - Serrico Dalam'),
      preMori: photoOf(p, 'photo_mori_url', 'Sebelum Loading - Kain Mori'),
      preOut: photoOf(p, 'photo_serrico_out_url', 'Sebelum Loading - Serrico Luar'),
      preIn: photoOf(p, 'photo_serrico_in_url', 'Sebelum Loading - Serrico Dalam'),
      ...dispatchPhotos(d),
    };
    const beetle = p ? Number(p.beetle_found) || 0 : null;
    const missing = REQUIRED.filter(r => photos[r.key].length === 0).map(r => r.text);
    const notes = [
      beetle && beetle > 0 ? `TEMUAN BEETLE: ${beetle}` : '',
      !d ? 'Data armada belum dicatat' : '',
      missing.length > 0 ? `Foto belum ada: ${missing.join(', ')}` : 'Foto lengkap',
    ].filter(Boolean).join('. ');
    const qtyBox = s.boxes > 0 ? s.boxes : (m?.total_box ?? p?.total_box ?? null);
    return {
      date: s.date, wh: s.wh, po: s.po, eta: s.arrivalTime, blend: s.blend,
      qtyBox: qtyBox === null ? null : Number(qtyBox),
      skus: Array.from(skus.get(k) || []).sort(),
      kainMori: m?.nomor_kain_mori || p?.nomor_kain_mori || '',
      totalKainMori: 1,
      serricoQty: m?.serrico_trap_qty ?? p?.serrico_trap_qty ?? null,
      beetle,
      vehicle: d?.vehicle || '', container: d?.container || '', ritArmada: d?.ritNumber || '',
      status: STAGE_LABEL[s.stage], notes, photos,
    };
  });
  return base;
}

