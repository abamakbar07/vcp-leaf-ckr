// GET /api/inventory/snapshot -> { snapshot }  meta Inventory Balance yang sedang aktif (null kalau belum ada)
import { NextResponse } from 'next/server';
import { REFERENCE_READ_MODULES, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { currentSnapshot } from '@/lib/inventoryData';

export async function GET() {
  const auth = await requireApiAuth(REFERENCE_READ_MODULES);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ snapshot: await currentSnapshot() });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat status Inventory Balance.');
  }
}
