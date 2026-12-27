// POST /api/admin/orders/delete-preview { groups: [{ rit, pos }] } -> { orders, scans }  jumlah yang akan terhapus (hanya menghitung)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { countOrderGroups, parseOrderGroups } from '@/lib/ordersData';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json(await countOrderGroups(parseOrderGroups((await readJson(request))?.groups)));
  } catch (e) {
    return handleApiError(e, 'Gagal menghitung data yang akan dihapus.');
  }
}
