// POST /api/admin/inventory/snapshots/:id/finalize  jadikan snapshot IB aktif (simpan 3 snapshot terakhir)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { parseId } from '@/lib/dock/api';
import { finalizeSnapshot } from '@/lib/inventoryData';

export async function POST(_request: Request, ctx: RouteContext<'/api/admin/inventory/snapshots/[id]/finalize'>) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    await finalizeSnapshot(id);
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'INVENTORY_SNAPSHOT_FINALIZED', details: { snapshotId: id } }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal mengaktifkan snapshot IB.');
  }
}
