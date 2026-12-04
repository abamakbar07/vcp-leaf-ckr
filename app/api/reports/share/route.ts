/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { MIN_EVIDENCE_PHOTOS } from '@/config/reportShare';
import { findActiveLink, getOrCreateShareLink, reportUrl } from '@/lib/reports/shareLinks';
import { resolveTarget, type TargetInput } from '@/lib/reports/shareTarget';
import { buildShareMessage } from '@/lib/reports/shareMessage';

// Report dock dibuat Security (tanpa akses dashboard) -> cek modul 'dock'; scope lain tetap 'dashboard'
const moduleFor = (scope: unknown) => (scope === 'dock' ? 'dock' : 'dashboard') as 'dock' | 'dashboard';

const notEligibleMsg = `Belum bisa generate report: upload minimal ${MIN_EVIDENCE_PHOTOS} foto evidence dulu.`;

// GET: status tombol "Generate Report" (aktif / tidak + link yang sudah ada). Semua role yang login.
export async function GET(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams) as TargetInput;
  const auth = await requireApiAuth(moduleFor(params.scope));
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const r = await resolveTarget(params);
    if (!r.ok) return NextResponse.json({ eligible: false, photoCount: 0, reason: r.error, code: r.reason ?? null }, { status: r.status === 400 ? 400 : 200 });
    const link = await findActiveLink(r.target);
    return NextResponse.json({
      eligible: r.report.eligible, photoCount: r.report.photoCount,
      reason: r.report.eligible ? null : notEligibleMsg,
      url: link ? reportUrl(link.token, request.url) : null,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Gagal cek status report.' }, { status: 500 });
  }
}

// POST: buat link (atau pakai yang sudah ada) + susun pesan WhatsApp. Semua role yang login.
export async function POST(request: Request) {
  let body: TargetInput;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Body JSON tidak valid.' }, { status: 400 }); }

  const auth = await requireApiAuth(moduleFor(body?.scope));
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const r = await resolveTarget(body);
    if (!r.ok) return NextResponse.json({ error: r.error, code: r.reason ?? null }, { status: r.status });
    if (!r.report.eligible) return NextResponse.json({ error: notEligibleMsg, code: 'NO_EVIDENCE' }, { status: 422 });

    const { link, created } = await getOrCreateShareLink(r.target, auth.user.id);
    const url = reportUrl(link.token, request.url);
    const { text, waUrl } = buildShareMessage(r.report, url);

    if (created) {
      await logAuditEvent({
        actorUserId: auth.user.user_id, eventType: 'REPORT_LINK_CREATED',
        details: { linkId: link.id, ...r.target },
      }).catch(() => undefined);
    }
    return NextResponse.json({ url, message: text, waUrl, created });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Gagal membuat link report.' }, { status: 500 });
  }
}
