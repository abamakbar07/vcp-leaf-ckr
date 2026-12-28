/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/dock/data.ts - SERVER ONLY. Akses data Timeslot Loading Dock lewat service role.
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  DOCK_ACTIONS, DOCK_MATCH_WINDOW_DAYS, OPEN_STATUSES, addDays, dayDiff, missingGatePhotos, wibDate,
  DOCK_PHOTO_FOLDER, DRIVER_LINK_CLOSED, type Chamber, type Direction, type DockAction, type Material, type PhotoSource,
} from '@/config/dockTimeslot';
import { autoMatch, suggestPlans } from './match';
import type { PlanInput, RegistrationInput } from './validate';
import { randomBytes } from 'node:crypto';
import type {
  ArrivalDetail, ArrivalItem, DockArrival, DriverArrivalView, DockPhoto, DockPlan, PlanItem, PlanMatchStatus,
} from './types';

export const T_PLANS = 'vcp-op-dock_plans';
export const T_ARRIVALS = 'vcp-op-dock_arrivals';
export const T_PHOTOS = 'vcp-op-dock_photos';
const PHOTO_COLS = 'id, arrival_id, category, url, taken_at, uploaded_by_name, source';

const W = DOCK_MATCH_WINDOW_DAYS;
const EVIDENCE_BUCKET = 'staging-evidence';
const OPEN_LIST = `(${OPEN_STATUSES.join(',')})`;

const db = () => supabaseAdmin;
const fail = (error: any) => { if (error) throw error; };

/** Ambil semua baris (lewati batas 1000 baris Supabase) */
async function all<R>(build: (from: number, to: number) => any): Promise<R[]> {
  const out: R[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    fail(error);
    out.push(...((data || []) as R[]));
    if (!data || data.length < 1000) return out;
  }
}

const chunks = <X,>(arr: X[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

// ---------------------------------------------------------------------------------------------------
// Bahan pencocokan plan
// ---------------------------------------------------------------------------------------------------
async function plansBetween(from: string, to: string): Promise<DockPlan[]> {
  return all<DockPlan>((f, t) => db().from(T_PLANS).select('*').gte('plan_date', from).lte('plan_date', to)
    .order('plan_date').order('slot_time', { nullsFirst: false }).order('id').range(f, t));
}

async function plansByIds(ids: number[]): Promise<DockPlan[]> {
  const out: DockPlan[] = [];
  for (const c of chunks(Array.from(new Set(ids)), 200)) {
    const { data, error } = await db().from(T_PLANS).select('*').in('id', c);
    fail(error);
    out.push(...((data || []) as DockPlan[]));
  }
  return out;
}

/** plan_id -> kedatangan aktif (bukan CANCELLED) yang terhubung */
async function activeLinks(planIds: number[]): Promise<Map<number, DockArrival>> {
  const map = new Map<number, DockArrival>();
  for (const c of chunks(Array.from(new Set(planIds)), 200)) {
    const { data, error } = await db().from(T_ARRIVALS).select('*').in('plan_id', c).neq('status', 'CANCELLED');
    fail(error);
    (data || []).forEach((a: any) => map.set(a.plan_id, a as DockArrival));
  }
  return map;
}

async function photoIndex(arrivalIds: number[]): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>();
  for (const c of chunks(arrivalIds, 200)) {
    const rows = await all<{ arrival_id: number; category: string }>((f, t) =>
      db().from(T_PHOTOS).select('arrival_id, category').in('arrival_id', c).order('id').range(f, t));
    rows.forEach(r => map.set(r.arrival_id, [...(map.get(r.arrival_id) || []), r.category]));
  }
  return map;
}

/** Lengkapi kedatangan dengan plan terhubung, foto, & saran plan */
async function enrich(arrivals: DockArrival[]): Promise<ArrivalItem[]> {
  if (arrivals.length === 0) return [];
  const dates = arrivals.map(a => a.arrival_date).sort();
  const candidates = await plansBetween(addDays(dates[0], -W), addDays(dates[dates.length - 1], W));
  const linkedIds = arrivals.map(a => a.plan_id).filter((x): x is number => !!x);
  const known = new Map(candidates.map(p => [p.id, p] as const));
  const missing = linkedIds.filter(id => !known.has(id));
  if (missing.length) (await plansByIds(missing)).forEach(p => known.set(p.id, p));

  const taken = new Set((await activeLinks(candidates.map(p => p.id))).keys());
  const photos = await photoIndex(arrivals.map(a => a.id));

  return arrivals.map(a => {
    const plan = a.plan_id ? known.get(a.plan_id) || null : null;
    const cats = photos.get(a.id) || [];
    const open = a.status !== 'CANCELLED' && a.status !== 'DEPARTED';
    return {
      ...a,
      plan,
      planDayDiff: plan ? dayDiff(a.arrival_date, plan.plan_date) : null,
      photoCount: cats.length,
      photoCategories: Array.from(new Set(cats)),
      gateMissing: missingGatePhotos(!!a.container_no, cats).map(c => c.key),
      suggestions: open ? suggestPlans(a, candidates, taken) : [],
    };
  });
}

// ---------------------------------------------------------------------------------------------------
// Registrasi kedatangan (publik)
// ---------------------------------------------------------------------------------------------------
export async function createArrival(v: RegistrationInput): Promise<{ arrival: DockArrival; existing: boolean }> {
  const date = wibDate();

  // Idempoten: plat sama, hari sama, masih terbuka -> kembalikan registrasi yang sama
  const { data: dup, error: dupErr } = await db().from(T_ARRIVALS).select('*')
    .eq('arrival_date', date).eq('vehicle_no', v.vehicle_no).in('status', OPEN_STATUSES)
    .order('id', { ascending: false }).limit(1).maybeSingle();
  fail(dupErr);
  if (dup) return { arrival: dup as DockArrival, existing: true };

  const prefix = `D${date.slice(5, 7)}${date.slice(8, 10)}`;

  // Nomor = nomor tertinggi tanggal ini + 1. Bentrok: registrasi lain baru saja mengambil nomor itu, atau (selama migration
  // 20261227_dock_queue_per_date belum dijalankan) tanggal yang sama tahun lalu sudah memakainya -> maju ke nomor berikutnya.
  for (let attempt = 0, seq = 0; attempt < 30; attempt++) {
    const { data: top, error: topErr } = await db().from(T_ARRIVALS).select('queue_no')
      .eq('arrival_date', date).order('queue_no', { ascending: false }).limit(1).maybeSingle();
    fail(topErr);
    seq = Math.max(seq, Number(top?.queue_no.split('-')[1]) || 0) + 1;
    const { data, error } = await db().from(T_ARRIVALS)
      .insert({ ...v, queue_no: `${prefix}-${String(seq).padStart(3, '0')}`, arrival_date: date })
      .select('*').single();
    if (!error) {
      const arrival = await tryAutoLink(data as DockArrival);
      return { arrival, existing: false };
    }
    if ((error as any).code !== '23505') throw error; // bentrok nomor antrian -> coba nomor berikutnya
  }
  throw new DockError('Gagal membuat nomor antrian, coba lagi.', 503);
}

/** Hubungkan otomatis ke plan kalau no. kontainer / DN cocok persis & tidak ambigu */
async function tryAutoLink(a: DockArrival): Promise<DockArrival> {
  if (a.plan_id || (!a.container_no && !a.dn_no)) return a;
  const candidates = await plansBetween(addDays(a.arrival_date, -W), addDays(a.arrival_date, W));
  if (candidates.length === 0) return a;
  const taken = new Set((await activeLinks(candidates.map(p => p.id))).keys());
  const plan = autoMatch(a, candidates, taken);
  if (!plan) return a;
  const { data, error } = await db().from(T_ARRIVALS).update({ ...planCopy(a, plan), updated_at: new Date().toISOString() })
    .eq('id', a.id).is('plan_id', null).select('*').maybeSingle();
  if (error) return a; // mis. plan baru saja diambil kedatangan lain (unique index) -> biarkan manual
  return (data as DockArrival) || a;
}

/**
 * Field yang disalin dari plan saat di-link: hanya yang masih kosong, atau yang nilainya masih sama dengan
 * plan lama (berarti dulu tersalin dari plan lama, bukan diisi manual) supaya ganti plan ikut memperbarui arahan.
 */
function planCopy(a: Partial<DockArrival>, p: DockPlan, prev: DockPlan | null = null) {
  const pick = <K extends 'chamber' | 'dock_no' | 'trip_no' | 'container_no' | 'dn_no'>(k: K) => {
    const cur = a[k];
    const fromPrev = prev && cur !== null && cur !== undefined && cur !== '' && cur === (prev[k] || null);
    return (!cur || fromPrev ? p[k] || cur || null : cur) as DockArrival[K];
  };
  return {
    plan_id: p.id,
    chamber: pick('chamber'),
    dock_no: pick('dock_no'),
    trip_no: pick('trip_no'),
    container_no: pick('container_no'),
    dn_no: pick('dn_no'),
  };
}

// ---------------------------------------------------------------------------------------------------
// Daftar & detail kedatangan
// ---------------------------------------------------------------------------------------------------
/** Kedatangan tanggal `date` + yang masih terbuka dari 7 hari sebelumnya (lewat tengah malam tetap tampil) */
export async function listArrivals(date: string): Promise<ArrivalItem[]> {
  const since = addDays(date, -7);
  const rows = await all<DockArrival>((f, t) => db().from(T_ARRIVALS).select('*')
    .or(`arrival_date.eq.${date},and(arrival_date.gte.${since},arrival_date.lt.${date},status.in.${OPEN_LIST})`)
    .order('arrival_date').order('id').range(f, t));
  return enrich(rows);
}

/** Semua kedatangan dalam rentang tanggal (view detail Admin) */
export async function listArrivalsRange(from: string, to: string): Promise<ArrivalItem[]> {
  const rows = await all<DockArrival>((f, t) => db().from(T_ARRIVALS).select('*')
    .gte('arrival_date', from).lte('arrival_date', to)
    .order('arrival_date').order('id').range(f, t));
  return enrich(rows);
}

export async function getArrivalRow(id: number): Promise<DockArrival | null> {
  const { data, error } = await db().from(T_ARRIVALS).select('*').eq('id', id).maybeSingle();
  fail(error);
  return (data as DockArrival) || null;
}

export async function listPhotos(arrivalId: number): Promise<DockPhoto[]> {
  const { data, error } = await db().from(T_PHOTOS)
    .select(PHOTO_COLS)
    .eq('arrival_id', arrivalId).order('taken_at').order('id');
  fail(error);
  return (data || []) as DockPhoto[];
}

export async function getArrivalDetail(id: number): Promise<ArrivalDetail | null> {
  const row = await getArrivalRow(id);
  if (!row) return null;
  const [item] = await enrich([row]);
  return { ...item, photos: await listPhotos(id) };
}

// ---------------------------------------------------------------------------------------------------
// Update kedatangan (Security / Checker / Admin)
// ---------------------------------------------------------------------------------------------------
export interface ArrivalPatch {
  container_no?: string | null; seal_no?: string | null; dn_no?: string | null; trip_no?: number | null;
  chamber?: Chamber | null; dock_no?: string | null;
  vendor_name?: string; vehicle_no?: string; driver_name?: string; driver_phone?: string;
  direction?: Direction; material?: Material;
  /** number = hubungkan ke plan, null = lepas */
  plan_id?: number | null;
  /** total koli bongkar/muat, null = kosongkan */
  total_koli?: number | null;
}

export class DockError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const ACTION_TS: Record<DockAction, string> = {
  gate_check: 'gate_checked_at', dock: 'docked_at', start: 'process_started_at',
  finish: 'process_done_at', depart: 'departed_at', cancel: 'cancelled_at',
};

export async function updateArrival(id: number, patch: ArrivalPatch, action: DockAction | null, actorName: string): Promise<DockArrival> {
  const current = await getArrivalRow(id);
  if (!current) throw new DockError('Data kedatangan tidak ditemukan.', 404);

  const now = new Date().toISOString();
  const upd: Record<string, any> = { ...patch };
  delete upd.plan_id;
  delete upd.total_koli;
  if (patch.total_koli !== undefined && patch.total_koli !== (current.total_koli ?? null)) {
    Object.assign(upd, koliFields(patch.total_koli, actorName));
  }

  if (patch.plan_id !== undefined) {
    if (patch.plan_id === null) {
      upd.plan_id = null; // chamber/dock dibiarkan: security mungkin sudah mengarahkan driver
    } else {
      const [plan] = await plansByIds([patch.plan_id]);
      if (!plan) throw new DockError('Plan tidak ditemukan.', 404);
      const other = (await activeLinks([plan.id])).get(plan.id);
      if (other && other.id !== id) throw new DockError(`Plan ini sudah terhubung ke antrian ${other.queue_no} (${other.vehicle_no}).`, 409);
      const [prev] = current.plan_id && current.plan_id !== plan.id ? await plansByIds([current.plan_id]) : [null];
      Object.assign(upd, planCopy({ ...current, ...patch }, plan, prev || null));
    }
  }

  if (action) {
    const def = DOCK_ACTIONS[action];
    if (!(def.from as readonly string[]).includes(current.status)) {
      throw new DockError(`Aksi tidak bisa dilakukan dari status ${current.status}.`, 409);
    }
    if (action === 'gate_check') {
      const photos = await listPhotos(id);
      const hasContainer = !!(patch.container_no !== undefined ? patch.container_no : current.container_no);
      const missing = missingGatePhotos(hasContainer, photos.map(p => p.category));
      if (missing.length) throw new DockError(`Foto gate belum lengkap: ${missing.map(m => m.label).join(', ')}.`, 422);
      upd.gate_checked_by = actorName;
    }
    upd.status = def.to;
    upd[ACTION_TS[action]] = now;
  }

  if (Object.keys(upd).length === 0) return current;
  upd.updated_at = now;

  const { data, error } = await db().from(T_ARRIVALS).update(upd).eq('id', id).select('*').single();
  if (error) {
    if ((error as any).code === '23505') throw new DockError('Plan ini sudah terhubung ke kedatangan lain.', 409);
    throw error;
  }
  let row = data as DockArrival;
  // Kontainer / DN baru diisi security -> coba hubungkan otomatis
  if (!row.plan_id && patch.plan_id === undefined && (patch.container_no || patch.dn_no)) row = await tryAutoLink(row);
  return row;
}

/** Kolom yang diubah saat total koli diisi / dikoreksi */
function koliFields(n: number | null, by: string) {
  return { total_koli: n, total_koli_at: n === null ? null : new Date().toISOString(), total_koli_by: n === null ? null : by };
}

export async function addPhoto(
  arrivalId: number, category: string, url: string, user: { id: string | null; name: string }, source: PhotoSource = 'STAFF',
): Promise<DockPhoto> {
  const { data, error } = await db().from(T_PHOTOS)
    .insert({ arrival_id: arrivalId, category, url, uploaded_by: user.id, uploaded_by_name: user.name, taken_at: takenAtFromUrl(url), source })
    .select(PHOTO_COLS).single();
  fail(error);
  await db().from(T_ARRIVALS).update({ updated_at: new Date().toISOString() }).eq('id', arrivalId);
  return data as DockPhoto;
}

/** Nama file foto: <prefix>_<epoch ms>.jpg (lihat lib/storage.ts) */
function takenAtFromUrl(url: string): string {
  const m = url.match(/_(\d{13})\.jpg(?:\?|$)/);
  return m ? new Date(Number(m[1])).toISOString() : new Date().toISOString();
}

export async function deletePhoto(arrivalId: number, photoId: number): Promise<DockPhoto | null> {
  const { data, error } = await db().from(T_PHOTOS).delete().eq('id', photoId).eq('arrival_id', arrivalId)
    .select(PHOTO_COLS).maybeSingle();
  fail(error);
  return (data as DockPhoto) || null;
}

// ---------------------------------------------------------------------------------------------------
// Link evidence driver / kerani (publik, token acak per kedatangan)
// ---------------------------------------------------------------------------------------------------
const DRIVER_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

/** Pakai token yang ada, atau buat baru (regenerate = token lama langsung tidak berlaku) */
export async function ensureDriverToken(id: number, regenerate = false): Promise<DockArrival> {
  const current = await getArrivalRow(id);
  if (!current) throw new DockError('Data kedatangan tidak ditemukan.', 404);
  if (current.driver_token && !regenerate) return current;
  if (DRIVER_LINK_CLOSED.includes(current.status)) throw new DockError('Kedatangan sudah selesai / batal, link tidak bisa dibuat.', 409);
  const now = new Date().toISOString();
  const { data, error } = await db().from(T_ARRIVALS)
    .update({ driver_token: randomBytes(24).toString('base64url'), driver_token_created_at: now, updated_at: now })
    .eq('id', id).select('*').single();
  fail(error);
  return data as DockArrival;
}

export async function arrivalByDriverToken(token: string): Promise<DockArrival | null> {
  if (!DRIVER_TOKEN_RE.test(token)) return null;
  const { data, error } = await db().from(T_ARRIVALS).select('*').eq('driver_token', token).maybeSingle();
  fail(error);
  return (data as DockArrival) || null;
}

export async function driverView(a: DockArrival): Promise<DriverArrivalView> {
  const photos = await listPhotos(a.id);
  return {
    queue_no: a.queue_no, arrival_date: a.arrival_date, vendor_name: a.vendor_name, direction: a.direction,
    material: a.material, vehicle_no: a.vehicle_no, driver_name: a.driver_name, container_no: a.container_no,
    chamber: a.chamber, dock_no: a.dock_no, status: a.status, total_koli: a.total_koli ?? null,
    open: !DRIVER_LINK_CLOSED.includes(a.status),
    photos: photos.map(({ id, category, url, taken_at, source }) => ({ id, category, url, taken_at, source })),
  };
}

/** Upload foto dari link driver: simpan ke storage pakai service role (driver tidak login) */
export async function uploadDriverPhoto(arrivalId: number, category: string, body: ArrayBuffer): Promise<string> {
  const safeCat = category.replace(/[^A-Z0-9_]/gi, '_');
  const path = `${DOCK_PHOTO_FOLDER(arrivalId)}/${safeCat}_${Date.now()}.jpg`;
  const { error } = await db().storage.from(EVIDENCE_BUCKET).upload(path, body, { contentType: 'image/jpeg' });
  fail(error);
  return db().storage.from(EVIDENCE_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Total koli diisi driver / kerani lewat link evidence */
export async function setDriverKoli(a: DockArrival, n: number | null): Promise<DockArrival> {
  if (n === (a.total_koli ?? null)) return a;
  const { data, error } = await db().from(T_ARRIVALS)
    .update({ ...koliFields(n, `Driver: ${a.driver_name}`), updated_at: new Date().toISOString() })
    .eq('id', a.id).select('*').single();
  fail(error);
  return data as DockArrival;
}

/** Hapus foto yang diupload driver sendiri (foto staff tidak bisa dihapus dari link publik) */
export async function deleteDriverPhoto(arrivalId: number, photoId: number): Promise<DockPhoto | null> {
  const { data, error } = await db().from(T_PHOTOS).delete()
    .eq('id', photoId).eq('arrival_id', arrivalId).eq('source', 'DRIVER')
    .select(PHOTO_COLS).maybeSingle();
  fail(error);
  return (data as DockPhoto) || null;
}

// ---------------------------------------------------------------------------------------------------
// Planning (Admin)
// ---------------------------------------------------------------------------------------------------
function planStatus(p: DockPlan, arrival: DockArrival | undefined, today: string): Pick<PlanItem, 'matchStatus' | 'arrival' | 'arrivalDayDiff'> {
  if (arrival) {
    return {
      matchStatus: 'ARRIVED',
      arrival: { id: arrival.id, queue_no: arrival.queue_no, arrival_date: arrival.arrival_date, vehicle_no: arrival.vehicle_no, status: arrival.status },
      arrivalDayDiff: dayDiff(arrival.arrival_date, p.plan_date),
    };
  }
  const status: PlanMatchStatus = dayDiff(today, p.plan_date) > W ? 'NO_SHOW' : 'PENDING';
  return { matchStatus: status, arrival: null, arrivalDayDiff: null };
}

async function toPlanItems(plans: DockPlan[]): Promise<PlanItem[]> {
  const links = await activeLinks(plans.map(p => p.id));
  const today = wibDate();
  return plans.map(p => ({ ...p, ...planStatus(p, links.get(p.id), today) }));
}

export async function listPlans(from: string, to: string): Promise<PlanItem[]> {
  return toPlanItems(await plansBetween(from, to));
}

/** Cari plan tanpa batas tanggal (no. kontainer / DN / vendor) untuk link manual di luar jendela */
export async function searchPlans(q: string): Promise<PlanItem[]> {
  const term = q.trim().toUpperCase().replace(/[%,()*]/g, '');
  if (term.length < 3) return [];
  const { data, error } = await db().from(T_PLANS).select('*')
    .or(`container_no.ilike.%${term}%,dn_no.ilike.%${term}%,vendor_name.ilike.%${term}%`)
    .order('plan_date', { ascending: false }).limit(30);
  fail(error);
  return toPlanItems((data || []) as DockPlan[]);
}

/** Kedatangan yang belum terhubung ke plan, dalam rentang [from - W, to + W] */
export async function listUnlinkedArrivals(from: string, to: string): Promise<ArrivalItem[]> {
  const rows = await all<DockArrival>((f, t) => db().from(T_ARRIVALS).select('*')
    .is('plan_id', null).neq('status', 'CANCELLED')
    .gte('arrival_date', addDays(from, -W)).lte('arrival_date', addDays(to, W))
    .order('arrival_date').order('id').range(f, t));
  return enrich(rows);
}

export async function upsertPlans(rows: PlanInput[], userId: string): Promise<number> {
  // Baris kembar di file yang sama -> pakai yang terakhir (cegah error "ON CONFLICT ... cannot affect row a second time")
  const uniq = new Map<string, PlanInput>();
  rows.forEach(r => uniq.set(`${r.plan_date}|${r.container_no}|${r.dn_no}|${r.trip_no}`, r));
  const list = Array.from(uniq.values());
  const now = new Date().toISOString();
  for (const c of chunks(list, 500)) {
    const { error } = await db().from(T_PLANS)
      .upsert(c.map(r => ({ ...r, created_by: userId, updated_at: now })), { onConflict: 'plan_date,container_no,dn_no,trip_no' });
    fail(error);
  }
  return list.length;
}

export async function updatePlan(id: number, v: PlanInput): Promise<DockPlan> {
  const { data, error } = await db().from(T_PLANS).update({ ...v, updated_at: new Date().toISOString() }).eq('id', id).select('*').maybeSingle();
  if (error) {
    if ((error as any).code === '23505') throw new DockError('Plan dengan tanggal + kontainer + DN + trip yang sama sudah ada.', 409);
    throw error;
  }
  if (!data) throw new DockError('Plan tidak ditemukan.', 404);
  return data as DockPlan;
}

export async function deletePlan(id: number): Promise<boolean> {
  const { data, error } = await db().from(T_PLANS).delete().eq('id', id).select('id').maybeSingle();
  fail(error);
  return !!data;
}

// ---------------------------------------------------------------------------------------------------
// Rekap harian (Admin): kedatangan + semua foto + plan tidak datang
// ---------------------------------------------------------------------------------------------------
export interface RecapArrival extends ArrivalItem { photos: DockPhoto[] }

export async function loadDayRecap(date: string): Promise<{ arrivals: RecapArrival[]; notArrived: PlanItem[] }> {
  const rows = await all<DockArrival>((f, t) => db().from(T_ARRIVALS).select('*')
    .eq('arrival_date', date).neq('status', 'CANCELLED').order('id').range(f, t));
  const items = await enrich(rows);

  const photos = new Map<number, DockPhoto[]>();
  for (const c of chunks(rows.map(r => r.id), 200)) {
    const list = await all<DockPhoto>((f, t) => db().from(T_PHOTOS)
      .select(PHOTO_COLS).in('arrival_id', c).order('taken_at').order('id').range(f, t));
    list.forEach(p => photos.set(p.arrival_id, [...(photos.get(p.arrival_id) || []), p]));
  }

  const notArrived = (await listPlans(date, date)).filter(p => p.matchStatus !== 'ARRIVED');
  return { arrivals: items.map(a => ({ ...a, photos: photos.get(a.id) || [] })), notArrived };
}
