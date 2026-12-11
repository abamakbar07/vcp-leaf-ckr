// POST /api/admin/orders/existing { pos } -> { rows: [{ po_number, arrival_time }] }  (preview import: PO + RIT yang akan di-update)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { existingOrderKeys, stringList } from '@/lib/ordersData';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const pos = stringList((await readJson(request))?.pos, 'PO', 20000);
    return NextResponse.json({ rows: pos.length ? await existingOrderKeys(pos) : [] });
  } catch (e) {
    return handleApiError(e, 'Gagal cek order yang sudah ada.');
  }
}
