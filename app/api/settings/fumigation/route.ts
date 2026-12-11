// GET /api/settings/fumigation -> { days }  batas umur fumigasi (hari)
// PUT /api/settings/fumigation { days }     ubah batas (Admin; updated_by dari sesi)
import { NextResponse } from 'next/server';
import { logAuditEvent, REFERENCE_READ_MODULES, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { fumigationLimit, saveFumigationLimit } from '@/lib/inventoryData';

export async function GET() {
  const auth = await requireApiAuth(REFERENCE_READ_MODULES);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ days: await fumigationLimit() });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat batas fumigasi.');
  }
}

export async function PUT(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const days = await saveFumigationLimit((await readJson(request))?.days, auth.user.full_name || auth.user.user_id);
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'FUMIGATION_LIMIT_CHANGED', details: { days } }).catch(() => undefined);
    return NextResponse.json({ days });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan batas fumigasi.');
  }
}
