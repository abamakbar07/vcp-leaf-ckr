/* eslint-disable @typescript-eslint/no-explicit-any */
// Export Excel rekap pengiriman (1 baris per PO + RIT) untuk rentang tanggal.
// Streaming: workbook ditulis per chunk order langsung ke response, jadi memori server tetap kecil untuk data besar.
import { PassThrough, Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { DEFAULT_OUT_LOCATION, EXPORT_MAX_RANGE_DAYS, MIN_EVIDENCE_PHOTOS, OUTBOUND_REPORT_OWNER, REPORT_TIMEZONE, fmtEta } from '@/config/reportShare';
import { STAGE_LABEL, STAGE_ORDER, type Stage } from '@/lib/stage';
import { ORDER_COLUMNS, loadDispatchSessions, loadShipments, type DispatchInfo, type OrderRef } from '@/lib/reports/shipmentData';
import { ensureLinksBulk, reportUrl } from '@/lib/reports/shareLinks';
import { loadOutboundReport, type BoxRow, type ValidationRow } from '@/lib/reports/outboundReport';
import { fetchPaged } from '@/lib/db';
import { serverError } from '@/lib/apiError';
import { isSfpWh } from '@/config/sfpWeighing';
import { sfpBoxKey, sfpDnLookup, sfpRecordsByPo, sfpWeightsFor, type SfpWeight } from '@/lib/sfpWeighingData';
import { SFP_HEADER_ROW, reportDateLabel, sfpRowsFromBoxes, writeSfpOutboundSheet } from '@/lib/reports/sfpOutboundSheet';

const CHUNK = 500;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Jakarta tanpa DST

const COLUMNS: Partial<ExcelJS.Column>[] = [
  { header: 'Tanggal', key: 'date', width: 12, style: { numFmt: 'yyyy-mm-dd' } },
  { header: 'No. PO', key: 'po', width: 16 },
  { header: 'WH', key: 'wh', width: 7 },
  { header: 'Blend / Tujuan', key: 'blend', width: 16 },
  { header: 'ETA / RIT', key: 'eta', width: 9 },
  { header: 'RIT Armada', key: 'ritLabel', width: 12 },
  { header: 'No. Polisi', key: 'vehicle', width: 14 },
  { header: 'No. Kontainer', key: 'container', width: 15 },
  { header: 'Status', key: 'status', width: 15 },
  { header: 'Grouping', key: 'groupingAt', width: 17 },
  { header: 'QC', key: 'qcAt', width: 17 },
  { header: 'Scan Pertama', key: 'firstScanAt', width: 17 },
  { header: 'Scan Terakhir', key: 'lastScanAt', width: 17 },
  { header: 'Muat Pertama', key: 'firstLoadedAt', width: 17 },
  { header: 'Muat Terakhir', key: 'lastLoadedAt', width: 17 },
  { header: 'Data Armada Dibuat', key: 'dispatchAt', width: 17 },
  { header: 'Target (CT)', key: 'target', width: 11 },
  { header: 'Scan (CT)', key: 'scanned', width: 10 },
  { header: 'Muat (CT)', key: 'loaded', width: 10 },
  { header: 'Boks Scan', key: 'boxes', width: 9 },
  { header: 'Boks Muat', key: 'loadedBoxes', width: 9 },
  { header: 'Boks Ditimbang (SFP)', key: 'weighed', width: 11 },
  { header: 'Timbang NOT OK', key: 'weighNotOk', width: 10 },
  { header: 'Total Berat Aktual (Kg)', key: 'actualKg', width: 12, style: { numFmt: '0.00' } },
  { header: 'Foto Monitoring', key: 'monPhotos', width: 10 },
  { header: 'Pre-Loading', key: 'preloadStatus', width: 12 },
  { header: 'Kain Mori Pre-Loading', key: 'preloadMori', width: 14 },
  { header: 'Temuan Beetle', key: 'beetle', width: 9 },
  { header: 'Foto Pre-Loading', key: 'preloadPhotos', width: 10 },
  { header: 'Foto Armada', key: 'trapPhotos', width: 10 },
  { header: 'Total Foto', key: 'totalPhotos', width: 10 },
  { header: 'Link Laporan PO', key: 'linkOrder', width: 18 },
  { header: 'Link Laporan Armada', key: 'linkDispatch', width: 18 },
];
const DATETIME_KEYS = ['groupingAt', 'qcAt', 'firstScanAt', 'lastScanAt', 'firstLoadedAt', 'lastLoadedAt', 'dispatchAt'];
COLUMNS.forEach(c => { if (DATETIME_KEYS.includes(c.key as string)) c.style = { numFmt: 'yyyy-mm-dd hh:mm' }; });

// ---- Sheet "Outbound Report": layout sama dengan report outbound harian HMS (header 4 baris, tabel mulai baris 6) ----
const OB_COLUMNS: Partial<ExcelJS.Column>[] = [
  { key: 'eta', width: 10 }, { key: 'rit', width: 6 }, { key: 'po', width: 14 }, { key: 'serial', width: 36 },
  { key: 'item', width: 9 }, { key: 'caseNo', width: 9 }, { key: 'pmRun', width: 8 }, { key: 'grade', width: 11 },
  { key: 'gross', width: 9 }, { key: 'net', width: 9 }, { key: 'moisture', width: 9 }, { key: 'zoneGroup', width: 10 },
  { key: 'zoneId', width: 13 }, { key: 'location', width: 20 }, { key: 'fumDate', width: 13, style: { numFmt: 'mm/dd/yyyy' } },
  { key: 'aging', width: 10 }, { key: 'qtyOrder', width: 8 }, { key: 'qtyBox', width: 8 },
  // Kolom tambahan (di luar format HMS) supaya export rentang banyak hari tetap bisa dibaca
  { key: 'date', width: 12, style: { numFmt: 'yyyy-mm-dd' } }, { key: 'wh', width: 7 }, { key: 'locSource', width: 13 }, { key: 'loaded', width: 10 },
  { key: 'actual', width: 10, style: { numFmt: '0.00' } }, { key: 'actualNet', width: 10, style: { numFmt: '0.00' } }, { key: 'weighStatus', width: 11 },
];
const OB_HEADERS = ['ETA', 'RIT', 'PO No', 'Serial No', 'Item', 'Case No', 'PM Run', 'Grade Code', 'Gross Weight', 'Net Weight', 'Moisture',
  'Zone Group', 'Zone Id', 'Location', 'Fumigation Date', 'Aging Fumigation', 'Qty\nOrder', 'QTY\nBOX',
  'Tanggal Kirim', 'WH', 'Sumber Lokasi', 'Status Muat', 'Actual Weight', 'Actual Net Weight', 'Status Timbang'];
const OB_HEADER_ROW = 6;

const VO_COLUMNS: Partial<ExcelJS.Column>[] = [
  { header: 'Tanggal', key: 'date', width: 12, style: { numFmt: 'yyyy-mm-dd' } }, { header: 'WH', key: 'wh', width: 7 },
  { header: 'UNIQUE', key: 'unique', width: 18 }, { header: 'PO', key: 'po', width: 14 }, { header: 'LOT/ SKU', key: 'lot', width: 10 },
  { header: 'ETA', key: 'eta', width: 8 }, { header: 'RIT', key: 'rit', width: 6 }, { header: 'DESC', key: 'desc', width: 12 },
  { header: 'QTY ORDER (CT)', key: 'orderCt', width: 12 }, { header: 'QTY SCAN (CT)', key: 'scanCt', width: 12 },
  { header: 'BOX SCAN', key: 'boxes', width: 9 }, { header: 'GAP (CT)', key: 'gap', width: 9 }, { header: 'STATUS', key: 'status', width: 12 },
  { header: 'AGING-FUMIGATION (TERLAMA)', key: 'aging', width: 14 },
];

const DARK_HEADER = (row: ExcelJS.Row) => {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  row.alignment = { vertical: 'middle', wrapText: true };
};

// Excel tidak punya timezone: simpan jam dinding WIB sebagai tanggal Excel
const wibDate = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + WIB_OFFSET_MS) : null);
const ymdDate = (ymd: string) => (YMD.test(ymd) ? new Date(`${ymd}T00:00:00Z`) : ymd);
const link = (url: string | null, empty: string) => (url ? { text: 'Buka laporan', hyperlink: url, tooltip: url } : empty);

export async function GET(request: Request) {
  const auth = await requireApiAuth('dashboard');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(request.url).searchParams;
  const from = sp.get('from') || '';
  const to = sp.get('to') || from;
  const wh = (sp.get('wh') || 'ALL').trim();
  const status = (sp.get('status') || 'ALL').trim();
  if (!YMD.test(from) || !YMD.test(to)) return NextResponse.json({ error: 'Tanggal harus format YYYY-MM-DD.' }, { status: 400 });
  if (from > to) return NextResponse.json({ error: 'Tanggal "dari" harus sebelum atau sama dengan "sampai".' }, { status: 400 });
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (days > EXPORT_MAX_RANGE_DAYS) return NextResponse.json({ error: `Rentang maksimal ${EXPORT_MAX_RANGE_DAYS} hari (dipilih ${days} hari).` }, { status: 400 });
  if (status !== 'ALL' && !STAGE_ORDER.includes(status as Stage)) return NextResponse.json({ error: 'Status tidak dikenal.' }, { status: 400 });
  if (!/^[\w-]{1,20}$/.test(wh)) return NextResponse.json({ error: 'WH tidak valid.' }, { status: 400 });

  const ordersQuery = (offset: number) => {
    let q: any = supabaseAdmin.from('vcp-op-orders').select(ORDER_COLUMNS).gte('arrival_date', from).lte('arrival_date', to);
    if (wh !== 'ALL') q = wh === 'WH01' ? q.or('wh_id.eq.WH01,wh_id.is.null') : q.eq('wh_id', wh);
    return q.order('arrival_date').order('arrival_time').order('po_number').range(offset, offset + CHUNK - 1);
  };

  // Cek query pertama sebelum mulai streaming, supaya error DB masih bisa dikembalikan sebagai JSON
  const first = await ordersQuery(0);
  if (first.error) return serverError(first.error, 'Gagal memuat data export.');

  // RIT HMS = urutan ETA dalam 1 hari per WH (06:15 = 1, 07:00 = 2, ...), dihitung dari semua order (tanpa filter status)
  const ritRank = new Map<string, number>();
  try {
    const all = await fetchPaged<any>((f, t) => {
      let q: any = supabaseAdmin.from('vcp-op-orders').select('arrival_date, arrival_time, wh_id').gte('arrival_date', from).lte('arrival_date', to);
      if (wh !== 'ALL') q = wh === 'WH01' ? q.or('wh_id.eq.WH01,wh_id.is.null') : q.eq('wh_id', wh);
      return q.order('arrival_date').order('arrival_time').order('po_number').range(f, t);
    });
    const times = new Map<string, Set<string>>();
    all.forEach(o => {
      const k = `${o.arrival_date}|${o.wh_id || 'WH01'}`;
      if (!times.has(k)) times.set(k, new Set());
      times.get(k)!.add(String(o.arrival_time || ''));
    });
    times.forEach((set, k) => Array.from(set).sort().forEach((t, i) => ritRank.set(`${k}|${t}`, i + 1)));
  } catch (e) {
    return serverError(e, 'Gagal memuat data export.');
  }
  const ritOf = (date: string, whId: string, time: string) => ritRank.get(`${date}|${whId}|${time}`) ?? '';

  const out = new PassThrough();
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true, useSharedStrings: false });
  wb.creator = 'ASSA VCP';
  wb.created = new Date();

  const produce = async () => {
    // Urutan tab: Outbound Report, Validation Order, Rekap Pengiriman, Filter.
    // Dua sheet pertama baru diisi setelah semua data terkumpul (total box di header harus diketahui lebih dulu).
    const obs = wb.addWorksheet('Outbound Report', { views: [{ state: 'frozen', ySplit: OB_HEADER_ROW }] });
    const vos = wb.addWorksheet('Validation Order', { views: [{ state: 'frozen', ySplit: 1 }] });
    const boxes: BoxRow[] = [];
    const validation: ValidationRow[] = [];
    const weights = new Map<string, SfpWeight>(); // hasil timbang box SFP (PO|RIT|SN)

    const ws = wb.addWorksheet('Rekap Pengiriman', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = COLUMNS;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
    header.commit();

    const dispatchCache = new Map<number, DispatchInfo>();
    let total = 0;
    let page: OrderRef[] = (first.data || []) as OrderRef[];
    for (let offset = 0; page.length > 0; offset += CHUNK) {
      if (request.signal.aborted) throw new Error('Download dibatalkan');

      const rows = await loadShipments(supabaseAdmin, page);
      if (dispatchCache.size > 5000) dispatchCache.clear(); // batas memori; sesi lama di-load ulang kalau perlu
      const needIds = Array.from(new Set(rows.map(r => r.dispatchId).filter((v): v is number => !!v && !dispatchCache.has(v))));
      (await loadDispatchSessions(supabaseAdmin, needIds)).forEach((v, k) => dispatchCache.set(k, v));

      const picked = status === 'ALL' ? rows : rows.filter(r => r.stage === status);
      const pickedKeys = new Set(picked.map(r => `${r.po}|${r.arrivalTime}`));
      const ob = await loadOutboundReport(supabaseAdmin, page.filter(o => pickedKeys.has(`${o.po_number}|${o.arrival_time}`)));
      boxes.push(...ob.boxes);
      validation.push(...ob.validation);
      const sfpBoxes = ob.boxes.filter(b => isSfpWh(b.wh));
      if (sfpBoxes.length > 0) {
        (await sfpWeightsFor(sfpBoxes.map(b => ({ po_number: b.po, arrival_time: b.arrivalTime, serial_number: b.serial }))))
          .forEach((v, k) => weights.set(k, v));
      }
      // Ringkasan timbang per PO + RIT untuk sheet Rekap Pengiriman
      const weighOf = new Map<string, { n: number; notOk: number; kg: number }>();
      ob.boxes.forEach(b => {
        const w = weights.get(sfpBoxKey(b.po, b.arrivalTime, b.serial));
        if (!w) return;
        const k = `${b.po}|${b.arrivalTime}`;
        const a = weighOf.get(k) || { n: 0, notOk: 0, kg: 0 };
        a.n += 1; if (w.status !== 'OK') a.notOk += 1; a.kg += w.actualKg;
        weighOf.set(k, a);
      });
      const dispOf = (r: (typeof rows)[number]) => (r.dispatchId ? dispatchCache.get(r.dispatchId) || null : null);

      // Link hanya untuk baris yang sudah punya evidence (sama dengan syarat tombol Generate Report)
      const eligibleOrders = picked.filter(r => r.monitoringPhotos.length + r.preloadPhotos.length + (dispOf(r)?.photos.length || 0) >= MIN_EVIDENCE_PHOTOS);
      const eligibleDispatch = Array.from(new Set(picked.filter(r => {
        const d = dispOf(r);
        return d && (d.photos.length > 0 || r.monitoringPhotos.length > 0 || r.preloadPhotos.length > 0);
      }).map(r => r.dispatchId as number)));
      const tokens = await ensureLinksBulk(
        eligibleOrders.map(r => ({ po: r.po, arrivalTime: r.arrivalTime })), eligibleDispatch, auth.user.id,
      );

      for (const r of picked) {
        const d = dispOf(r);
        const oTok = tokens.orders.get(`${r.po}|${r.arrivalTime}`);
        const dTok = r.dispatchId ? tokens.dispatches.get(String(r.dispatchId)) : undefined;
        const wg = weighOf.get(`${r.po}|${r.arrivalTime}`);
        const row = ws.addRow({
          date: ymdDate(r.date), po: r.po, wh: r.wh, blend: r.blend, eta: fmtEta(r.arrivalTime),
          ritLabel: d?.ritNumber || '', vehicle: d?.vehicle || '', container: d?.container || '', status: STAGE_LABEL[r.stage],
          groupingAt: wibDate(r.groupingAt), qcAt: wibDate(r.qcAt),
          firstScanAt: wibDate(r.firstScanAt), lastScanAt: wibDate(r.lastScanAt),
          firstLoadedAt: wibDate(r.firstLoadedAt), lastLoadedAt: wibDate(r.lastLoadedAt),
          dispatchAt: wibDate(d?.createdAt || null),
          target: r.target, scanned: r.scanned, loaded: r.loaded, boxes: r.boxes, loadedBoxes: r.loadedBoxes,
          weighed: wg ? wg.n : '', weighNotOk: wg ? wg.notOk : '', actualKg: wg ? +wg.kg.toFixed(2) : '',
          monPhotos: r.monitoringPhotos.length, trapPhotos: d?.photos.length || 0,
          preloadStatus: r.preload ? (r.preload.complete ? 'Lengkap' : 'Sebagian') : 'Belum',
          preloadMori: r.preload?.kainMori || '', beetle: r.preload ? r.preload.beetle : '',
          preloadPhotos: r.preloadPhotos.length,
          totalPhotos: r.monitoringPhotos.length + r.preloadPhotos.length + (d?.photos.length || 0),
          linkOrder: link(oTok ? reportUrl(oTok, request.url) : null, 'Belum ada foto bukti'),
          linkDispatch: link(dTok ? reportUrl(dTok, request.url) : null, d ? 'Belum ada foto bukti' : 'Armada belum dicatat'),
        });
        for (const key of ['linkOrder', 'linkDispatch']) {
          const cell = row.getCell(key);
          cell.font = typeof cell.value === 'object' && cell.value
            ? { color: { argb: 'FF0563C1' }, underline: true }
            : { color: { argb: 'FF9CA3AF' }, italic: true };
        }
        row.commit();
        total += 1;
      }

      if (page.length < CHUNK) break;
      const next = await ordersQuery(offset + CHUNK);
      if (next.error) throw next.error;
      page = (next.data || []) as OrderRef[];
    }
    ws.commit();

    writeOutboundSheet(obs, boxes, from, to, ritOf, weights);
    vos.columns = VO_COLUMNS;
    vos.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: VO_COLUMNS.length } };
    DARK_HEADER(vos.getRow(1));
    vos.getRow(1).commit();
    for (const v of validation) {
      const row = vos.addRow({
        date: ymdDate(v.date), wh: v.wh, unique: `${v.po}${v.lot}`, po: v.po, lot: v.lot, eta: fmtEta(v.arrivalTime),
        rit: ritOf(v.date, v.wh, v.arrivalTime), desc: v.desc, orderCt: v.orderCt, scanCt: v.scanCt, boxes: v.boxes,
        gap: v.gap, status: v.status, aging: v.maxAging ?? '',
      });
      row.getCell('status').font = { bold: true, color: { argb: v.status === 'MATCH' ? 'FF15803D' : 'FFB91C1C' } };
      row.commit();
    }
    vos.commit();

    // Box WH SFP: sheet tambahan format report outbound SFP (dengan hasil penimbangan box saat preparation).
    // Penimbangan opsional (checklist "Perlu timbang"): hanya PO + RIT yang punya data timbang yang ikut sheet ini.
    const sfpAll = boxes.filter(b => isSfpWh(b.wh));
    let sfpCount = 0;
    if (sfpAll.length > 0) {
      const pairs = new Set(sfpAll.map(b => `${b.po}|${b.arrivalTime}`));
      const recs = (await sfpRecordsByPo(Array.from(new Set(sfpAll.map(b => b.po)))))
        .filter(r => pairs.has(`${r.po_number}|${r.arrival_time}`));
      const weighed = new Set(recs.map(r => `${r.po_number}|${r.arrival_time}`));
      const sfpBoxes = sfpAll.filter(b => weighed.has(`${b.po}|${b.arrivalTime}`));
      if (recs.length > 0) {
        const sfpRows = sfpRowsFromBoxes(sfpBoxes, recs);
        const dnOf = await sfpDnLookup(Array.from(new Map(sfpBoxes.map(b => [`${b.po}|${b.arrivalTime}`, { po: b.po, rit: b.arrivalTime, date: b.date }])).values()));
        sfpCount = sfpRows.length;
        const sws = wb.addWorksheet('Outbound Report SFP', { views: [{ state: 'frozen', ySplit: SFP_HEADER_ROW }] });
        writeSfpOutboundSheet(sws, sfpRows, {
          owner: Array.from(new Set(recs.map(r => r.wh_id))).join(', '),
          reportDate: from === to ? reportDateLabel(from) : `${reportDateLabel(from)} s/d ${reportDateLabel(to)}`,
          dn: Array.from(new Set(Array.from(dnOf.values()).flat())).sort().join(', ') || '-',
        });
      }
    }

    const info = wb.addWorksheet('Filter');
    info.columns = [{ header: 'Parameter', key: 'k', width: 22 }, { header: 'Nilai', key: 'v', width: 40 }];
    info.getRow(1).font = { bold: true };
    [
      ['Tanggal dari', from], ['Tanggal sampai', to], ['WH', wh === 'ALL' ? 'Semua' : wh], ['Status', status === 'ALL' ? 'Semua' : STAGE_LABEL[status as Stage]],
      ['Jumlah baris', total],
      ['Jumlah box (Outbound Report)', boxes.length],
      ['Jumlah box (Outbound Report SFP)', sfpCount],
      ['Diexport oleh', auth.user.full_name || auth.user.user_id],
      ['Waktu export', new Date().toLocaleString('id-ID', { timeZone: REPORT_TIMEZONE }) + ' WIB'],
      ['Catatan', `Waktu dalam WIB. Link laporan dibuat otomatis untuk baris yang punya minimal ${MIN_EVIDENCE_PHOTOS} foto bukti. Sheet Outbound Report & Validation Order sengaja mengikuti format (bahasa) report HMS.`],
      ['Lokasi (Outbound Report)', `Urutan sumber: lokasi IB tersimpan saat scan, IB aktif, snapshot IB terakhir yang memuat SN, lalu default ${DEFAULT_OUT_LOCATION}.`],
      ['Aging Fumigation', 'Selisih hari tanggal kirim terhadap tanggal fumigasi.'],
      ['Validation Order', 'Qty order vs qty scan dalam CT (net scan / net standar SKU Master) per PO + RIT + LOT.'],
      ['Berat aktual (SFP)', 'Kolom Actual Weight / Actual Net Weight / Status Timbang di Outbound Report dan kolom timbang di Rekap Pengiriman hanya terisi untuk box WH SFP yang ditimbang.'],
      ['Outbound Report SFP', 'Hanya PO WH SFP yang ditimbang (checklist Perlu timbang): format report outbound SFP + hasil timbang (BELUM TIMBANG = box di PO itu belum ditimbang).'],
    ].forEach(([k, v]) => info.addRow({ k, v }).commit());
    info.commit();
    await wb.commit();
  };

  produce().catch(err => {
    console.error('Export rekap pengiriman gagal:', err);
    out.destroy(err instanceof Error ? err : new Error(String(err)));
  });

  const filename = `Rekap_Pengiriman_${from}_sd_${to}_${wh}${status === 'ALL' ? '' : `_${status}`}.xlsx`;
  return new Response(Readable.toWeb(out) as ReadableStream, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

/** Tulis sheet Outbound Report (format HMS) sekaligus, setelah total box diketahui */
function writeOutboundSheet(
  ws: ExcelJS.Worksheet, boxes: BoxRow[], from: string, to: string,
  ritOf: (date: string, wh: string, time: string) => number | string,
  weights: Map<string, SfpWeight>,
) {
  ws.columns = OB_COLUMNS;
  const label = (r: ExcelJS.Row) => { r.getCell(1).font = { bold: true }; };
  const r1 = ws.addRow(['Report Name', 'Outbound Report']); label(r1); r1.commit();
  const r2 = ws.addRow(['Owner', OUTBOUND_REPORT_OWNER]); label(r2); r2.commit();
  const r3 = ws.addRow(['Report Date', from === to ? ymdDate(from) : `${from} s/d ${to}`]); label(r3);
  r3.getCell(2).numFmt = 'mm/dd/yyyy'; r3.getCell(2).alignment = { horizontal: 'left' }; r3.commit();
  const r4 = ws.addRow(['Total', `${boxes.length} BOX`]); label(r4); r4.getCell(2).font = { bold: true }; r4.commit();
  const r5 = ws.addRow([]);
  r5.getCell('qtyOrder').value = boxes.length; r5.getCell('qtyBox').value = boxes.length; r5.commit();
  const head = ws.addRow(OB_HEADERS);
  DARK_HEADER(head);
  head.height = 30;
  head.commit();
  ws.autoFilter = { from: { row: OB_HEADER_ROW, column: 1 }, to: { row: OB_HEADER_ROW, column: OB_HEADERS.length } };

  for (const b of boxes) {
    const w = weights.get(sfpBoxKey(b.po, b.arrivalTime, b.serial));
    const row = ws.addRow({
      eta: b.arrivalTime ? `${fmtEta(b.arrivalTime)}:00` : '', rit: ritOf(b.date, b.wh, b.arrivalTime), po: b.po, serial: b.serial,
      item: b.item, caseNo: b.caseNo, pmRun: b.pmRun, grade: b.grade, gross: b.gross, net: b.net, moisture: b.moisture,
      zoneGroup: b.zoneGroup, zoneId: b.zoneId, location: b.location,
      fumDate: b.fumDate ? new Date(`${b.fumDate}T00:00:00Z`) : '', aging: b.agingDays ?? '',
      qtyOrder: 1, qtyBox: 1, date: ymdDate(b.date), wh: b.wh, locSource: b.locationSource, loaded: b.loaded ? 'Sudah muat' : 'Belum muat',
      actual: w ? w.actualKg : '', actualNet: w?.actualNetKg ?? '', weighStatus: w ? w.status : '',
    });
    if (w?.status === 'NOT OK') row.getCell('weighStatus').font = { bold: true, color: { argb: 'FFB91C1C' } };
    if (b.locationSource === 'Default') row.getCell('location').font = { italic: true, color: { argb: 'FF9CA3AF' } };
    row.commit();
  }
  ws.commit();
}
