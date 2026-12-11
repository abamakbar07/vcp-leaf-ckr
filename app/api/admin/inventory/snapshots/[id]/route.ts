// DELETE /api/admin/inventory/snapshots/:id  buang upload IB setengah jadi (snapshot aktif tidak bisa dihapus)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { parseId } from '@/lib/dock/api';
import { abortSnapshot } from '@/lib/inventoryData';

export async function DELETE(_request: Request, ctx: RouteContext<'/api/admin/inventory/snapshots/[id]'>) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    await abortSnapshot(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal membatalkan upload IB.');
  }
}
