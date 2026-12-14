/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/orderDnServer.ts - SERVER ONLY. PDF DN (bucket order-dn) + link DN ke order, lewat service role.
// Upload & sinkron link: /api/tools/order-dn/* (modul admin). Baca untuk Surat Jalan: /api/surat-jalan/dn* (operational).
import 'server-only';
import { ApiError } from '@/lib/apiError';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import {
  DN_BUCKET, DN_FILES_TABLE, DN_LINKS_TABLE, DN_MAX_BYTES, dnStoragePath, isValidDn, normEta,
  type DnLinkGroup, type SjDn,
} from '@/lib/tools/orderDn';

export class DnError extends ApiError {}

const SIGNED_URL_TTL_S = 600;
const MAX_DNS = 500;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CATS = new Set(['HMS', 'PMID']);

const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const isoOrNull = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Daftar nomor DN unik dan valid, maksimal `max` */
export function parseDns(v: unknown, max = MAX_DNS): string[] {
  if (!Array.isArray(v)) throw new DnError('Daftar DN tidak valid.');
  const dns = Array.from(new Set(v.map(s => String(s ?? '').trim()).filter(isValidDn)));
  if (dns.length > max) throw new DnError(`Maksimal ${max} DN per permintaan.`);
  return dns;
}

/** PDF DN yang sudah tersimpan di server + tanggal email asalnya (email lebih baru boleh menimpa) */
export async function existingDns(dns: string[]): Promise<{ dn: string; sent: string | null }[]> {
  const out: { dn: string; sent: string | null }[] = [];
  for (const c of chunk(dns, 100)) {
    const { data, error } = await db.from(DN_FILES_TABLE).select('dn_number, email_sent_at').in('dn_number', c);
    if (error) throw error;
    (data || []).forEach(r => out.push({ dn: r.dn_number, sent: r.email_sent_at }));
  }
  return out;
}

/** URL upload bertanda tangan: browser PUT PDF langsung ke storage (tidak lewat server Next) */
export async function signDnUpload(dn: string, size: number) {
  if (!isValidDn(dn)) throw new DnError('Nomor DN tidak valid.');
  if (!Number.isSafeInteger(size) || size <= 0 || size > DN_MAX_BYTES) throw new DnError('Ukuran PDF tidak valid (maks 20 MB).');
  const path = dnStoragePath(dn);
  const { data, error } = await db.storage.from(DN_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw error || new Error('createSignedUploadUrl gagal');
  return { signedUrl: data.signedUrl, path };
}

/** Catat PDF DN yang sudah terupload (upsert per nomor DN). uploaded_by dari sesi login. */
export async function registerDnFile(body: any, uploadedBy: string) {
  const dn = String(body?.dn || '').trim();
  const fileName = String(body?.file_name || '');
  const size = Number(body?.size_bytes);
  if (!isValidDn(dn)) throw new DnError('Nomor DN tidak valid.');
  if (!/\.pdf$/i.test(fileName) || fileName.length > 255) throw new DnError('Hanya file PDF yang diterima.');
  if (!Number.isSafeInteger(size) || size <= 0 || size > DN_MAX_BYTES) throw new DnError('Ukuran PDF tidak valid.');
  const row = {
    dn_number: dn, file_name: fileName, storage_path: dnStoragePath(dn), size_bytes: size,
    email_sent_at: isoOrNull(body?.email_sent),
    email_subject: typeof body?.email_subject === 'string' ? body.email_subject.slice(0, 500) : null,
    uploaded_by: uploadedBy, updated_at: new Date().toISOString(),
  };
  const { error } = await db.from(DN_FILES_TABLE).upsert([row], { onConflict: 'dn_number' });
  if (error) throw error;
}

/** Validasi payload sinkron link dari tool Order Email */
export function parseLinkGroups(v: unknown): DnLinkGroup[] {
  if (!Array.isArray(v) || v.length === 0) throw new DnError('Tidak ada data order untuk disinkron.');
  if (v.length > 200) throw new DnError('Maksimal 200 tanggal kirim per sinkron.');
  return v.map((g: any) => {
    const category = String(g?.category || '').toUpperCase();
    const send_date = String(g?.send_date || '');
    if (!CATS.has(category) || !DATE_RE.test(send_date)) throw new DnError('Kategori / tanggal kirim tidak valid.');
    if (!Array.isArray(g?.rows) || g.rows.length > 2000) throw new DnError('Baris order tidak valid.');
    const seen = new Set<string>();
    const rows: DnLinkGroup['rows'] = [];
    g.rows.forEach((r: any) => {
      const po = String(r?.po || '').trim();
      const dn = String(r?.dn || '').trim();
      if (!po || po.length > 200 || !isValidDn(dn)) return;
      const eta = normEta(r?.eta);
      const k = `${po}|${eta}|${dn}`;
      if (seen.has(k)) return;
      seen.add(k);
      rows.push({ po, eta, dn });
    });
    return { category, send_date, email_sent: isoOrNull(g?.email_sent), rows };
  });
}

/** Ganti link DN per (tanggal kirim, kategori) dengan isi versi email terbaru. Mengembalikan jumlah link. */
export async function syncDnLinks(groups: DnLinkGroup[], by: string): Promise<number> {
  let total = 0;
  for (const g of groups) {
    const { error: dErr } = await db.from(DN_LINKS_TABLE).delete().eq('arrival_date', g.send_date).eq('category', g.category);
    if (dErr) throw dErr;
    if (!g.rows.length) continue;
    const now = new Date().toISOString();
    for (const c of chunk(g.rows, 500)) {
      const { error } = await db.from(DN_LINKS_TABLE).insert(c.map(r => ({
        arrival_date: g.send_date, category: g.category, po_number: r.po, eta: r.eta, dn_number: r.dn,
        email_sent_at: g.email_sent, synced_by: by, updated_at: now,
      })));
      if (error) throw error;
    }
    total += g.rows.length;
  }
  return total;
}

/** DN untuk satu order (tanggal + PO). DN dengan ETA = RIT order ditandai match dan diurutkan di atas. */
export async function sjDnFor(date: string, po: string, rit: string): Promise<SjDn[]> {
  const { data, error } = await db.from(DN_LINKS_TABLE).select('dn_number, eta, category')
    .eq('arrival_date', date).eq('po_number', po).order('eta').order('dn_number');
  if (error) throw error;
  const links = data || [];
  if (!links.length) return [];
  const dns = Array.from(new Set(links.map(l => l.dn_number)));
  const { data: files, error: fErr } = await db.from(DN_FILES_TABLE).select('dn_number, file_name').in('dn_number', dns);
  if (fErr) throw fErr;
  const fileOf = new Map((files || []).map(f => [f.dn_number, f.file_name as string]));
  const want = normEta(rit);
  const byDn = new Map<string, SjDn>();
  links.forEach(l => {
    const match = l.eta === want;
    const prev = byDn.get(l.dn_number);
    if (prev && (prev.match || !match)) return;
    byDn.set(l.dn_number, {
      dn: l.dn_number, eta: l.eta, category: l.category, match,
      hasFile: fileOf.has(l.dn_number), fileName: fileOf.get(l.dn_number) || null,
    });
  });
  return Array.from(byDn.values()).sort((a, b) => Number(b.match) - Number(a.match) || a.eta.localeCompare(b.eta) || a.dn.localeCompare(b.dn));
}

/** URL download bertanda tangan (10 menit) untuk PDF DN */
export async function signDnDownloads(dns: string[]) {
  if (!dns.length) return [];
  const { data, error } = await db.from(DN_FILES_TABLE).select('dn_number, file_name, storage_path').in('dn_number', dns);
  if (error) throw error;
  const rows = data || [];
  if (!rows.length) return [];
  const { data: signed, error: sErr } = await db.storage.from(DN_BUCKET).createSignedUrls(rows.map(r => r.storage_path), SIGNED_URL_TTL_S);
  if (sErr) throw sErr;
  const byPath = new Map((signed || []).map(s => [s.path, s.signedUrl]));
  return rows.map(r => ({ dn: r.dn_number as string, name: r.file_name as string, url: byPath.get(r.storage_path) || null }));
}
