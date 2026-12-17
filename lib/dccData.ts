/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/dccData.ts - SERVER ONLY. Modul DCC (cycle count): master lokasi, siklus, hitungan per lokasi, scan, export.
// Dipanggil dari /api/dcc/* setelah requireApiAuth. Langkah scan memakai RPC Postgres (satu round trip per scan),
// lihat supabase/migrations/20261218_dcc_cycle_count.sql.
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { DCC_DEFAULT_EXCLUDED_GROUPS, defaultLayout } from '@/config/dccLayouts';
import {
  DCC_EXPORT_MAX, accuracyOf, todayWib,
  type DccCountDetail, type DccCycle, type DccDailyRow, type DccExportRow, type DccIbInfo, type DccLocRow,
  type DccMasterLocation, type DccOverview, type DccResult, type DccScanResponse,
} from '@/lib/dcc';

export class DccError extends ApiError {}

const T = {
  loc: 'vcp-op-locations',
  cycle: 'vcp-op-dcc_cycles',
  cl: 'vcp-op-dcc_cycle_locations',
  count: 'vcp-op-dcc_counts',
  item: 'vcp-op-dcc_count_items',
  latest: 'vcp-op-dcc_items_latest',
} as const;

const CHUNK = 200;
const chunks = <X,>(a: X[], n = CHUNK) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Pesan dari RAISE di fungsi DCC ("DCC: ...") aman ditampilkan ke pengguna */
function rpcError(error: any): never {
  const msg = String(error?.message || '');
  const i = msg.indexOf('DCC: ');
  if (i >= 0) throw new DccError(msg.slice(i + 5).trim(), 409);
  throw error;
}

// ---------------------------------------------------------------------------------------------
// IB
// ---------------------------------------------------------------------------------------------

export async function ibInfo(): Promise<DccIbInfo> {
  const [{ data: snap, error: e1 }, { data: setting, error: e2 }] = await Promise.all([
    supabaseAdmin.from('inventory_snapshots').select('id, as_of_date, finalized_at').eq('is_current', true).maybeSingle(),
    supabaseAdmin.from('app_settings').select('value').eq('key', 'dcc_min_snapshot_id').maybeSingle(),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const min = parseInt(setting?.value ?? '0', 10) || 0;
  const id = snap?.id ?? null;
  return {
    snapshot_id: id,
    as_of_date: snap?.as_of_date ?? null,
    finalized_at: snap?.finalized_at ?? null,
    needs_new: id === null || id <= min,
    stale: !snap?.as_of_date || snap.as_of_date < todayWib(),
  };
}

// ---------------------------------------------------------------------------------------------
// Master lokasi
// ---------------------------------------------------------------------------------------------

export async function masterLocations(): Promise<DccMasterLocation[]> {
  return fetchPaged<DccMasterLocation>((f, t) => supabaseAdmin.from(T.loc)
    .select('location_id, warehouse_id, zone_group, zone_id, layout, active, dcc_included, updated_at, updated_by')
    .order('location_id').range(f, t));
}

const clean = (v: unknown, max = 60) => String(v ?? '').trim().slice(0, max);

/** Import master location.xlsx: lokasi baru ditambah (Aktif), lokasi lama hanya diperbarui warehouse/zone (status tidak diubah) */
export async function importLocations(v: unknown, by: string): Promise<{ added: number; updated: number }> {
  if (!Array.isArray(v) || v.length === 0) throw new DccError('Tidak ada baris lokasi.');
  if (v.length > 5000) throw new DccError('Maksimal 5.000 lokasi per import.');
  const seen = new Map<string, { location_id: string; warehouse_id: string | null; zone_group: string; zone_id: string | null }>();
  v.forEach((r: any, i: number) => {
    const location_id = clean(r?.location_id).toUpperCase();
    const zone_group = clean(r?.zone_group).toUpperCase();
    if (!location_id || !zone_group) throw new DccError(`Baris ${i + 2}: Location ID dan Zone Group wajib diisi.`);
    seen.set(location_id, { location_id, zone_group, warehouse_id: clean(r?.warehouse_id) || null, zone_id: clean(r?.zone_id) || null });
  });
  const rows = [...seen.values()];
  const existing = new Set((await masterLocations()).map(l => l.location_id));
  const now = new Date().toISOString();
  const fresh = rows.filter(r => !existing.has(r.location_id)).map(r => ({
    ...r, layout: defaultLayout(r.location_id, r.zone_group), active: true,
    dcc_included: !DCC_DEFAULT_EXCLUDED_GROUPS.includes(r.zone_group), updated_at: now, updated_by: by,
  }));
  const old = rows.filter(r => existing.has(r.location_id)).map(r => ({ ...r, updated_at: now, updated_by: by }));
  for (const c of chunks(fresh, 500)) {
    const { error } = await supabaseAdmin.from(T.loc).insert(c);
    if (error) throw error;
  }
  for (const c of chunks(old, 500)) {
    const { error } = await supabaseAdmin.from(T.loc).upsert(c, { onConflict: 'location_id' });
    if (error) throw error;
  }
  if (fresh.length) await syncOpenCycles(fresh.map(r => r.location_id));
  return { added: fresh.length, updated: old.length };
}

export async function patchLocations(body: any, by: string): Promise<number> {
  const ids: string[] = Array.isArray(body?.location_ids) ? body.location_ids.map((x: unknown) => clean(x).toUpperCase()).filter(Boolean) : [];
  if (ids.length === 0) throw new DccError('Pilih minimal satu lokasi.');
  if (ids.length > 2000) throw new DccError('Terlalu banyak lokasi sekaligus.');
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: by };
  if (typeof body?.active === 'boolean') patch.active = body.active;
  if (typeof body?.dcc_included === 'boolean') patch.dcc_included = body.dcc_included;
  if (typeof body?.layout === 'string') {
    const l = clean(body.layout, 20).toUpperCase();
    if (!/^[A-Z0-9_]+$/.test(l)) throw new DccError('Nama denah hanya huruf/angka.');
    patch.layout = l;
  }
  if (Object.keys(patch).length === 2) throw new DccError('Tidak ada perubahan.');
  for (const c of chunks(ids)) {
    const { error } = await supabaseAdmin.from(T.loc).update(patch).in('location_id', c);
    if (error) throw error;
  }
  if ('active' in patch || 'dcc_included' in patch) await syncOpenCycles(ids);
  return ids.length;
}

/**
 * Samakan isi siklus yang masih berjalan dengan status lokasi:
 * - lokasi Tidak aktif / tidak ikut DCC yang masih Belum -> dikeluarkan dari siklus
 * - lokasi Aktif + ikut DCC dengan zone group siklus -> dimasukkan (status Belum)
 * Lokasi yang sudah Sedang/Selesai tidak diubah, supaya hasil hitung tetap ada.
 */
async function syncOpenCycles(ids: string[]) {
  const { data: cycles, error } = await supabaseAdmin.from(T.cycle).select('id, zone_groups').eq('status', 'OPEN');
  if (error) throw error;
  if (!cycles?.length) return;
  const locs: { location_id: string; zone_group: string; active: boolean; dcc_included: boolean }[] = [];
  for (const c of chunks(ids)) {
    const { data, error: e } = await supabaseAdmin.from(T.loc).select('location_id, zone_group, active, dcc_included').in('location_id', c);
    if (e) throw e;
    locs.push(...(data || []));
  }
  for (const cy of cycles) {
    const eligible = locs.filter(l => l.active && l.dcc_included && (cy.zone_groups as string[]).includes(l.zone_group)).map(l => l.location_id);
    const dropped = locs.filter(l => !(l.active && l.dcc_included)).map(l => l.location_id);
    for (const c of chunks(dropped)) {
      const { error: e } = await supabaseAdmin.from(T.cl).delete().eq('cycle_id', cy.id).eq('status', 'BELUM').in('location_id', c);
      if (e) throw e;
    }
    for (const c of chunks(eligible)) {
      const { error: e } = await supabaseAdmin.from(T.cl)
        .upsert(c.map(location_id => ({ cycle_id: cy.id, location_id })), { onConflict: 'cycle_id,location_id', ignoreDuplicates: true });
      if (e) throw e;
    }
    const { count, error: e } = await supabaseAdmin.from(T.cl).select('location_id', { count: 'exact', head: true }).eq('cycle_id', cy.id);
    if (e) throw e;
    await supabaseAdmin.from(T.cycle).update({ total_locations: count ?? 0 }).eq('id', cy.id);
  }
}

// ---------------------------------------------------------------------------------------------
// Siklus
// ---------------------------------------------------------------------------------------------

export async function listCycles(): Promise<DccCycle[]> {
  const { data, error } = await supabaseAdmin.from(T.cycle).select('*').order('id', { ascending: false }).limit(30);
  if (error) throw error;
  return (data || []) as DccCycle[];
}

export async function createCycle(body: any, by: string): Promise<number> {
  const name = clean(body?.name, 80);
  const groups: string[] = Array.isArray(body?.zone_groups) ? [...new Set<string>(body.zone_groups.map((g: unknown) => clean(g, 20).toUpperCase()).filter(Boolean))] : [];
  if (!name) throw new DccError('Nama siklus wajib diisi.');
  if (groups.length === 0) throw new DccError('Pilih minimal satu gudang (zone group).');

  const { data: open, error: e1 } = await supabaseAdmin.from(T.cycle).select('id, name, zone_groups').eq('status', 'OPEN');
  if (e1) throw e1;
  const clash = (open || []).find(c => (c.zone_groups as string[]).some(g => groups.includes(g)));
  if (clash) throw new DccError(`Gudang ${groups.filter(g => (clash.zone_groups as string[]).includes(g)).join(', ')} masih ada di siklus berjalan "${clash.name}". Tutup siklus itu dulu.`, 409);

  const locs = (await masterLocations()).filter(l => l.active && l.dcc_included && groups.includes(l.zone_group));
  if (locs.length === 0) throw new DccError('Tidak ada lokasi aktif yang ikut DCC di gudang terpilih. Import master lokasi dulu.');

  const { data: cy, error: e2 } = await supabaseAdmin.from(T.cycle)
    .insert({ name, zone_groups: groups, total_locations: locs.length, note: clean(body?.note, 200) || null, started_by: by })
    .select('id').single();
  if (e2) throw e2;
  for (const c of chunks(locs.map(l => l.location_id), 500)) {
    const { error } = await supabaseAdmin.from(T.cl).insert(c.map(location_id => ({ cycle_id: cy.id, location_id })));
    if (error) throw error;
  }
  return cy.id as number;
}

export async function closeCycle(id: number, by: string): Promise<void> {
  const { data, error } = await supabaseAdmin.from(T.cycle).select('status').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new DccError('Siklus tidak ditemukan.', 404);
  if (data.status !== 'OPEN') throw new DccError('Siklus sudah ditutup.', 409);
  // hitungan yang masih terbuka dibatalkan dulu
  const { data: openCounts, error: e1 } = await supabaseAdmin.from(T.count).select('id').eq('cycle_id', id).eq('status', 'OPEN');
  if (e1) throw e1;
  for (const c of openCounts || []) await voidCount(c.id, by, 'Siklus ditutup');
  const { error: e2 } = await supabaseAdmin.from(T.cycle).update({ status: 'CLOSED', closed_at: new Date().toISOString(), closed_by: by }).eq('id', id);
  if (e2) throw e2;
}

export async function planLocations(cycleId: number, body: any): Promise<number> {
  const ids: string[] = Array.isArray(body?.location_ids) ? body.location_ids.map((x: unknown) => clean(x).toUpperCase()).filter(Boolean) : [];
  const date = body?.planned_date === null || body?.planned_date === '' ? null : String(body?.planned_date || '');
  if (ids.length === 0) throw new DccError('Pilih minimal satu lokasi.');
  if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new DccError('Tanggal rencana tidak valid.');
  for (const c of chunks(ids)) {
    const { error } = await supabaseAdmin.from(T.cl).update({ planned_date: date }).eq('cycle_id', cycleId).in('location_id', c);
    if (error) throw error;
  }
  return ids.length;
}

// ---------------------------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------------------------

const COUNT_COLS = 'id, cycle_id, location_id, attempt_no, status, ib_as_of_date, work_date, started_at, closed_at, closed_by, started_by, baseline_boxes, scanned_boxes, n_match, n_beda_lokasi, n_beda_wh, n_tak_dikenal, n_tidak_ditemukan, accuracy';

export async function getOverview(cycleParam: string | null): Promise<DccOverview> {
  const [cycles, ib, master, boxes] = await Promise.all([
    listCycles(),
    ibInfo(),
    masterLocations(),
    fetchPaged<{ location_id: string; boxes: number }>((f, t) => supabaseAdmin.rpc('dcc_ib_location_boxes').range(f, t)),
  ]);
  const wanted = cycleParam ? Number(cycleParam) : NaN;
  const cycle = cycles.find(c => c.id === wanted) || cycles.find(c => c.status === 'OPEN') || cycles[0] || null;
  const boxMap = new Map(boxes.map(b => [b.location_id, Number(b.boxes)]));

  let cl: any[] = [];
  let counts: any[] = [];
  if (cycle) {
    [cl, counts] = await Promise.all([
      fetchPaged((f, t) => supabaseAdmin.from(T.cl).select('location_id, status, latest_count_id, planned_date, done_at, done_by, accuracy').eq('cycle_id', cycle.id).order('location_id').range(f, t)),
      fetchPaged((f, t) => supabaseAdmin.from(T.count).select(COUNT_COLS).eq('cycle_id', cycle.id).neq('status', 'VOID').order('id').range(f, t)),
    ]);
  }
  const clMap = new Map(cl.map(r => [r.location_id, r]));
  const countById = new Map(counts.map(c => [c.id, c]));
  const openByLoc = new Map(counts.filter(c => c.status === 'OPEN').map(c => [c.location_id, c]));
  const attempts = new Map<string, number>();
  counts.forEach(c => attempts.set(c.location_id, (attempts.get(c.location_id) || 0) + 1));

  const known = new Set(master.map(m => m.location_id));
  const masterRows = [
    ...master,
    // lokasi siklus yang (sudah) tidak ada di master tetap ditampilkan
    ...cl.filter(r => !known.has(r.location_id)).map(r => ({ location_id: r.location_id, zone_group: '?', layout: null, active: false, dcc_included: false } as any)),
  ];

  const locations: DccLocRow[] = masterRows.map(m => {
    const c = clMap.get(m.location_id);
    const cnt = c?.status === 'SEDANG' ? openByLoc.get(m.location_id) : c?.latest_count_id ? countById.get(c.latest_count_id) : null;
    return {
      location_id: m.location_id,
      zone_group: m.zone_group,
      layout: m.layout || defaultLayout(m.location_id, m.zone_group),
      active: m.active,
      included: m.dcc_included,
      in_cycle: !!c,
      status: c?.status ?? null,
      planned_date: c?.planned_date ?? null,
      ib_boxes: boxMap.get(m.location_id) || 0,
      accuracy: c?.accuracy !== null && c?.accuracy !== undefined ? Number(c.accuracy) : null,
      done_at: c?.done_at ?? null,
      done_by: c?.done_by ?? null,
      attempts: attempts.get(m.location_id) || 0,
      count_id: cnt?.id ?? null,
      work_date: cnt?.work_date ?? null,
      baseline: cnt?.baseline_boxes ?? null,
      scanned: cnt?.scanned_boxes ?? null,
      n_match: cnt?.n_match ?? null,
      n_beda_lokasi: cnt?.n_beda_lokasi ?? null,
      n_beda_wh: cnt?.n_beda_wh ?? null,
      n_tak_dikenal: cnt?.n_tak_dikenal ?? null,
      n_tidak_ditemukan: cnt?.n_tidak_ditemukan ?? null,
      ib_as_of_date: cnt?.ib_as_of_date ?? null,
    };
  });

  // Ringkasan harian: hitungan Selesai yang menjadi hasil resmi lokasi, per tanggal hitung
  const latestIds = new Set(cl.map(r => r.latest_count_id).filter(Boolean));
  const byDay = new Map<string, any[]>();
  counts.filter(c => c.status === 'CLOSED' && latestIds.has(c.id)).forEach(c => {
    if (!byDay.has(c.work_date)) byDay.set(c.work_date, []);
    byDay.get(c.work_date)!.push(c);
  });
  const daily: DccDailyRow[] = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([work_date, a]) => {
    const sum = (k: string) => a.reduce((s, c) => s + (Number(c[k]) || 0), 0);
    const sel = sum('n_beda_lokasi') + sum('n_beda_wh') + sum('n_tak_dikenal') + sum('n_tidak_ditemukan');
    return {
      work_date, locations: a.length, scanned: sum('scanned_boxes'), baseline: sum('baseline_boxes'),
      n_match: sum('n_match'), n_selisih: sel, accuracy: accuracyOf(sum('n_match'), sel),
      checkers: [...new Set(a.map(c => c.closed_by).filter(Boolean))] as string[],
      ib_dates: [...new Set(a.map(c => c.ib_as_of_date).filter(Boolean))].sort() as string[],
    };
  });

  return { cycles, cycle, ib, locations, daily, today: todayWib() };
}

export async function locationHistory(cycleId: number, locationId: string) {
  const { data, error } = await supabaseAdmin.from(T.count).select(`${COUNT_COLS}, void_reason`)
    .eq('cycle_id', cycleId).eq('location_id', locationId).order('id', { ascending: false });
  if (error) throw error;
  return data || [];
}

// ---------------------------------------------------------------------------------------------
// Hitungan & scan
// ---------------------------------------------------------------------------------------------

export async function startCount(body: any, by: string): Promise<{ count_id: number; resumed: boolean }> {
  const cycleId = Number(body?.cycle_id);
  const loc = clean(body?.location_id).toUpperCase();
  if (!Number.isInteger(cycleId) || cycleId < 1) throw new DccError('Siklus tidak valid.');
  if (!loc) throw new DccError('Lokasi wajib diisi.');
  const { data, error } = await supabaseAdmin.rpc('dcc_start_count', { p_cycle_id: cycleId, p_location_id: loc, p_user: by });
  if (error) rpcError(error);
  return data as { count_id: number; resumed: boolean };
}

export async function getCount(id: number): Promise<DccCountDetail> {
  const { data: c, error } = await supabaseAdmin.from(T.count).select(`${COUNT_COLS}, ib_snapshot_id`).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!c) throw new DccError('Hitungan tidak ditemukan.', 404);
  const cols = 'serial_no, in_baseline, result, sku, lotnum, ib_location_id, ib_zone_group, dup_location_id, scanned_at, scanned_by';
  // Hitung buta: saat masih terbuka hanya SN yang sudah di-scan yang dikirim, bukan daftar baseline
  const items = await fetchPaged((f, t) => {
    let q = supabaseAdmin.from(T.item).select(cols).eq('count_id', id);
    q = c.status === 'OPEN' ? q.not('scanned_at', 'is', null).order('scanned_at', { ascending: false }) : q.neq('result', 'MATCH').order('result').order('serial_no');
    return q.range(f, t);
  });
  return { ...(c as any), accuracy: c.accuracy === null ? null : Number(c.accuracy), items } as DccCountDetail;
}

export async function scan(countId: number, body: any, by: string): Promise<DccScanResponse> {
  const sn = clean(body?.serial_no, 80);
  if (!sn) throw new DccError('Serial number kosong.');
  const { data, error } = await supabaseAdmin.rpc('dcc_scan', { p_count_id: countId, p_serial: sn, p_user: by });
  if (error) rpcError(error);
  return data as DccScanResponse;
}

export async function unscan(countId: number, serial: string): Promise<{ scanned: number }> {
  const sn = clean(serial, 80);
  if (!sn) throw new DccError('Serial number kosong.');
  const { data, error } = await supabaseAdmin.rpc('dcc_unscan', { p_count_id: countId, p_serial: sn });
  if (error) rpcError(error);
  return data as { scanned: number };
}

export async function closeCount(countId: number, by: string) {
  const { data, error } = await supabaseAdmin.rpc('dcc_close_count', { p_count_id: countId, p_user: by });
  if (error) rpcError(error);
  return data as { count_id: number; accuracy: number; tidak_ditemukan: number };
}

export async function voidCount(countId: number, by: string, reason: string) {
  const { error } = await supabaseAdmin.rpc('dcc_void_count', { p_count_id: countId, p_user: by, p_reason: clean(reason, 200) || 'Dibatalkan' });
  if (error) rpcError(error);
}

// ---------------------------------------------------------------------------------------------
// Export detail (Admin)
// ---------------------------------------------------------------------------------------------

const RESULTS: DccResult[] = ['MATCH', 'BEDA_LOKASI', 'BEDA_WH', 'TAK_DIKENAL', 'TIDAK_DITEMUKAN'];

export async function exportRows(sp: URLSearchParams): Promise<DccExportRow[]> {
  const cycleId = Number(sp.get('cycle'));
  if (!Number.isInteger(cycleId) || cycleId < 1) throw new DccError('Pilih siklus.');
  const from = sp.get('from') || '';
  const to = sp.get('to') || '';
  const dateOk = (d: string) => d === '' || /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!dateOk(from) || !dateOk(to)) throw new DccError('Tanggal tidak valid.');
  const groups = (sp.get('zone') || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  const results = (sp.get('results') || '').split(',').map(s => s.trim().toUpperCase()).filter((r): r is DccResult => RESULTS.includes(r as DccResult));
  const location = (sp.get('location') || '').trim().toUpperCase();

  const out: DccExportRow[] = [];
  for (let f = 0; ; f += 1000) {
    let q: any = supabaseAdmin.from(T.latest)
      .select('count_location_id, count_zone_group, work_date, ib_as_of_date, closed_by, serial_no, in_baseline, result, sku, lotnum, qty, ib_location_id, ib_zone_id, ib_zone_group, dup_location_id, scanned_at, scanned_by, reconcile')
      .eq('cycle_id', cycleId);
    if (from) q = q.gte('work_date', from);
    if (to) q = q.lte('work_date', to);
    if (groups.length) q = q.in('count_zone_group', groups);
    if (results.length) q = q.in('result', results);
    if (location) q = q.ilike('count_location_id', `%${location.replace(/[%_]/g, '')}%`);
    const { data, error } = await q.order('count_location_id').order('serial_no').range(f, f + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
    if (out.length >= DCC_EXPORT_MAX) throw new DccError(`Data lebih dari ${DCC_EXPORT_MAX.toLocaleString('id-ID')} baris. Persempit filter.`);
  }
  return out;
}
