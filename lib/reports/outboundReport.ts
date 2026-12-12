/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/reports/outboundReport.ts - SERVER ONLY. Data per box untuk sheet "Outbound Report" + "Validation Order"
// di Export Rekap Pengiriman, mengikuti format report outbound harian HMS.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchByPo, fetchPaged } from '@/lib/db';
import { DEFAULT_STD_NET } from '@/lib/sku';
import { DEFAULT_OUT_LOCATION } from '@/config/reportShare';
import { pairKey, type OrderRef } from './shipmentData';

export type LocationSource = 'Scan' | 'IB aktif' | 'Snapshot IB' | 'Default';

export interface BoxRow {
  date: string; po: string; arrivalTime: string; wh: string; serial: string; lot: string;
  item: string; caseNo: string; pmRun: string; grade: string; gross: string; net: string; moisture: string;
  zoneGroup: string; zoneId: string; location: string; locationSource: LocationSource;
  fumDate: string | null; agingDays: number | null; loaded: boolean; netKg: number;
}

export interface ValidationRow {
  date: string; po: string; arrivalTime: string; wh: string; lot: string; desc: string;
  orderCt: number; scanCt: number; boxes: number; gap: number; status: 'MATCH' | 'NOT MATCH'; maxAging: number | null;
}

const SCAN_BASE = 'id, po_number, arrival_time, serial_number, lot_code, pmi_run_no, case_number, gross_weight_kg, net_weight_kg, moisture, grade_code, is_loaded';
const SCAN_FUM = ', fumigation_date';
const SCAN_LOC = ', location_id, zone_id, zone_group';
const IN_CHUNK = 200;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n: number) => +n.toFixed(2);
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** Selisih hari kalender a - b (YYYY-MM-DD) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
}

/**
 * Urai serial number HMS (31 karakter), sama dengan rumus di report HMS:
 * Item=1-6, PM Run=7-9, Case No=10-14, Gross=15-17, Net=19-21, Moisture=23-26, Grade=5 karakter terakhir.
 * SN tidak standar -> pakai kolom hasil parsing barcode yang tersimpan saat scan.
 */
export function parseSerial(sn: string, s: any) {
  if (sn.length >= 31) {
    return {
      item: sn.slice(0, 6), pmRun: sn.slice(6, 9), caseNo: sn.slice(9, 14), gross: sn.slice(14, 17),
      net: sn.slice(18, 21), moisture: sn.slice(22, 26), grade: sn.slice(-5),
    };
  }
  return {
    item: str(s.lot_code), pmRun: str(s.pmi_run_no), caseNo: str(s.case_number), gross: str(s.gross_weight_kg),
    net: str(s.net_weight_kg), moisture: str(s.moisture), grade: str(s.grade_code),
  };
}

/** Kolom lokasi & fumigasi bisa belum ada (migration belum jalan): coba lengkap dulu, lalu turunkan */
async function fetchScans(db: SupabaseClient, poList: string[]): Promise<any[]> {
  const attempts = [SCAN_BASE + SCAN_FUM + SCAN_LOC, SCAN_BASE + SCAN_FUM, SCAN_BASE];
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await fetchByPo<any>('vcp-op-scan_logs', attempts[i], poList, ['id'], undefined, db);
    } catch (e: any) {
      const msg = String(e?.message || '');
      if (i === attempts.length - 1 || !/location_id|zone_id|zone_group|fumigation_date/.test(msg)) throw e;
    }
  }
  return [];
}

interface IbLoc { location_id: string | null; zone_id: string | null; zone_group: string | null; fum: string | null; source: LocationSource }

/** Lokasi + tanggal fumigasi per SN: IB aktif dulu, lalu snapshot IB terbaru yang masih memuat SN tersebut */
async function ibLookup(db: SupabaseClient, serials: string[]): Promise<Map<string, IbLoc>> {
  const out = new Map<string, IbLoc>();
  if (serials.length === 0) return out;
  const keyOf = (s: string) => s.toUpperCase();
  const valuesOf = (list: string[]) => Array.from(new Set(list.flatMap(s => [s, s.toUpperCase()])));

  for (let i = 0; i < serials.length; i += IN_CHUNK) {
    const chunk = valuesOf(serials.slice(i, i + IN_CHUNK));
    const rows = await fetchPaged<any>((f, t) => db.from('inventory_balance_current')
      .select('id, serial_no, location_id, zone_id, zone_group, fumigation_date_eff').in('serial_no', chunk).order('id').range(f, t));
    rows.forEach(r => {
      const k = keyOf(str(r.serial_no));
      if (!out.has(k)) out.set(k, { location_id: r.location_id || null, zone_id: r.zone_id || null, zone_group: r.zone_group || null, fum: r.fumigation_date_eff || null, source: 'IB aktif' });
    });
  }

  const missing = serials.filter(s => !out.get(keyOf(s))?.location_id);
  for (let i = 0; i < missing.length; i += IN_CHUNK) {
    const chunk = valuesOf(missing.slice(i, i + IN_CHUNK));
    const rows = await fetchPaged<any>((f, t) => db.from('inventory_balance')
      .select('id, snapshot_id, serial_no, location_id, zone_id, zone_group, fumigation_release_date').in('serial_no', chunk)
      .order('snapshot_id', { ascending: false }).order('id').range(f, t));
    rows.forEach(r => {
      const k = keyOf(str(r.serial_no));
      const cur = out.get(k);
      if (!r.location_id || (cur && cur.source === 'Snapshot IB')) return;
      out.set(k, { location_id: r.location_id, zone_id: r.zone_id || null, zone_group: r.zone_group || null, fum: cur?.fum || r.fumigation_release_date || null, source: 'Snapshot IB' });
    });
  }
  return out;
}

async function loadSkuInfo(db: SupabaseClient, lots: string[]) {
  const std = new Map<string, number>();
  const type = new Map<string, string>();
  for (let i = 0; i < lots.length; i += IN_CHUNK) {
    const chunk = lots.slice(i, i + IN_CHUNK);
    let res: any = await db.from('vcp-op-sku_master').select('lot_code, std_net_weight_kg, material_type').in('lot_code', chunk);
    if (res.error && /material_type/.test(res.error.message || '')) res = await db.from('vcp-op-sku_master').select('lot_code, std_net_weight_kg').in('lot_code', chunk);
    if (res.error) throw res.error;
    (res.data || []).forEach((r: any) => {
      const n = Number(r.std_net_weight_kg);
      if (n > 0) std.set(r.lot_code, n);
      if (r.material_type) type.set(r.lot_code, String(r.material_type));
    });
  }
  return { std, type };
}

/** Box + validasi order untuk 1 chunk order (urutan box mengikuti urutan order, lalu urutan scan) */
export async function loadOutboundReport(db: SupabaseClient, orders: OrderRef[]): Promise<{ boxes: BoxRow[]; validation: ValidationRow[] }> {
  if (orders.length === 0) return { boxes: [], validation: [] };
  const poList = Array.from(new Set(orders.map(o => o.po_number)));
  const orderOf = new Map(orders.map(o => [pairKey(o.po_number, o.arrival_time), o]));

  const [items, scansAll] = await Promise.all([
    fetchByPo<any>('vcp-op-order_items', 'po_number, arrival_time, lot_code, qty_usage_ct', poList, ['po_number', 'lot_code'], undefined, db),
    fetchScans(db, poList),
  ]);
  const scans = scansAll.filter(s => orderOf.has(pairKey(s.po_number, s.arrival_time)));

  const needIb = Array.from(new Set(scans.filter(s => !s.location_id || !s.fumigation_date).map(s => str(s.serial_number)).filter(Boolean)));
  const lots = Array.from(new Set([...items, ...scans].map(r => r.lot_code).filter(Boolean)));
  const [ib, sku] = await Promise.all([ibLookup(db, needIb), loadSkuInfo(db, lots)]);
  const stdOf = (lot: string) => sku.std.get(lot) || DEFAULT_STD_NET;

  // ---- Per box ----
  const byPair = new Map<string, any[]>();
  scans.forEach(s => {
    const k = pairKey(s.po_number, s.arrival_time);
    const list = byPair.get(k) || [];
    list.push(s);
    byPair.set(k, list);
  });
  const boxes: BoxRow[] = [];
  for (const o of orders) {
    const date = o.arrival_date;
    for (const s of byPair.get(pairKey(o.po_number, o.arrival_time)) || []) {
      const sn = str(s.serial_number);
      const hit = ib.get(sn.toUpperCase());
      let location = '', zoneId = '', zoneGroup = '', source: LocationSource = 'Default';
      if (s.location_id) {
        location = str(s.location_id); zoneId = str(s.zone_id); zoneGroup = str(s.zone_group); source = 'Scan';
      } else if (hit?.location_id) {
        location = str(hit.location_id); zoneId = str(hit.zone_id); zoneGroup = str(hit.zone_group); source = hit.source;
      } else {
        location = DEFAULT_OUT_LOCATION; zoneId = DEFAULT_OUT_LOCATION;
      }
      // Sama dengan report HMS: Zone Group = 4 karakter awal lokasi (contoh KR04) kalau IB tidak mengisinya
      if (source !== 'Default' && !zoneGroup) zoneGroup = location.slice(0, 4);
      const fumRaw = str(s.fumigation_date) || str(hit?.fum);
      const fumDate = YMD.test(fumRaw.slice(0, 10)) ? fumRaw.slice(0, 10) : null;
      boxes.push({
        date, po: o.po_number, arrivalTime: o.arrival_time, wh: o.wh_id || 'WH01', serial: sn, lot: str(s.lot_code),
        ...parseSerial(sn, s),
        zoneGroup, zoneId, location, locationSource: source,
        fumDate, agingDays: fumDate && YMD.test(date) ? daysBetween(date, fumDate) : null,
        loaded: !!s.is_loaded, netKg: Number(s.net_weight_kg) || 0,
      });
    }
  }

  // ---- Validasi order per PO + RIT + LOT: qty order (CT) vs qty scan (CT) ----
  type Agg = { orderCt: number; scanCt: number; boxes: number; maxAging: number | null };
  const agg = new Map<string, Agg>();
  const keyOf = (po: string, rit: string, lot: string) => `${po}|${rit}|${lot}`;
  const get = (k: string) => {
    let a = agg.get(k);
    if (!a) { a = { orderCt: 0, scanCt: 0, boxes: 0, maxAging: null }; agg.set(k, a); }
    return a;
  };
  items.filter(i => orderOf.has(pairKey(i.po_number, i.arrival_time)))
    .forEach(i => { get(keyOf(i.po_number, i.arrival_time, i.lot_code)).orderCt += Number(i.qty_usage_ct || 0); });
  boxes.forEach(b => {
    const a = get(keyOf(b.po, b.arrivalTime, b.lot));
    a.scanCt += b.netKg / stdOf(b.lot);
    a.boxes += 1;
    if (b.agingDays !== null) a.maxAging = a.maxAging === null ? b.agingDays : Math.max(a.maxAging, b.agingDays);
  });

  const validation: ValidationRow[] = [];
  for (const o of orders) {
    const prefix = `${o.po_number}|${o.arrival_time}|`;
    Array.from(agg.entries()).filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a.localeCompare(b)).forEach(([k, a]) => {
      const lot = k.slice(prefix.length);
      const gap = r2(a.scanCt - a.orderCt);
      validation.push({
        date: o.arrival_date, po: o.po_number, arrivalTime: o.arrival_time, wh: o.wh_id || 'WH01', lot, desc: sku.type.get(lot) || '',
        orderCt: r2(a.orderCt), scanCt: r2(a.scanCt), boxes: a.boxes, gap, status: Math.abs(gap) < 0.01 ? 'MATCH' : 'NOT MATCH', maxAging: a.maxAging,
      });
    });
  }
  return { boxes, validation };
}
