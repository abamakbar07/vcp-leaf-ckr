/* eslint-disable @typescript-eslint/no-explicit-any */
// GET /api/admin/trace?mode=serial|sku&q=... - tracing material (Admin / Administrator).
// Menggabungkan hasil scan inbound (ASN/dokumen), picking, scan order (PO/RIT) + status muat,
// dan Inventory Balance terbaru (lokasi WH + tanggal fumigasi). Hanya membaca data.
import { NextResponse } from 'next/server';
import { wibDate } from '@/config/dockTimeslot';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { docLabel } from '@/lib/inbound';
import { DEFAULT_FUM_LIMIT } from '@/lib/inventory';
import { serverError } from '@/lib/apiError';
import { sfpBoxKey, sfpWeightsFor, type SfpWeight } from '@/lib/sfpWeighingData';
import {
  TRACE_MAX_SERIALS, TRACE_MAX_SKUS, TRACE_ROW_CAP, fumOf, parseTraceQuery, stageOf, daysBetweenIso,
  type TraceIb, type TraceInbound, type TraceItem, type TraceManual, type TraceMode, type TraceOutbound,
  type TracePicking, type TraceResult, type TraceSkuSummary,
} from '@/lib/materialTrace';

const PAGE = 1000;
const CHUNK = 100;

/** Ambil baris dengan filter .in(col, values), di-chunk & di-page, berhenti di `cap` baris */
async function fetchIn(table: string, select: string, col: string, values: string[], cap: number, orderBy: string[] = ['id']): Promise<{ rows: any[]; truncated: boolean }> {
  const rows: any[] = [];
  for (let i = 0; i < values.length; i += CHUNK) {
    const chunk = values.slice(i, i + CHUNK);
    for (let from = 0; ; from += PAGE) {
      let q: any = supabaseAdmin.from(table).select(select).in(col, chunk);
      orderBy.forEach(c => { q = q.order(c); });
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw new Error(`${table}: ${error.message}`);
      rows.push(...(data || []));
      if (rows.length >= cap) return { rows: rows.slice(0, cap), truncated: true };
      if (!data || data.length < PAGE) break;
    }
  }
  return { rows, truncated: false };
}

const n = (v: any): number => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const nn = (v: any): number | null => (v === null || v === undefined || v === '' ? null : n(v));
const s = (v: any): string | null => (v === null || v === undefined || v === '' ? null : String(v));

async function fumLimit(): Promise<number> {
  const { data } = await supabaseAdmin.from('app_settings').select('value').eq('key', 'fumigation_max_age_days').maybeSingle();
  const x = parseInt(data?.value ?? '', 10);
  return x > 0 ? x : DEFAULT_FUM_LIMIT;
}

async function snapshotMeta(): Promise<{ asOf: string | null; sourceFile: string | null }> {
  const { data } = await supabaseAdmin.from('inventory_snapshots').select('as_of_date, source_file').eq('is_current', true).maybeSingle();
  return { asOf: data?.as_of_date ?? null, sourceFile: data?.source_file ?? null };
}

export async function GET(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const url = new URL(request.url);
  const mode: TraceMode = url.searchParams.get('mode') === 'sku' ? 'sku' : 'serial';
  const query = parseTraceQuery(url.searchParams.get('q') || '');
  if (query.length === 0) return NextResponse.json({ error: 'Isi serial number atau SKU yang ingin ditrace.' }, { status: 400 });
  const max = mode === 'sku' ? TRACE_MAX_SKUS : TRACE_MAX_SERIALS;
  if (query.length > max) return NextResponse.json({ error: `Maksimal ${max} ${mode === 'sku' ? 'SKU' : 'serial number'} per pencarian.` }, { status: 400 });

  try {
    const today = wibDate();
    const [limit, ib] = await Promise.all([fumLimit(), snapshotMeta()]);
    const cap = mode === 'sku' ? TRACE_ROW_CAP : TRACE_MAX_SERIALS * 20;
    const logCol = mode === 'sku' ? 'lot_code' : 'serial_number';
    // .in() peka huruf besar/kecil: kirim juga versi uppercase (SKU & SN di scan umumnya uppercase)
    const values = Array.from(new Set([...query, ...query.map(q => q.toUpperCase())]));

    const [scan, pick, inb, ibRows, manual] = await Promise.all([
      fetchIn('vcp-op-scan_logs', '*', logCol, values, cap),
      fetchIn('vcp-op-picking_logs', '*', logCol, values, cap),
      fetchIn('inbound_scan_logs', '*, inbound_asn(asn_no, container_no, dn_no, trip_no, wh_id, asn_date, status)', logCol, values, cap),
      fetchIn('inventory_balance_current', '*', mode === 'sku' ? 'sku' : 'serial_no', values, cap),
      mode === 'sku' ? fetchIn('vcp-op-picking_manual', '*', 'lot_code', values, cap, ['wh_id', 'order_date', 'lot_code']) : Promise.resolve({ rows: [] as any[], truncated: false }),
    ]);

    // Tanggal kirim & WH dari master order (PO + RIT)
    const poList = Array.from(new Set(scan.rows.map(r => String(r.po_number))));
    const orders = poList.length > 0
      ? (await fetchIn('vcp-op-orders', 'po_number, arrival_time, arrival_date, wh_id', 'po_number', poList, 20000, ['po_number', 'arrival_time'])).rows
      : [];
    const orderOf = new Map(orders.map(o => [`${o.po_number}|${o.arrival_time}`, o] as const));

    const items = new Map<string, TraceItem>();
    const get = (serial: string, sku: any, kg: any): TraceItem => {
      let it = items.get(serial);
      if (!it) {
        it = { serial, sku: s(sku), netKg: nn(kg), stage: 'IB_ONLY', fum: { status: 'NOT_IN_IB', date: null, ageDays: null }, inbound: [], picking: [], outbound: [], ib: [] };
        items.set(serial, it);
      }
      if (!it.sku && sku) it.sku = String(sku);
      if (it.netKg === null && kg !== null && kg !== undefined) it.netKg = nn(kg);
      return it;
    };

    inb.rows.forEach(r => {
      const h = r.inbound_asn;
      const row: TraceInbound = {
        asnId: n(r.asn_id), doc: h ? docLabel(h) : `ASN #${r.asn_id}`, wh: s(h?.wh_id), docDate: s(h?.asn_date), status: s(h?.status),
        scannedAt: s(r.scanned_at), scannedBy: s(r.scanned_by), exception: r.is_exception ? (s(r.exception_reason) || 'Exception') : null,
        receivedAt: s(r.wms_received_at),
      };
      get(String(r.serial_number), r.lot_code, r.net_weight_kg).inbound.push(row);
    });

    pick.rows.forEach(r => {
      const row: TracePicking = {
        wh: s(r.wh_id), orderDate: s(r.order_date), scannedAt: s(r.scanned_at), scannedBy: s(r.scanned_by),
        fumStatus: s(r.fum_status), fumDate: s(r.fumigation_date), agingDays: nn(r.aging_days),
      };
      get(String(r.serial_number), r.lot_code, r.net_weight_kg).picking.push(row);
    });

    // Hasil timbang box WH SFP (berat aktual) per PO + RIT + SN
    const weights = scan.rows.length ? await sfpWeightsFor(scan.rows) : new Map<string, SfpWeight>();
    scan.rows.forEach(r => {
      const o = orderOf.get(`${r.po_number}|${r.arrival_time}`);
      const w = weights.get(sfpBoxKey(r.po_number, r.arrival_time, r.serial_number));
      const row: TraceOutbound = {
        po: String(r.po_number), rit: s(r.arrival_time), arrivalDate: s(o?.arrival_date), wh: o ? (o.wh_id || 'WH01') : null,
        scannedAt: s(r.scanned_at), scannedBy: s(r.scanned_by), bypassed: !!r.is_bypassed,
        loaded: !!r.is_loaded, loadedAt: s(r.loaded_at),
        fumStatus: s(r.fum_status), fumDate: s(r.fumigation_date), agingDays: nn(r.aging_days),
        actualKg: w ? w.actualKg : null, actualNetKg: w ? w.actualNetKg : null, weighStatus: w ? w.status : null,
      };
      get(String(r.serial_number), r.lot_code, r.net_weight_kg).outbound.push(row);
    });

    ibRows.rows.forEach(r => {
      const row: TraceIb = {
        warehouse: s(r.warehouse_id), customer: s(r.customer_id), location: s(r.location_id), zone: s(r.zone_id), zoneGroup: s(r.zone_group),
        fumDate: s(r.fumigation_date_eff), fromRegistry: !!r.fum_from_registry, qtyFm: n(r.qty_fm), qtyAvailed: n(r.qty_availed),
        inventoryType: s(r.inventory_type), quality: s(r.quality_status),
      };
      if (r.serial_no) get(String(r.serial_no), r.sku, null).ib.push(row);
    });

    // Status fumigasi per hari ini dari IB (baris dengan tanggal fumigasi diutamakan, sama dengan IbCache.better)
    const list = Array.from(items.values());
    list.forEach(it => {
      const best = [...it.ib].sort((a, b) => ((b.fumDate ? 2 : 0) + (b.qtyFm > 0 ? 1 : 0)) - ((a.fumDate ? 2 : 0) + (a.qtyFm > 0 ? 1 : 0)))[0];
      it.fum = fumOf(best?.fumDate, !!best, today, limit);
      it.stage = stageOf(it);
      const byTime = (a: { scannedAt: string | null }, b: { scannedAt: string | null }) => String(a.scannedAt).localeCompare(String(b.scannedAt));
      it.inbound.sort(byTime); it.picking.sort(byTime); it.outbound.sort(byTime);
    });
    const STAGE_ORDER = ['LOADED', 'OUTBOUND', 'PICKING', 'INBOUND', 'IB_ONLY'];
    list.sort((a, b) => String(a.sku).localeCompare(String(b.sku)) || STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || a.serial.localeCompare(b.serial));

    const manualRows: TraceManual[] = manual.rows
      .filter(r => n(r.qty_ct) > 0)
      .map(r => ({
        wh: s(r.wh_id), orderDate: s(r.order_date), sku: String(r.lot_code), qtyCt: n(r.qty_ct),
        fumFlag: s(r.fum_flag), eligibleCt: nn(r.eligible_ct), updatedBy: s(r.updated_by ?? r.scanned_by ?? r.created_by),
      }))
      .sort((a, b) => String(b.orderDate).localeCompare(String(a.orderDate)));

    // Ringkasan per SKU (mode SKU)
    const skus: TraceSkuSummary[] = mode !== 'sku' ? [] : query.map(sku => {
      const key = sku.toUpperCase();
      const ibOf = ibRows.rows.filter(r => String(r.sku).toUpperCase() === key);
      const sum: TraceSkuSummary = {
        sku, desc: s(ibOf.find(r => r.sku_desc)?.sku_desc), ibRows: ibOf.length, qtyFm: 0, availed: 0, eligible: 0, expired: 0, noDate: 0, locations: [],
        inboundBoxes: inb.rows.filter(r => String(r.lot_code).toUpperCase() === key).length,
        pickingBoxes: pick.rows.filter(r => String(r.lot_code).toUpperCase() === key).length,
        outboundBoxes: scan.rows.filter(r => String(r.lot_code).toUpperCase() === key).length,
        loadedBoxes: scan.rows.filter(r => String(r.lot_code).toUpperCase() === key && r.is_loaded).length,
        manualCt: manualRows.filter(m => m.sku.toUpperCase() === key).reduce((t, m) => t + m.qtyCt, 0),
      };
      const locs = new Set<string>();
      ibOf.forEach(r => {
        const av = n(r.qty_availed);
        sum.qtyFm += n(r.qty_fm); sum.availed += av;
        if (r.location_id) locs.add(String(r.location_id));
        if (av <= 0) return;
        if (!r.fumigation_date_eff) sum.noDate += av;
        else if (daysBetweenIso(String(r.fumigation_date_eff), today) > limit) sum.expired += av;
        else sum.eligible += av;
      });
      sum.locations = Array.from(locs).sort();
      return sum;
    });

    const found = new Set<string>();
    if (mode === 'sku') skus.forEach(k => { if (k.ibRows + k.inboundBoxes + k.pickingBoxes + k.outboundBoxes > 0 || k.manualCt > 0) found.add(k.sku.toUpperCase()); });
    else list.forEach(it => found.add(it.serial.toUpperCase()));
    const notFound = query.filter(q => !found.has(q.toUpperCase()));

    const body: TraceResult = {
      mode, query, today, fumLimit: limit, ib, items: list, manual: manualRows, skus, notFound,
      truncated: scan.truncated || pick.truncated || inb.truncated || ibRows.truncated || manual.truncated,
    };
    return NextResponse.json(body);
  } catch (e) {
    return serverError(e, 'Gagal melakukan tracing.');
  }
}
