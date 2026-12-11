// POST /api/orders/item-stats { orders: [{ po_number, arrival_time }] } -> { stats: { "PO___RIT": { lots, ct } } }
import { NextResponse } from 'next/server';
import { REFERENCE_READ_MODULES, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { itemStats, OrderError } from '@/lib/ordersData';

const MAX_PAIRS = 1000;

export async function POST(request: Request) {
  const auth = await requireApiAuth(REFERENCE_READ_MODULES);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const raw = (await readJson(request))?.orders;
    if (!Array.isArray(raw)) throw new OrderError('Daftar order tidak valid.');
    if (raw.length > MAX_PAIRS) throw new OrderError(`Maksimal ${MAX_PAIRS} order per permintaan.`);
    const pairs = raw.map((o: { po_number?: unknown; arrival_time?: unknown }) => ({ po_number: String(o?.po_number ?? ''), arrival_time: String(o?.arrival_time ?? '') }))
      .filter(o => o.po_number && o.arrival_time && o.po_number.length <= 60 && o.arrival_time.length <= 8);
    return NextResponse.json({ stats: pairs.length ? await itemStats(pairs) : {} });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat ringkasan item order.');
  }
}
