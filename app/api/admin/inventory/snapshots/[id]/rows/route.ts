// POST /api/admin/inventory/snapshots/:id/rows { rows } (maks 1000)  tambah baris IB ke snapshot yang belum aktif
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { parseId, readJson } from '@/lib/dock/api';
import { appendSnapshotRows } from '@/lib/inventoryData';

export async function POST(request: Request, ctx: RouteContext<'/api/admin/inventory/snapshots/[id]/rows'>) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    return NextResponse.json({ inserted: await appendSnapshotRows(id, (await readJson(request))?.rows) });
  } catch (e) {
    return handleApiError(e, 'Gagal mengunggah baris IB.');
  }
}
