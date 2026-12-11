// POST /api/inventory/search { filters, page, pageSize, count } -> { rows, total }
// Pencarian detail Inventory Balance (filter dikerjakan di database). pageSize maks 5000 (export dipanggil per halaman).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { IB_PAGE_MAX, IbError, parseIbFilters, searchIbPage } from '@/lib/ibSearchServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const page = Number(body?.page);
    const pageSize = Number(body?.pageSize);
    if (!Number.isInteger(page) || page < 0 || page > 100000) throw new IbError('Halaman tidak valid.');
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > IB_PAGE_MAX) throw new IbError(`Ukuran halaman 1 - ${IB_PAGE_MAX}.`);
    return NextResponse.json(await searchIbPage(parseIbFilters(body?.filters), page, pageSize, body?.count === true));
  } catch (e) {
    return handleApiError(e, 'Gagal mencari Inventory Balance.');
  }
}
