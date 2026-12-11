/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/hiokiServer.ts - SERVER ONLY. Akses tabel hioki_uploads & bucket hioki-uploads lewat service role.
// Dipanggil hanya dari /api/tools/hioki/* setelah requireApiAuth('hioki').
import 'server-only';
import { NextResponse } from 'next/server';
import { serverError } from '@/lib/apiError';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { fetchPaged } from '@/lib/db';
import { HIOKI_BATCH_RE, HIOKI_BUCKET, HIOKI_TABLE, isValidHiokiPath, type HiokiRow } from '@/lib/tools/hioki';

export const HIOKI_MAX_IDS = 1000;
export const HIOKI_MAX_SIGN = 200;
const SIGNED_URL_TTL_S = 300;

export class HiokiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function hiokiError(e: unknown, fallback: string) {
  if (e instanceof HiokiError) return NextResponse.json({ error: e.message }, { status: e.status });
  return serverError(e, fallback);
}

/** Nama yang dicatat sebagai uploader / collector: dari sesi login, bukan input browser */
export const actorName = (u: { full_name: string; user_id: string }) => u.full_name || u.user_id;

const isoOrNull = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Daftar id angka positif unik, maksimal `max` */
export function parseIds(v: unknown, max = HIOKI_MAX_IDS): number[] {
  if (!Array.isArray(v)) throw new HiokiError('Daftar file tidak valid.');
  const ids = Array.from(new Set(v.map(Number).filter(n => Number.isInteger(n) && n > 0)));
  if (ids.length === 0) throw new HiokiError('Pilih minimal 1 file.');
  if (ids.length > max) throw new HiokiError(`Maksimal ${max} file per permintaan.`);
  return ids;
}

const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

export async function listUploads(opts: { from: string | null; to: string | null; status: string }): Promise<HiokiRow[]> {
  return fetchPaged<HiokiRow>((f, t) => {
    let q: any = supabaseAdmin.from(HIOKI_TABLE).select('*');
    if (opts.from) q = q.gte('batch_at', opts.from);
    if (opts.to) q = q.lt('batch_at', opts.to);
    if (opts.status === 'pending') q = q.is('collected_at', null);
    if (opts.status === 'collected') q = q.not('collected_at', 'is', null);
    return q.order('batch_at', { ascending: false }).order('id', { ascending: false }).range(f, t);
  });
}

/** Riwayat upload (serial, nama, ukuran) untuk deteksi file yang sudah pernah diupload */
export async function existingKeys(serials: string[]) {
  const out: { serial_device: string; original_name: string; size_bytes: number }[] = [];
  for (const c of chunk(serials, 100)) {
    out.push(...await fetchPaged<any>((f, t) =>
      supabaseAdmin.from(HIOKI_TABLE).select('serial_device, original_name, size_bytes').in('serial_device', c).order('id').range(f, t)));
  }
  return out;
}

/** URL upload bertanda tangan untuk satu file (browser upload langsung ke storage, tidak lewat server Next) */
export async function signUpload(path: string, serial: string, batchId: string) {
  if (!HIOKI_BATCH_RE.test(batchId) || !isValidHiokiPath(path, serial, batchId)) throw new HiokiError('Path file tidak valid.');
  const { data, error } = await supabaseAdmin.storage.from(HIOKI_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw error || new Error('createSignedUploadUrl gagal');
  return { signedUrl: data.signedUrl };
}

/** Catat file yang sudah terupload. uploaded_by diambil dari sesi, bukan dari input browser. */
export async function registerUpload(body: any, uploadedBy: string) {
  const batchId = String(body?.batch_id || '');
  const serial = String(body?.serial_device || '').trim();
  const originalName = String(body?.original_name || '');
  const path = String(body?.storage_path || '');
  const size = Number(body?.size_bytes);
  const batchAt = isoOrNull(body?.batch_at);
  if (!HIOKI_BATCH_RE.test(batchId) || !batchAt) throw new HiokiError('Batch upload tidak valid.');
  if (!serial || serial.length > 100) throw new HiokiError('Serial device tidak valid.');
  if (!/\.luw$/i.test(originalName) || originalName.length > 255) throw new HiokiError('Hanya file .luw yang diterima.');
  if (!isValidHiokiPath(path, serial, batchId)) throw new HiokiError('Path file tidak valid.');
  if (!Number.isSafeInteger(size) || size < 0) throw new HiokiError('Ukuran file tidak valid.');

  const row = {
    batch_id: batchId, batch_at: batchAt, serial_device: serial, original_name: originalName,
    stored_name: path.split('/')[1], storage_path: path, size_bytes: size,
    file_modified_at: isoOrNull(body?.file_modified_at),
    source_path: typeof body?.source_path === 'string' ? body.source_path.slice(0, 1000) : null,
    uploaded_by: uploadedBy,
  };
  const { error } = await supabaseAdmin.from(HIOKI_TABLE).insert([row]);
  if (!error || (error as any).code === '23505') return; // 23505 = percobaan ulang, baris sudah ada
  await supabaseAdmin.storage.from(HIOKI_BUCKET).remove([path]); // jangan tinggalkan file tanpa catatan
  throw error;
}

/** URL download bertanda tangan (berlaku 5 menit) untuk file yang dipilih */
export async function signDownloads(ids: number[], asAttachment: boolean) {
  const { data, error } = await supabaseAdmin.from(HIOKI_TABLE).select('id, storage_path, stored_name').in('id', ids);
  if (error) throw error;
  const rows = data || [];
  if (rows.length === 0) return [];
  const { data: signed, error: sErr } = await supabaseAdmin.storage.from(HIOKI_BUCKET)
    .createSignedUrls(rows.map(r => r.storage_path), SIGNED_URL_TTL_S, asAttachment ? { download: true } : undefined);
  if (sErr) throw sErr;
  const byPath = new Map((signed || []).map(s => [s.path, s.signedUrl]));
  return rows.map(r => ({ id: r.id, name: r.stored_name, url: byPath.get(r.storage_path) || null }));
}

export async function setCollected(ids: number[], collected: boolean, by: string) {
  for (const c of chunk(ids, 100)) {
    const { error } = await supabaseAdmin.from(HIOKI_TABLE)
      .update({ collected_at: collected ? new Date().toISOString() : null, collected_by: collected ? by : null }).in('id', c);
    if (error) throw error;
  }
}

/** Hapus file di storage + barisnya. Mengembalikan jumlah yang dihapus. */
export async function removeUploads(ids: number[]): Promise<number> {
  let removed = 0;
  for (const c of chunk(ids, 100)) {
    const { data, error } = await supabaseAdmin.from(HIOKI_TABLE).select('id, storage_path').in('id', c);
    if (error) throw error;
    const rows = data || [];
    if (rows.length === 0) continue;
    const { error: sErr } = await supabaseAdmin.storage.from(HIOKI_BUCKET).remove(rows.map(r => r.storage_path));
    if (sErr) throw sErr;
    const { error: dErr } = await supabaseAdmin.from(HIOKI_TABLE).delete().in('id', rows.map(r => r.id));
    if (dErr) throw dErr;
    removed += rows.length;
  }
  return removed;
}
