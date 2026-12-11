/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { revokeShareLink } from '@/lib/reports/shareLinks';
import { serverError } from '@/lib/apiError';

// DELETE: cabut link report publik. Hanya Admin / Administrator.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'ID link tidak valid.' }, { status: 400 });

  try {
    const link = await revokeShareLink(id, auth.user.id);
    if (!link) return NextResponse.json({ error: 'Link tidak ditemukan atau sudah dicabut.' }, { status: 404 });
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'REPORT_LINK_REVOKED',
      details: { linkId: link.id, scope: link.scope, po: link.po_number, rit: link.arrival_time, dispatchId: link.dispatch_id, dockArrivalId: link.dock_arrival_id },
    }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return serverError(e, 'Gagal mencabut link.');
  }
}
