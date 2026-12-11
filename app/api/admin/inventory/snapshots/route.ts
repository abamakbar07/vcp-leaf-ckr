// GET  /api/admin/inventory/snapshots  -> { snapshots }  5 snapshot IB terakhir yang sudah aktif
// POST /api/admin/inventory/snapshots { as_of_date, source_file, row_count } -> { id }  mulai upload IB (uploaded_by dari sesi)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { createSnapshot, recentSnapshots } from '@/lib/inventoryData';

export async function GET() {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ snapshots: await recentSnapshots() });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat riwayat IB.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ id: await createSnapshot(await readJson(request), auth.user.full_name || auth.user.user_id) });
  } catch (e) {
    return handleApiError(e, 'Gagal membuat snapshot IB.');
  }
}
