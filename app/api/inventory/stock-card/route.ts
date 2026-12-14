// GET /api/inventory/stock-card -> { items: [{ id, location, lot_code, stock_box, fum_dates }] }  stok tersedia per Zone + SKU
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { ibStockCard } from '@/lib/ibSearchServer';

export async function GET() {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ items: await ibStockCard() });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data kartu stok.');
  }
}
