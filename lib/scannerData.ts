/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/scannerData.ts - SERVER ONLY. Data Scanner (staging scan, status PO, loading, dispatch, monitoring, picking)
// lewat service role. Dipanggil dari /api/scanner/* setelah requireApiAuth('operational').
// Nama checker / inspector / loader selalu dari sesi login (bukan input browser).
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { fetchPaged, whOf } from '@/lib/db';
import { kainMoriFromOrders } from '@/lib/kainMori';
import { SFP_WEIGHING_TABLE } from '@/lib/sfpWeighing';
import { DEFAULT_STD_NET } from '@/lib/sku';

export class ScannerError extends ApiError {}

const T_ORD = 'vcp-op-orders';
const T_ITEMS = 'vcp-op-order_items';
const T_SCAN = 'vcp-op-scan_logs';
const T_SKU = 'vcp-op-sku_master';
const T_STATUS = 'vcp-op-po_status';
const T_DISPATCH = 'vcp-op-outbound_dispatch_sessions';
const T_MON = 'vcp-op-staging_monitoring_logs';
const T_PICK = 'vcp-op-picking_logs';
const T_MANUAL = 'vcp-op-picking_manual';
const EVIDENCE_BUCKET = 'staging-evidence';

const must = ({ error }: { error: any }) => { if (error) throw error; };
const DUPLICATE_SCAN_MSG = 'DUPLICATE SN! Barcode sudah di-scan pada PO/RIT ini.';
const FUM_COLS_RE = /fum_status|fumigation_date|aging_days/;

// ---------------------------------------------------------------------------------------------
// Validasi
// ---------------------------------------------------------------------------------------------
export function reqStr(v: unknown, label: string, max = 60): string {
  const s = String(v ?? '').trim();
  if (!s) throw new ScannerError(`${label} wajib diisi.`);
  if (s.length > max) throw new ScannerError(`${label} terlalu panjang.`);
  return s;
}
const optStr = (v: unknown, max = 100): string | null => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const optNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const reqDate = (v: unknown, label = 'Tanggal'): string => {
  const s = String(v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ScannerError(`${label} harus format YYYY-MM-DD.`);
  return s;
};
export const reqRit = (v: unknown): string => {
  const s = String(v ?? '').trim();
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(s)) throw new ScannerError('RIT tidak valid.');
  return s;
};
export const reqId = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ScannerError('ID tidak valid.');
  return n;
};

/** Kolom barcode HMS hasil parsing di browser (whitelist) */
export function scanFields(s: any) {
  const net = optNum(s?.net_weight_kg);
  if (net === null || net <= 0 || net > 5000) throw new ScannerError('Berat net tidak valid.');
  return {
    serial_number: reqStr(s?.serial_number, 'Serial number', 100),
    lot_code: reqStr(s?.lot_code, 'LOT'),
    pmi_run_no: optStr(s?.pmi_run_no),
    case_number: optStr(s?.case_number),
    gross_weight_kg: optNum(s?.gross_weight_kg),
    net_weight_kg: net,
    moisture: optNum(s?.moisture),
    grade_code: optStr(s?.grade_code, 50),
  };
}

const FUM_STATUSES = new Set(['OK', 'EXPIRED', 'UNKNOWN', 'NOT_IN_IB']);
function fumFields(f: any) {
  const date = String(f?.fumigation_date ?? '');
  const aging = optNum(f?.aging_days);
  const status = String(f?.fum_status ?? '');
  return {
    fumigation_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    aging_days: aging === null ? null : Math.round(aging),
    fum_status: FUM_STATUSES.has(status) ? status : null,
  };
}

/** Insert dengan kolom fumigasi; kalau kolomnya belum ada (SQL inventory belum jalan) simpan tanpa kolom itu */
async function insertWithFum(table: string, base: Record<string, unknown>, fum: Record<string, unknown>) {
  let { error } = await db.from(table).insert([{ ...base, ...fum }]);
  let sqlMissing = false;
  if (error && FUM_COLS_RE.test(error.message)) {
    sqlMissing = true;
    ({ error } = await db.from(table).insert([base]));
  }
  return { error, sqlMissing };
}

// ---- URL foto evidence: harus file publik bucket staging-evidence di folder yang diharapkan ----
export const evidenceFolder = (raw: string) => raw.replace(/[^a-zA-Z0-9_-]/g, '_');

export function isEvidenceUrl(url: string, folder: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${EVIDENCE_BUCKET}/${folder}/`;
  return url.startsWith(prefix) && /^[A-Za-z0-9_-]+\.jpg$/.test(url.slice(prefix.length));
}

function photoPatch(photos: unknown, allowed: readonly string[], folder: string): Record<string, string> {
  const patch: Record<string, string> = {};
  if (photos === undefined || photos === null) return patch;
  if (typeof photos !== 'object') throw new ScannerError('Data foto tidak valid.');
  for (const [k, v] of Object.entries(photos as Record<string, unknown>)) {
    if (v === undefined || v === null || v === '') continue;
    if (!allowed.includes(k)) throw new ScannerError('Kolom foto tidak dikenal.');
    if (typeof v !== 'string' || !isEvidenceUrl(v, folder)) throw new ScannerError('URL foto tidak valid.');
    patch[k] = v;
  }
  return patch;
}

async function orderExists(po: string, rit: string) {
  const { data, error } = await db.from(T_ORD).select('po_number, wh_id, arrival_date').eq('po_number', po).eq('arrival_time', rit).limit(1);
  if (error) throw error;
  if (!(data || []).length) throw new ScannerError(`PO ${po} (RIT ${rit}) tidak ditemukan.`, 404);
  return data![0];
}

// ---------------------------------------------------------------------------------------------
// Staging scan (tab Monitoring)
// ---------------------------------------------------------------------------------------------
export async function poDetails(po: string, rit: string, wh: string) {
  const [items, logs, st] = await Promise.all([
    db.from(T_ITEMS).select('*').eq('po_number', po).eq('arrival_time', rit),
    fetchPaged<any>((f, t) => db.from(T_SCAN).select('lot_code, net_weight_kg').eq('po_number', po).eq('arrival_time', rit).order('id').range(f, t)),
    db.from(T_STATUS).select('*').eq('po_number', po).eq('arrival_time', rit).eq('wh_id', wh).maybeSingle(),
  ]);
  if (items.error) throw items.error;
  if (st.error) console.error('[api] po_status:', st.error); // tabel opsional: scan tetap jalan
  // Total berat per LOT (urutan id, sama dengan penjumlahan di browser sebelumnya): payload 1 baris per LOT,
  // bukan semua box, supaya reload setelah tiap scan tidak makin berat seiring jumlah scan.
  const perLot = new Map<string, number>();
  for (const l of logs) perLot.set(l.lot_code, (perLot.get(l.lot_code) ?? 0) + Number(l.net_weight_kg));
  const sums = Array.from(perLot, ([lot_code, net_weight_kg]) => ({ lot_code, net_weight_kg }));
  return { items: items.data || [], logs: sums, status: st.error ? null : st.data || null };
}

/** PO + RIT lain tempat SN ini sudah pernah di-scan */
export async function serialUsage(sn: string) {
  const { data, error } = await db.from(T_SCAN).select('po_number, arrival_time').eq('serial_number', sn);
  if (error) throw error;
  return data || [];
}

export async function insertScan(body: any, by: string) {
  const po = reqStr(body?.po, 'PO');
  const rit = reqRit(body?.rit);
  const scan = scanFields(body?.scan);
  // Semua query baca jalan paralel (1 round trip DB, bukan 3 berurutan); urutan cek error tetap: PO -> LOT -> duplikat.
  // Lokasi IB box ini (untuk report Outbound HMS); kolom dari migration 20261216_scan_location.sql
  // usage = semua PO/RIT tempat SN ini sudah di-scan (dulu request terpisah /api/scanner/serial sebelum simpan).
  const [, lot, usage, loc] = await Promise.all([
    orderExists(po, rit),
    db.from(T_ITEMS).select('lot_code').eq('po_number', po).eq('arrival_time', rit).eq('lot_code', scan.lot_code).limit(1),
    db.from(T_SCAN).select('po_number, arrival_time').eq('serial_number', scan.serial_number).limit(50),
    ibLocationOf(scan.serial_number),
  ]);
  if (lot.error) throw lot.error;
  if (usage.error) throw usage.error;
  if (!(lot.data || []).length) throw new ScannerError(`LOT ${scan.lot_code} tidak ada dalam PO ${po}.`, 409);
  const used = (usage.data || []) as { po_number: string; arrival_time: string }[];
  if (used.some(u => u.po_number === po && u.arrival_time === rit)) throw new ScannerError(DUPLICATE_SCAN_MSG, 409);

  // Perlu konfirmasi operator dulu (tidak disimpan): SN sudah di-scan di PO lain, atau klien minta tahan (fumigasi > batas).
  // Setelah operator setuju, klien kirim ulang dengan confirmed: true.
  if (body?.confirmed !== true && (used.length > 0 || body?.hold === true)) {
    // Box yang pasti ditolak tidak perlu ditanyakan dulu ke operator
    await assertWithinTarget(po, rit, scan.lot_code, scan.net_weight_kg);
    return { saved: false as const, usage: used, sqlMissing: false };
  }

  const row = { po_number: po, arrival_time: rit, ...scan, is_bypassed: body?.is_bypassed === true || used.length > 0, scanned_by: by };
  const fum = fumFields(body?.fum);
  // Batas target dijaga database (baris LOT dikunci), jadi aman walau dua HP scan LOT yang sama bersamaan
  const { data, error: rpcError } = await db.rpc('save_monitoring_scan', { p_scan: { ...row, ...fum, ...loc }, p_tolerance_ct: SCAN_TOLERANCE_CT });
  if (!rpcError) {
    const r = data as { result: string; lot_net_kg?: number; scanned_ct?: number; target_ct?: number };
    if (r.result === 'saved') return { saved: true as const, usage: used, sqlMissing: false, lotNetKg: Number(r.lot_net_kg) };
    if (r.result === 'duplicate') throw new ScannerError(DUPLICATE_SCAN_MSG, 409);
    if (r.result === 'over') throw overTargetError(scan.lot_code, Number(r.scanned_ct), Number(r.target_ct));
    if (r.result === 'no_lot') throw new ScannerError(`LOT ${scan.lot_code} tidak ada dalam PO ${po}.`, 409);
    throw new ScannerError(`PO ${po} (RIT ${rit}) tidak ditemukan.`, 404);
  }
  if (!SCAN_RPC_MISSING_RE.test(`${rpcError.code} ${rpcError.message}`)) throw rpcError;

  // Migration 20261227 belum dijalankan: cek target tanpa kunci, lalu simpan seperti sebelumnya
  const before = await assertWithinTarget(po, rit, scan.lot_code, scan.net_weight_kg);
  const lotNetKg = before + scan.net_weight_kg;
  // 23505 = scan yang sama masuk bersamaan (2 device / kirim ulang), ditolak unique index PO + RIT + SN
  const duplicate = (e: any) => (e?.code === '23505' ? new ScannerError(DUPLICATE_SCAN_MSG, 409) : e);
  if (loc) {
    const { error } = await db.from(T_SCAN).insert([{ ...row, ...fum, ...loc }]);
    if (!error) return { saved: true as const, usage: used, sqlMissing: false, lotNetKg };
    if (!LOC_COLS_RE.test(error.message) && !FUM_COLS_RE.test(error.message)) throw duplicate(error);
  }
  const { error, sqlMissing } = await insertWithFum(T_SCAN, row, fum);
  if (error) throw duplicate(error);
  return { saved: true as const, usage: used, sqlMissing, lotNetKg };
}

/** Toleransi kelebihan target per LOT (CT), sama dengan tampilan scanner */
const SCAN_TOLERANCE_CT = 0.05;
// Fungsi belum ada (PGRST202 / 42883) atau kolom opsional scan_logs belum ada (42703)
const SCAN_RPC_MISSING_RE = /PGRST202|42883|42703/;

const overTargetError = (lot: string, scannedCt: number, targetCt: number) =>
  new ScannerError(`OVER PICKING! LOT [${lot}] sudah FULFILLED! (${+scannedCt.toFixed(2)} dari ${+targetCt.toFixed(2)} CT)`, 409);

/** Tolak kalau box ini membuat LOT melebihi target PO. Mengembalikan total net (kg) LOT yang sudah ter-scan. */
async function assertWithinTarget(po: string, rit: string, lot: string, netKg: number): Promise<number> {
  const [item, sku, scans] = await Promise.all([
    db.from(T_ITEMS).select('qty_usage_ct').eq('po_number', po).eq('arrival_time', rit).eq('lot_code', lot).order('id').limit(1),
    db.from(T_SKU).select('std_net_weight_kg').eq('lot_code', lot).limit(1),
    fetchPaged<{ net_weight_kg: number }>((f, t) => db.from(T_SCAN).select('net_weight_kg')
      .eq('po_number', po).eq('arrival_time', rit).eq('lot_code', lot).order('id').range(f, t)),
  ]);
  if (item.error) throw item.error;
  if (sku.error) throw sku.error;
  const std = Number(sku.data?.[0]?.std_net_weight_kg) || DEFAULT_STD_NET;
  const target = Number(item.data?.[0]?.qty_usage_ct) || 0;
  const sum = scans.reduce((n, s) => n + Number(s.net_weight_kg), 0);
  const scannedCt = +(sum / std).toFixed(2);
  if (+(scannedCt + netKg / std).toFixed(6) > +(target + SCAN_TOLERANCE_CT).toFixed(6)) throw overTargetError(lot, scannedCt, target);
  return sum;
}

const LOC_COLS_RE = /location_id|zone_id|zone_group/;

/** Lokasi box di IB aktif berdasarkan SN. Gagal / tidak ketemu -> null (scan tetap jalan, export mencari lagi). */
async function ibLocationOf(sn: string): Promise<{ location_id: string | null; zone_id: string | null; zone_group: string | null } | null> {
  const values = Array.from(new Set([sn, sn.toUpperCase()]));
  const { data, error } = await db.from('inventory_balance_current').select('location_id, zone_id, zone_group').in('serial_no', values).limit(1);
  if (error || !data?.[0]?.location_id) return null;
  const r = data[0] as any;
  return { location_id: r.location_id || null, zone_id: r.zone_id || null, zone_group: r.zone_group || null };
}

export async function listScans(po: string, rit: string) {
  const { data, error } = await db.from(T_SCAN).select('id, serial_number, lot_code, pmi_run_no, case_number, net_weight_kg')
    .eq('po_number', po).eq('arrival_time', rit).order('scanned_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function deleteScan(id: number) {
  const { data, error } = await db.from(T_SCAN).delete().eq('id', id).select('id, po_number, arrival_time, serial_number, lot_code').maybeSingle();
  if (error) throw error;
  if (!data) throw new ScannerError('Scan tidak ditemukan.', 404);
  // Data timbang SFP box ini (kalau ada) ikut dihapus: timbang selalu berpasangan dengan scan monitoring.
  const weighingDeleted = await deleteSfpWeighingOf(data.po_number, data.arrival_time, data.serial_number);
  return { ...data, weighingDeleted };
}

/** Hapus data timbang SFP untuk 1 SN di PO + RIT. Tabel belum ada -> 0 (hapus scan tetap jalan). */
export async function deleteSfpWeighingOf(po: string, rit: string, sn: string): Promise<number> {
  const { data, error } = await db.from(SFP_WEIGHING_TABLE).delete()
    .eq('po_number', po).eq('arrival_time', rit).in('serial_number', Array.from(new Set([sn, sn.toUpperCase()]))).select('id');
  if (error) {
    if (/sfp_weighing_logs/.test(error.message || '') || error.code === '42P01' || error.code === 'PGRST205') return 0;
    throw error;
  }
  return (data || []).length;
}

export async function setPoStatus(body: any, by: string) {
  const po = reqStr(body?.po, 'PO');
  const rit = reqRit(body?.rit);
  const wh = reqStr(body?.wh, 'WHID', 20);
  const field = body?.field === 'qc' ? 'qc' : body?.field === 'grouping' ? 'grouping' : null;
  if (!field) throw new ScannerError('Status tidak dikenal.');
  const next = body?.next === true;
  await orderExists(po, rit);
  const now = new Date().toISOString();
  must(await db.from(T_STATUS).upsert({
    po_number: po, arrival_time: rit, wh_id: wh,
    [`${field}_done`]: next, [`${field}_at`]: next ? now : null, [`${field}_by`]: next ? by : null, updated_at: now,
  }, { onConflict: 'po_number,arrival_time,wh_id' }));
  return { field, next };
}

// ---------------------------------------------------------------------------------------------
// Loading (validasi box masuk truk)
// ---------------------------------------------------------------------------------------------
export async function loadingLogs(rit: string, pos: string[]) {
  const out: any[] = [];
  for (let i = 0; i < pos.length; i += 100) {
    out.push(...await fetchPaged<any>((f, t) => db.from(T_SCAN).select('id, po_number, serial_number, is_loaded, net_weight_kg')
      .eq('arrival_time', rit).in('po_number', pos.slice(i, i + 100)).order('id').range(f, t)));
  }
  return out;
}

/** Halaman lama /loading: box yang sudah loaded untuk satu PO */
export async function loadedByPo(po: string) {
  const { data, error } = await db.from(T_SCAN).select('id, serial_number, lot_code, is_loaded')
    .eq('po_number', po).eq('is_loaded', true).order('scanned_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

/** Tandai box masuk truk. PO + RIT = truk yang sedang dimuat menurut scanner; box dari RIT lain ditolak. */
export async function loadBox(id: number, po: string, rit: string, by: string) {
  const { data, error } = await db.from(T_SCAN).update({ is_loaded: true, loaded_at: new Date().toISOString(), loaded_by: by })
    .eq('id', id).eq('po_number', po).eq('arrival_time', rit).select('id, po_number, serial_number').maybeSingle();
  if (error) throw error;
  if (data) return data;
  const { data: box, error: e2 } = await db.from(T_SCAN).select('po_number, arrival_time').eq('id', id).maybeSingle();
  if (e2) throw e2;
  if (!box) throw new ScannerError('Box tidak ditemukan. Mungkin scan monitoring-nya sudah dihapus.', 404);
  throw new ScannerError(`SALAH TRUK! Box ini milik PO ${box.po_number} RIT ${box.arrival_time}, bukan RIT ${rit}.`, 409);
}

/** Batalkan muat (halaman /loading) */
export async function unloadBox(id: number) {
  const { data, error } = await db.from(T_SCAN).update({ is_loaded: false }).eq('id', id).select('id, po_number, serial_number').maybeSingle();
  if (error) throw error;
  if (!data) throw new ScannerError('Box tidak ditemukan.', 404);
  return data;
}

export async function markOrderDispatched(po: string, rit: string) {
  must(await db.from(T_ORD).update({ status: 'DISPATCHED' }).eq('po_number', po).eq('arrival_time', rit));
}

// ---------------------------------------------------------------------------------------------
// Dispatch armada (sesi + 4 foto trap)
// ---------------------------------------------------------------------------------------------
export const DISPATCH_PHOTO_COLS = ['photo_trap_out_before_url', 'photo_trap_in_before_url', 'photo_trap_out_after_url', 'photo_trap_in_after_url'] as const;
export const dispatchFolder = (wh: string, date: string, rit: string) => evidenceFolder(`dispatch_${wh}_${date}_${rit}`);

async function findDispatch(wh: string, date: string, rit: string) {
  const { data: ord, error } = await db.from(T_ORD).select('dispatch_id')
    .eq('arrival_date', date).eq('arrival_time', rit).eq('wh_id', wh).not('dispatch_id', 'is', null).limit(1);
  if (error) throw error;
  const id = ord?.[0]?.dispatch_id;
  if (!id) return null;
  const { data: sess, error: e2 } = await db.from(T_DISPATCH).select('*').eq('id', id).maybeSingle();
  if (e2) throw e2;
  return sess;
}

export async function getDispatch(wh: string, date: string, rit: string) {
  return findDispatch(wh, date, rit);
}

/** Buat sesi + link semua PO WH + tanggal + RIT, atau update sesi yang sudah ada. Satu transaksi (fungsi save_dispatch). */
export async function saveDispatch(body: any, by: string) {
  const wh = reqStr(body?.wh, 'WHID', 20);
  const date = reqDate(body?.date);
  const rit = reqRit(body?.rit);
  const ritNumber = reqStr(body?.rit_number, 'No. RIT', 40);
  const vehicle = reqStr(body?.vehicle_number, 'Plat kendaraan', 30);
  const container = optStr(body?.container_number, 40)?.toUpperCase() ?? null;
  const patch = photoPatch(body?.photos, DISPATCH_PHOTO_COLS, dispatchFolder(wh, date, rit));

  const { data, error } = await db.rpc('save_dispatch', {
    p_wh: wh, p_date: date, p_rit: rit, p_rit_number: ritNumber, p_vehicle: vehicle, p_container: container, p_photos: patch, p_user: by,
  });
  if (error) throw error;
  const sess = (data as any[] | null)?.[0];
  if (!sess) throw new ScannerError('Tidak ada order untuk WH + tanggal + RIT ini.', 404);
  return sess;
}

// ---------------------------------------------------------------------------------------------
// Monitoring staging (serrico trap + kain mori), bisa diisi bertahap
// ---------------------------------------------------------------------------------------------
const MON_PHOTO_COLS = ['photo_serrico_out_url', 'photo_serrico_in_url', 'photo_mori_url'] as const;

export async function monitoringRows(po: string, rit: string) {
  const { data, error } = await db.from(T_MON).select('*').eq('po_number', po).eq('arrival_time', rit);
  if (error) throw error;
  return data || [];
}

// Gabung nama inspektor tanpa duplikat: "Budi" + "Andi" -> "Budi, Andi"
const mergeNames = (prev: string | null | undefined, next: string) =>
  Array.from(new Set([...(prev || '').split(',').map(s => s.trim()).filter(s => s && s !== 'anon'), next])).join(', ');

export async function saveMonitoring(body: any, by: string) {
  const po = reqStr(body?.po, 'PO');
  const rit = reqRit(body?.rit);
  const qty = Number(body?.serrico_trap_qty);
  if (!Number.isInteger(qty) || qty < 0) throw new ScannerError('Serrico Qty harus berupa angka bulat ≥ 0.');
  const kainMori = optStr(body?.nomor_kain_mori, 60);
  const photos = photoPatch(body?.photos, MON_PHOTO_COLS, evidenceFolder(po));
  if (photos.photo_mori_url && !kainMori) throw new ScannerError('Isi Nomor Kain Mori sebelum simpan foto kain mori.');
  const order = await orderExists(po, rit);

  const rows = await monitoringRows(po, rit);
  const prevInspectors = rows.map(r => r.inspected_by).filter(Boolean).pop() as string | undefined;
  const patch: Record<string, unknown> = { serrico_trap_qty: qty, inspected_by: mergeNames(prevInspectors, by), ...photos };
  if (kainMori) patch.nomor_kain_mori = kainMori;

  if (rows.length > 0) {
    const { data, error } = await db.from(T_MON).update(patch).eq('po_number', po).eq('arrival_time', rit).select('po_number');
    if (error) throw error;
    if (!(data || []).length) throw new ScannerError('Data monitoring tidak ter-update.', 500);
  } else {
    const totalBox = optNum(body?.total_box);
    must(await db.from(T_MON).insert([{
      po_number: po, arrival_time: rit, wh_id: whOf(order), total_box: totalBox ?? 0, ...patch,
    }]));
  }
}

/** Nomor kain mori default KM-<WH>-<urutan PO hari itu> (dari semua order di tanggal PO tsb) */
export async function defaultKainMori(po: string, rit: string): Promise<string | null> {
  const { data: ord, error } = await db.from(T_ORD).select('arrival_date').eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
  if (error) throw error;
  if (!ord?.arrival_date) return null;
  const { data, error: e2 } = await db.from(T_ORD).select('po_number, arrival_time, wh_id').eq('arrival_date', ord.arrival_date).limit(5000);
  if (e2) throw e2;
  return kainMoriFromOrders(data || [], po, rit);
}

// ---------------------------------------------------------------------------------------------
// Picking (per WH + tanggal order)
// ---------------------------------------------------------------------------------------------
export async function pickingData(wh: string, date: string) {
  const orders = (await fetchPaged<any>((f, t) => db.from(T_ORD).select('po_number, arrival_time, wh_id').eq('arrival_date', date).order('po_number').range(f, t)))
    .filter(o => whOf(o) === wh);
  const poList = Array.from(new Set(orders.map(o => o.po_number)));
  const pairs = new Set(orders.map(o => `${o.po_number}|${o.arrival_time || '-'}`));

  const items: any[] = [];
  for (let i = 0; i < poList.length; i += 100) {
    items.push(...await fetchPaged<any>((f, t) => db.from(T_ITEMS).select('po_number, arrival_time, lot_code, qty_usage_ct')
      .in('po_number', poList.slice(i, i + 100)).order('po_number').order('lot_code').range(f, t)));
  }

  const selectPicks = (cols: string) => fetchPaged<any>((f, t) => db.from(T_PICK).select(cols).eq('wh_id', wh).eq('order_date', date).order('id').range(f, t));
  let logs: any[];
  // serial_number: scanner menggabungkan daftar ini dengan scan yang baru saja tersimpan tanpa menghitung dobel
  try { logs = await selectPicks('serial_number, lot_code, net_weight_kg, fum_status'); }
  catch (e: any) { if (FUM_COLS_RE.test(e?.message || '')) logs = await selectPicks('serial_number, lot_code, net_weight_kg'); else throw e; }

  // Picking manual (tabel opsional; kalau belum ada cukup diabaikan)
  const man = await db.from(T_MANUAL).select('lot_code, qty_ct').eq('wh_id', wh).eq('order_date', date);
  if (man.error) console.error('[api] picking_manual:', man.error);

  return {
    items: items.filter(i => pairs.has(`${i.po_number}|${i.arrival_time || '-'}`)),
    logs,
    manual: man.error ? [] : man.data || [],
  };
}

/** Simpan 1 scan picking. SN yang sama di WH + tanggal yang sama -> duplicate (tidak dihitung dobel). */
export async function insertPick(body: any, by: string) {
  const wh = reqStr(body?.wh, 'WHID', 20);
  const date = reqDate(body?.date);
  const base = { wh_id: wh, order_date: date, ...scanFields(body?.scan), scanned_by: by };
  const { error, sqlMissing } = await insertWithFum(T_PICK, base, fumFields(body?.fum));
  if (error) {
    if ((error as any).code === '23505') return { duplicate: true, sqlMissing };
    throw error;
  }
  return { duplicate: false, sqlMissing };
}

const MANUAL_FLAGS = new Set(['OK', 'EXCEEDS_ELIGIBLE', 'NO_IB']);
export async function saveManualPick(body: any, by: string) {
  const qty = Number(body?.qty_ct);
  if (!Number.isFinite(qty) || qty < 0 || qty > 100000) throw new ScannerError('Qty manual tidak valid.');
  const flag = String(body?.fum_flag ?? '');
  must(await db.from(T_MANUAL).upsert({
    wh_id: reqStr(body?.wh, 'WHID', 20), order_date: reqDate(body?.date), lot_code: reqStr(body?.lot, 'LOT'),
    qty_ct: +qty.toFixed(2), eligible_ct: optNum(body?.eligible_ct), fum_flag: MANUAL_FLAGS.has(flag) ? flag : null,
    updated_by: by, updated_at: new Date().toISOString(),
  }, { onConflict: 'wh_id,order_date,lot_code' }));
}

export async function pickingLogs(wh: string, date: string, lot: string | null) {
  let q = db.from(T_PICK).select('id, serial_number, lot_code, pmi_run_no, case_number, net_weight_kg')
    .eq('wh_id', wh).eq('order_date', date).order('scanned_at', { ascending: false }).limit(200);
  if (lot) q = q.eq('lot_code', lot);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function deletePick(id: number) {
  const { data, error } = await db.from(T_PICK).delete().eq('id', id).select('id, wh_id, order_date, serial_number, lot_code').maybeSingle();
  if (error) throw error;
  if (!data) throw new ScannerError('Scan picking tidak ditemukan.', 404);
  return data;
}
