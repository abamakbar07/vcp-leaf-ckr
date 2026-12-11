/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { listShareLinks, reportUrl } from '@/lib/reports/shareLinks';
import { serverError } from '@/lib/apiError';

// GET: daftar link report publik untuk halaman Admin (revoke). Hanya Admin / Administrator.
export async function GET(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(request.url).searchParams;
  try {
    const links = await listShareLinks({ q: sp.get('q') || '', includeRevoked: sp.get('status') === 'all', limit: 200 });
    const userIds = Array.from(new Set(links.map(l => l.created_by).filter(Boolean))) as string[];
    const names = new Map<string, string>();
    if (userIds.length > 0) {
      const { data } = await supabaseAdmin.from('app_users').select('id, full_name, user_id').in('id', userIds);
      (data || []).forEach((u: any) => names.set(u.id, u.full_name || u.user_id));
    }
    return NextResponse.json({
      links: links.map(l => ({
        id: l.id, scope: l.scope, po_number: l.po_number, arrival_time: l.arrival_time, dispatch_id: l.dispatch_id, dock_arrival_id: l.dock_arrival_id,
        created_at: l.created_at, created_by: l.created_by ? names.get(l.created_by) || '-' : '-',
        revoked_at: l.revoked_at, view_count: l.view_count, last_viewed_at: l.last_viewed_at,
        url: reportUrl(l.token, request.url),
      })),
    });
  } catch (e: any) {
    return serverError(e, 'Gagal memuat daftar link.');
  }
}
