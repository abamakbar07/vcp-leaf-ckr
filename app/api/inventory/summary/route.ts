// GET /api/inventory/summary?delivery=YYYY-MM-DD&limit=<hari> -> { rows }  ringkasan stok per SKU (rpc inventory_summary)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { IbError, ibSummary } from '@/lib/ibSearchServer';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const delivery = sp.get('delivery') || '';
    const limit = Number(sp.get('limit'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(delivery)) throw new IbError('Tanggal pengiriman tidak valid.');
    if (!Number.isInteger(limit) || limit < 1 || limit > 3650) throw new IbError('Batas umur fumigasi tidak valid.');
    return NextResponse.json({ rows: await ibSummary(delivery, limit) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat stok.');
  }
}
