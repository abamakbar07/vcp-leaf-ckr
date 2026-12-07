// POST /api/dock/arrivals/:id/driver-link  { regenerate?: boolean }
// Security / Admin membuat link evidence untuk driver / kerani (dibuka lewat QR, tanpa login).
import { NextResponse } from 'next/server';
import { DRIVER_LINK_PATH } from '@/config/dockTimeslot';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { ensureDriverToken } from '@/lib/dock/data';
import { errorResponse, parseId, readJson } from '@/lib/dock/api';
import { baseUrl } from '@/lib/reports/shareLinks';

export async function POST(request: Request, ctx: RouteContext<'/api/dock/arrivals/[id]/driver-link'>) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  const body = await readJson(request);
  const regenerate = body?.regenerate === true;

  try {
    const arrival = await ensureDriverToken(id, regenerate);
    if (regenerate) {
      await logAuditEvent({
        actorUserId: auth.user.user_id, eventType: 'DOCK_DRIVER_LINK_REGENERATED',
        details: { arrivalId: id, queueNo: arrival.queue_no },
      }).catch(() => undefined);
    }
    return NextResponse.json({
      url: `${baseUrl(request.url)}${DRIVER_LINK_PATH}${arrival.driver_token}`,
      created_at: arrival.driver_token_created_at,
    });
  } catch (e) {
    return errorResponse(e, 'Gagal membuat link driver.');
  }
}
