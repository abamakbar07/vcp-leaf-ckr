// GET /api/inventory/locations?sku=&customer= -> { rows }  lokasi stok tersedia untuk satu SKU (+ customer; kosong = tanpa customer)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { IbError, ibLocations } from '@/lib/ibSearchServer';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const sku = (sp.get('sku') || '').trim();
    const customer = (sp.get('customer') || '').trim() || null;
    if (!sku || sku.length > 60 || (customer && customer.length > 60)) throw new IbError('SKU / customer tidak valid.');
    return NextResponse.json({ rows: await ibLocations(sku, customer) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat lokasi.');
  }
}
