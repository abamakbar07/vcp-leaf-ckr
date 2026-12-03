/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/reports/shareLinks.ts - SERVER ONLY. Token link report publik ("vcp-op-report_share_links").
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { REPORT_PATH_PREFIX } from '@/config/reportShare';

const TABLE = 'vcp-op-report_share_links';

export type ShareScope = 'order' | 'dispatch' | 'dock';
export type ShareTarget =
  | { scope: 'order'; po: string; arrivalTime: string }
  | { scope: 'dispatch'; dispatchId: number }
  | { scope: 'dock'; arrivalId: number };

export interface ShareLink {
  id: string; token: string; scope: ShareScope;
  po_number: string | null; arrival_time: string | null; dispatch_id: number | null; dock_arrival_id: number | null;
  created_by: string | null; created_at: string; revoked_at: string | null;
  view_count: number; last_viewed_at: string | null;
}

/** 32 byte acak (256 bit) -> base64url 43 karakter. Tidak bisa ditebak / di-enumerate. */
export const newToken = () => randomBytes(32).toString('base64url');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function baseUrl(requestUrl?: string): string {
  const env = process.env.APP_BASE_URL?.trim();
  if (env) return env.replace(/\/+$/, '');
  if (requestUrl) return new URL(requestUrl).origin;
  return 'http://localhost:3000';
}

export const reportUrl = (token: string, requestUrl?: string) => `${baseUrl(requestUrl)}${REPORT_PATH_PREFIX}${token}`;

function activeQuery(t: ShareTarget) {
  const q = supabaseAdmin.from(TABLE).select('*').is('revoked_at', null).eq('scope', t.scope);
  if (t.scope === 'order') return q.eq('po_number', t.po).eq('arrival_time', t.arrivalTime);
  if (t.scope === 'dock') return q.eq('dock_arrival_id', t.arrivalId);
  return q.eq('dispatch_id', t.dispatchId);
}

export async function findActiveLink(t: ShareTarget): Promise<ShareLink | null> {
  const { data, error } = await activeQuery(t).maybeSingle();
  if (error) throw error;
  return (data as ShareLink) || null;
}

/** Pakai link aktif yang sudah ada; kalau belum ada, buat baru. Aman terhadap klik ganda (unique index). */
export async function getOrCreateShareLink(t: ShareTarget, userId: string | null): Promise<{ link: ShareLink; created: boolean }> {
  const existing = await findActiveLink(t);
  if (existing) return { link: existing, created: false };

  const row = t.scope === 'order'
    ? { scope: 'order', po_number: t.po, arrival_time: t.arrivalTime }
    : t.scope === 'dock'
      ? { scope: 'dock', dock_arrival_id: t.arrivalId }
      : { scope: 'dispatch', dispatch_id: t.dispatchId };
  const { data, error } = await supabaseAdmin.from(TABLE).insert({ ...row, token: newToken(), created_by: userId }).select('*').single();
  if (error) {
    if ((error as any).code === '23505') { // request lain baru saja membuat link untuk target yang sama
      const again = await findActiveLink(t);
      if (again) return { link: again, created: false };
    }
    throw error;
  }
  return { link: data as ShareLink, created: true };
}

export async function resolveToken(token: string): Promise<ShareLink | null> {
  if (!TOKEN_RE.test(token)) return null;
  const { data, error } = await supabaseAdmin.from(TABLE).select('*').eq('token', token).is('revoked_at', null).maybeSingle();
  if (error) throw error;
  return (data as ShareLink) || null;
}

export async function recordView(link: ShareLink) {
  await supabaseAdmin.from(TABLE)
    .update({ view_count: (link.view_count || 0) + 1, last_viewed_at: new Date().toISOString() })
    .eq('id', link.id);
}

export async function revokeShareLink(id: string, userId: string): Promise<ShareLink | null> {
  const { data, error } = await supabaseAdmin.from(TABLE)
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq('id', id).is('revoked_at', null).select('*').maybeSingle();
  if (error) throw error;
  return (data as ShareLink) || null;
}

export async function listShareLinks(opts: { q?: string; includeRevoked?: boolean; limit?: number }) {
  let q: any = supabaseAdmin.from(TABLE).select('*').order('created_at', { ascending: false }).limit(opts.limit ?? 100);
  if (!opts.includeRevoked) q = q.is('revoked_at', null);
  const term = opts.q?.trim().replace(/[%,()]/g, '');
  if (term) q = /^\d+$/.test(term) ? q.or(`po_number.ilike.%${term}%,dispatch_id.eq.${term},dock_arrival_id.eq.${term}`) : q.ilike('po_number', `%${term}%`);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as ShareLink[];
}

// ---- bulk (export Excel) ----
const orderKey = (po: string, rit: string) => `${po}|${rit}`;

/**
 * Pastikan target-target ini punya link aktif. Mengembalikan map key -> token
 * (key order = "po|arrival_time", key dispatch = String(dispatch_id)).
 */
export async function ensureLinksBulk(
  orders: { po: string; arrivalTime: string }[], dispatchIds: number[], userId: string | null,
): Promise<{ orders: Map<string, string>; dispatches: Map<string, string> }> {
  const orderTokens = new Map<string, string>();
  const dispatchTokens = new Map<string, string>();

  const loadExisting = async () => {
    const pos = Array.from(new Set(orders.map(o => o.po)));
    for (let i = 0; i < pos.length; i += 100) {
      const { data, error } = await supabaseAdmin.from(TABLE).select('po_number, arrival_time, token')
        .eq('scope', 'order').is('revoked_at', null).in('po_number', pos.slice(i, i + 100));
      if (error) throw error;
      (data || []).forEach((r: any) => orderTokens.set(orderKey(r.po_number, r.arrival_time), r.token));
    }
    for (let i = 0; i < dispatchIds.length; i += 200) {
      const { data, error } = await supabaseAdmin.from(TABLE).select('dispatch_id, token')
        .eq('scope', 'dispatch').is('revoked_at', null).in('dispatch_id', dispatchIds.slice(i, i + 200));
      if (error) throw error;
      (data || []).forEach((r: any) => dispatchTokens.set(String(r.dispatch_id), r.token));
    }
  };

  await loadExisting();
  const missing = [
    ...orders.filter(o => !orderTokens.has(orderKey(o.po, o.arrivalTime)))
      .map(o => ({ scope: 'order', po_number: o.po, arrival_time: o.arrivalTime, dispatch_id: null })),
    ...dispatchIds.filter(id => !dispatchTokens.has(String(id)))
      .map(id => ({ scope: 'dispatch', po_number: null, arrival_time: null, dispatch_id: id })),
  ];
  if (missing.length === 0) return { orders: orderTokens, dispatches: dispatchTokens };

  const { error } = await supabaseAdmin.from(TABLE).insert(missing.map(m => ({ ...m, token: newToken(), created_by: userId })));
  if (error && (error as any).code !== '23505') throw error;
  if (error) {
    // Bentrok dengan generate manual yang bersamaan: buat satu per satu
    for (const m of missing) {
      const t: ShareTarget = m.scope === 'order'
        ? { scope: 'order', po: m.po_number as string, arrivalTime: m.arrival_time as string }
        : { scope: 'dispatch', dispatchId: m.dispatch_id as number };
      await getOrCreateShareLink(t, userId);
    }
  }
  await loadExisting();
  return { orders: orderTokens, dispatches: dispatchTokens };
}

/** Pastikan kedatangan dock ini punya link aktif. Mengembalikan map arrivalId -> token. */
export async function ensureDockLinks(arrivalIds: number[], userId: string | null): Promise<Map<number, string>> {
  const tokens = new Map<number, string>();
  const ids = Array.from(new Set(arrivalIds));
  if (ids.length === 0) return tokens;
  const load = async () => {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabaseAdmin.from(TABLE).select('dock_arrival_id, token')
        .eq('scope', 'dock').is('revoked_at', null).in('dock_arrival_id', ids.slice(i, i + 200));
      if (error) throw error;
      (data || []).forEach((r: any) => tokens.set(Number(r.dock_arrival_id), r.token));
    }
  };
  await load();
  for (const id of ids.filter(x => !tokens.has(x))) {
    const { link } = await getOrCreateShareLink({ scope: 'dock', arrivalId: id }, userId);
    tokens.set(id, link.token);
  }
  return tokens;
}
