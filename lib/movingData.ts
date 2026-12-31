/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/movingData.ts - SERVER ONLY. Modul Moving: plan + sesi manual, scan per SN, rekap & data export.
// Dipanggil dari /api/moving/* setelah requireApiAuth. Scan memakai RPC Postgres (satu round trip per scan),
// lihat supabase/migrations/20261222_moving.sql dan 20261225_moving_sn_plan.sql.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { parseHMSBarcode } from '@/lib/utils';
import { parseLocationCode } from '@/lib/locationCode';
import {
  LOCATION_CAPACITY, PLAN_FLAGS, PLAN_MAX_LINES, isSnPlan, lineKey, remainingQty, validateLines,
  type MovingCheckResponse, type MovingDetail, type MovingExport, type MovingJob, type MovingLine, type MovingLineInput,
  type MovingLocation, type MovingLocationScans, type MovingPlanCheck, type MovingPlanSn, type MovingRemaining, type MovingScan, type MovingScanResponse,
} from '@/lib/moving';

export class MovingError extends ApiError {}

const T = {
  job: 'vcp-op-moving_jobs',
  item: 'vcp-op-moving_items',
  sn: 'vcp-op-moving_sns',
  scan: 'vcp-op-moving_scans',
  loc: 'vcp-op-locations',
} as const;

const SCAN_COLS = 'id, serial_no, sku, sku_desc, lotnum, source_location, dest_location, plan_dest_location, previous_dest, plan_version, flags, note, scanned_at, scanned_by';
const RECENT_LIMIT = 30;
const FLAGGED_LIMIT = 300;

const clean = (v: unknown, max = 60) => String(v ?? '').trim().slice(0, max);

/** Pesan dari RAISE di fungsi moving ("MOVING: ...") aman ditampilkan ke pengguna */
async function rpc<X>(fn: string, args?: Record<string, unknown>): Promise<X> {
  const { data, error } = await supabaseAdmin.rpc(fn, args);
  if (error) {
    const msg = String(error.message || '');
    const i = msg.indexOf('MOVING: ');
    if (i >= 0) throw new MovingError(msg.slice(i + 8).trim(), 409);
    throw error;
  }
  return data as X;
}

// ---------------------------------------------------------------------------------------------
// Sesi (plan / manual)
// ---------------------------------------------------------------------------------------------

export const listJobs = () => rpc<MovingJob[]>('moving_jobs_list');

export async function listLocations(): Promise<MovingLocation[]> {
  return fetchPaged<MovingLocation>((f, t) => supabaseAdmin.from(T.loc).select('location_id, active').order('location_id').range(f, t));
}

export async function createManual(body: any, by: string): Promise<number> {
  const name = clean(body?.reason, 120);
  if (!name) throw new MovingError('Alasan moving wajib diisi.');
  const { data, error } = await supabaseAdmin.from(T.job).insert({ mode: 'MANUAL', name, created_by: by }).select('id').single();
  if (error) throw error;
  return data.id as number;
}

async function getJob(id: number): Promise<MovingJob> {
  const scans = () => supabaseAdmin.from(T.scan).select('id', { count: 'exact', head: true }).eq('job_id', id).is('voided_at', null);
  const [job, all, off, flagged] = await Promise.all([
    supabaseAdmin.from(T.job).select('*').eq('id', id).maybeSingle(),
    scans(),
    scans().overlaps('flags', PLAN_FLAGS),
    scans().neq('flags', '{}'),
  ]);
  const error = job.error || all.error || off.error || flagged.error;
  if (error) throw error;
  if (!job.data) throw new MovingError('Sesi moving tidak ditemukan.', 404);
  return { ...(job.data as any), plan_qty: 0, scanned: all.count ?? 0, off_plan: off.count ?? 0, to_check: (flagged.count ?? 0) - (off.count ?? 0) };
}

async function jobWithLines(id: number): Promise<{ job: MovingJob; lines: MovingLine[] }> {
  const [job, lines] = await Promise.all([getJob(id), rpc<MovingLine[]>('moving_line_progress', { p_job_id: id })]);
  job.plan_qty = lines.reduce((s, l) => s + l.qty, 0);
  return { job, lines };
}

export async function getDetail(id: number): Promise<MovingDetail> {
  const scans = () => supabaseAdmin.from(T.scan).select(SCAN_COLS).eq('job_id', id).is('voided_at', null).order('scanned_at', { ascending: false });
  const [{ job, lines }, recent, flagged] = await Promise.all([
    jobWithLines(id),
    scans().limit(RECENT_LIMIT),
    scans().neq('flags', '{}').limit(FLAGGED_LIMIT),
  ]);
  if (recent.error) throw recent.error;
  if (flagged.error) throw flagged.error;
  return { job, lines, recent: (recent.data || []) as MovingScan[], flagged: (flagged.data || []) as MovingScan[] };
}

/** Mode sesi, untuk menentukan hak akses tutup / buka (plan = Admin, manual = operator) */
export async function jobMode(id: number): Promise<MovingJob['mode']> {
  const { data, error } = await supabaseAdmin.from(T.job).select('mode').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new MovingError('Sesi moving tidak ditemukan.', 404);
  return data.mode;
}

export async function setStatus(id: number, status: 'OPEN' | 'CLOSED', by: string): Promise<void> {
  const patch = status === 'CLOSED' ? { status, closed_at: new Date().toISOString(), closed_by: by } : { status, closed_at: null, closed_by: null };
  const { data, error } = await supabaseAdmin.from(T.job).update(patch).eq('id', id).neq('status', status).select('id');
  if (error) throw error;
  if (!data?.length) throw new MovingError(status === 'CLOSED' ? 'Sesi sudah ditutup.' : 'Sesi sudah terbuka.', 409);
}

// ---------------------------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------------------------

function planLines(v: unknown): MovingLineInput[] {
  if (!Array.isArray(v) || v.length === 0) throw new MovingError('Plan belum punya baris.');
  if (v.length > PLAN_MAX_LINES) throw new MovingError(`Maksimal ${PLAN_MAX_LINES.toLocaleString('id-ID')} baris per plan.`);
  const { lines, errors } = validateLines(v);
  if (errors.length) throw new MovingError(`Baris ${errors[0].row}: ${errors[0].error}.${errors.length > 1 ? ` (${errors.length} baris bermasalah)` : ''}`);
  return lines;
}

export async function savePlan(jobId: number | null, body: any, by: string): Promise<{ id: number; version: number }> {
  const name = clean(body?.name, 120);
  if (!name) throw new MovingError('Nama plan wajib diisi.');
  const lines = planLines(body?.lines);
  const expected = jobId === null ? null : Number(body?.version);
  if (expected !== null && !Number.isInteger(expected)) throw new MovingError('Versi plan tidak valid.');
  return rpc('moving_save_plan', {
    p_job_id: jobId, p_expected_version: expected, p_name: name, p_user: by,
    p_lines: lines.map((l, i) => ({ ...l, line_no: i + 1 })),
  });
}

/** Daftar SN versi plan yang berlaku + sudah di-scan atau belum. Kosong untuk plan per qty / manual. */
export async function planSns(id: number): Promise<MovingPlanSn[]> {
  const { data: job, error } = await supabaseAdmin.from(T.job).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!job) throw new MovingError('Sesi moving tidak ditemukan.', 404);
  if (job.plan_level !== 'SN') return [];
  const [sns, scans] = await Promise.all([
    fetchPaged<{ serial_no: string; line_key: string }>((f, t) => supabaseAdmin.from(T.sn).select('serial_no, line_key').eq('job_id', id).eq('version', job.version).order('serial_no').range(f, t)),
    fetchPaged<{ serial_no: string }>((f, t) => supabaseAdmin.from(T.scan).select('serial_no').eq('job_id', id).is('voided_at', null).order('id').range(f, t)),
  ]);
  const moved = new Set(scans.map(s => s.serial_no));
  return sns.map(s => ({ ...s, moved: moved.has(s.serial_no) }));
}

/** Plan per SN: lengkapi SKU + lokasi asal dari IB, lalu rangkum per asal + SKU + tujuan seperti moving_save_plan() */
async function resolveSns(rows: MovingLineInput[], jobId: number | null) {
  const found = await rpc<{ serial_no: string; sku: string; location_id: string | null }[]>('moving_sn_check', { p_job_id: jobId, p_serials: rows.map(r => r.serial_no) });
  const ib = new Map(found.map(f => [f.serial_no, f]));
  const lines = new Map<string, MovingLineInput>();
  const unknown: string[] = [];
  const diff: MovingPlanCheck['sn_diff'] = [];
  for (const r of rows) {
    const b = ib.get(r.serial_no!);
    if (!b) unknown.push(r.serial_no!);
    else if ((r.sku && r.sku !== b.sku) || (r.source_location && r.source_location !== b.location_id)) {
      diff.push({ serial_no: r.serial_no!, plan: [r.sku, r.source_location].filter(Boolean).join(' di '), ib: `${b.sku} di ${b.location_id ?? '-'}` });
    }
    const l = { wave: r.wave, source_location: b ? b.location_id : r.source_location, dest_location: r.dest_location, sku: b?.sku ?? (r.sku || 'TANPA SKU'), qty: 1 };
    const same = lines.get(lineKey(l));
    if (same) same.qty += 1; else lines.set(lineKey(l), l);
  }
  return { lines: [...lines.values()], unknown, diff };
}

/** Pratinjau: bandingkan plan dengan IB terbaru. Untuk revisi, box yang sudah dipindah tidak dihitung lagi. */
export async function checkPlan(body: any): Promise<MovingPlanCheck> {
  const input = planLines(body?.lines);
  const jobId = Number(body?.job_id) || null;
  const bySn = isSnPlan(input);
  const sn = bySn ? await resolveSns(input, jobId) : { lines: input, unknown: [], diff: [] };
  const lines = sn.lines;
  const [r, progress] = await Promise.all([
    rpc<{
      snapshot: { as_of_date: string } | null;
      boxes: { location_id: string; sku: string; boxes: number }[];
      locations: { location_id: string; known: boolean; active: boolean; fill: number | null }[];
    }>('moving_plan_check', {
      p_skus: [...new Set(lines.map(l => l.sku))],
      p_locations: [...new Set(lines.flatMap(l => (l.source_location ? [l.source_location, l.dest_location] : [l.dest_location])))],
    }),
    jobId ? rpc<MovingLine[]>('moving_line_progress', { p_job_id: jobId }) : Promise.resolve([] as MovingLine[]),
  ]);
  const doneOf = new Map(progress.map(l => [lineKey(l), l.done]));

  const plan = new Map<string, { source_location: string | null; sku: string; plan: number }>();
  const incoming = new Map<string, number>();
  for (const l of lines) {
    const k = `${l.source_location ?? ''}|${l.sku}`;
    const p = plan.get(k) ?? { source_location: l.source_location, sku: l.sku, plan: 0 };
    p.plan += l.qty;
    plan.set(k, p);
    const rest = Math.max(0, l.qty - (doneOf.get(lineKey(l)) ?? 0));
    incoming.set(l.dest_location, (incoming.get(l.dest_location) ?? 0) + rest);
  }
  const ibAt = new Map<string, number>();
  const ibSku = new Map<string, number>();
  for (const b of r.boxes) {
    ibAt.set(`${b.location_id}|${b.sku}`, b.boxes);
    ibSku.set(b.sku, (ibSku.get(b.sku) ?? 0) + b.boxes);
  }
  const locs = r.locations;
  return {
    ib_as_of_date: r.snapshot?.as_of_date ?? null,
    lines: input.length,
    boxes: lines.reduce((s, l) => s + l.qty, 0),
    unknown_locations: locs.filter(l => !l.known || !l.active).map(l => l.location_id).sort(),
    // plan per SN tidak perlu dicocokkan qty-nya: tiap SN sudah dicek satu per satu
    qty_diff: bySn ? [] : [...plan.values()]
      .map(p => ({ ...p, ib: (p.source_location ? ibAt.get(`${p.source_location}|${p.sku}`) : ibSku.get(p.sku)) ?? 0 }))
      // asal kosong: plan boleh mengambil sebagian stok, jadi hanya kekurangan yang ditampilkan
      .filter(p => (p.source_location ? p.plan !== p.ib : p.plan > p.ib)),
    over_capacity: locs
      .filter(l => incoming.has(l.location_id) && l.fill !== null && l.fill + incoming.get(l.location_id)! > LOCATION_CAPACITY)
      .map(l => ({ location_id: l.location_id, fill: l.fill!, incoming: incoming.get(l.location_id)! }))
      .sort((a, b) => b.fill + b.incoming - a.fill - a.incoming),
    unchecked_locations: locs.filter(l => incoming.has(l.location_id) && l.known && l.fill === null).map(l => l.location_id).sort(),
    unknown_serials: sn.unknown,
    sn_diff: sn.diff,
  };
}

// ---------------------------------------------------------------------------------------------
// Scan
// ---------------------------------------------------------------------------------------------

function serial(v: unknown): string {
  const sn = String(v ?? '').trim();
  if (!sn) throw new MovingError('Serial number kosong.');
  if (sn.length > 80) throw new MovingError('Serial number tidak valid.');
  return sn;
}

export async function scan(jobId: number, body: any, by: string): Promise<MovingScanResponse> {
  const { code: dest, error } = parseLocationCode(body?.dest_location);
  if (!dest) throw new MovingError('Scan lokasi tujuan dulu.');
  if (error) throw new MovingError(error);
  const sn = serial(body?.serial_no);
  const parsed = parseHMSBarcode(sn);
  if (!parsed.isValid) throw new MovingError(parsed.message);
  return rpc('moving_scan', {
    p_job_id: jobId, p_serial: sn, p_dest: dest, p_user: by,
    p_confirm: body?.confirm === true, p_move: body?.move === true, p_note: clean(body?.note, 200),
  });
}

const LOCATION_PAGE_MAX = 1000;

/** Semua box yang di-scan ke satu lokasi di sesi ini, terbaru di atas, termasuk yang di luar plan / tidak ada di IB */
export async function locationScans(jobId: number, p: { dest: string; q: string; offset: number; limit: number }): Promise<MovingLocationScans> {
  const { code: dest, error } = parseLocationCode(p.dest);
  if (error) throw new MovingError(error);
  const raw = p.q.trim().toUpperCase();
  const q = raw.replace(/[^A-Z0-9-]/g, '_').slice(0, 80); // "_" = satu karakter apa saja (ada SN yang berisi "*")
  const from = Number.isInteger(p.offset) && p.offset > 0 ? p.offset : 0;
  const size = Math.min(LOCATION_PAGE_MAX, Number.isInteger(p.limit) && p.limit > 0 ? p.limit : 50);
  const at = <X extends string>(cols: X, opt?: { count: 'exact'; head?: boolean }) =>
    supabaseAdmin.from(T.scan).select(cols, opt).eq('job_id', jobId).eq('dest_location', dest).is('voided_at', null);
  const [total, matched, rows, info] = await Promise.all([
    at('id', { count: 'exact', head: true }),
    q ? at('id', { count: 'exact', head: true }).ilike('serial_no', `%${q}%`) : null,
    (q ? at(SCAN_COLS).ilike('serial_no', `%${q}%`) : at(SCAN_COLS))
      .order('scanned_at', { ascending: false }).order('id', { ascending: false }).range(from, from + size - 1),
    rpc<{ locations: { fill: number | null }[] }>('moving_plan_check', { p_skus: [], p_locations: [dest] }),
  ]);
  const err = total.error || matched?.error || rows.error;
  if (err) throw err;
  return {
    scans: (rows.data || []) as unknown as MovingScan[], total: total.count ?? 0,
    matched: (matched ?? total).count ?? 0, fill: info.locations[0]?.fill ?? null,
  };
}

export async function unscan(jobId: number, scanId: number, by: string): Promise<void> {
  await rpc('moving_unscan', { p_job_id: jobId, p_scan_id: scanId, p_user: by });
}

export const checkSerial = (jobId: number, sn: string) => rpc<MovingCheckResponse>('moving_check', { p_job_id: jobId, p_serial: serial(sn) });

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

export async function exportJob(id: number): Promise<MovingExport> {
  const [{ job, lines }, scans, items, sns] = await Promise.all([
    jobWithLines(id),
    fetchPaged<MovingScan>((f, t) => supabaseAdmin.from(T.scan).select(SCAN_COLS).eq('job_id', id).is('voided_at', null).order('id').range(f, t)),
    fetchPaged<MovingRemaining>((f, t) => supabaseAdmin.from(T.item).select('serial_no, sku, sku_desc, source_location').eq('job_id', id).order('serial_no').range(f, t)),
    planSns(id),
  ]);
  // Belum dipindah: SN yang tersalin saat plan terbit, di asal + SKU yang masih punya sisa qty.
  // Baris tanpa lokasi asal tidak punya daftar SN pasti, sisanya terlihat di sheet Rekap plan.
  const open = new Set(lines.filter(l => l.source_location && remainingQty([l]) > 0).map(l => `${l.source_location}|${l.sku}`));
  const moved = new Set(scans.map(s => s.serial_no));
  // Plan per SN: tepat SN di daftar yang belum di-scan.
  const destOf = new Map(sns.map(s => [s.serial_no, s.line_key.split('|').pop()!]));
  const remaining = items
    .filter(i => !moved.has(i.serial_no) && (job.plan_level === 'SN' ? destOf.has(i.serial_no) : open.has(`${i.source_location}|${i.sku}`)))
    .map(i => (job.plan_level === 'SN' ? { ...i, dest_location: destOf.get(i.serial_no) } : i))
    .sort((a, b) => (a.source_location ?? '').localeCompare(b.source_location ?? '') || a.sku.localeCompare(b.sku) || a.serial_no.localeCompare(b.serial_no));
  return { job, lines, scans, remaining };
}
