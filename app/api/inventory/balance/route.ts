// POST /api/inventory/balance { lots } -> { rows }  baris IB aktif per LOT (cache cek fumigasi di Scanner / Picking)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { BALANCE_MAX_LOTS, balanceForLots } from '@/lib/inventoryData';
import { stringList } from '@/lib/ordersData';

export async function POST(request: Request) {
  const auth = await requireApiAuth(['operational', 'admin']);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const lots = stringList((await readJson(request))?.lots, 'LOT', BALANCE_MAX_LOTS);
    return NextResponse.json({ rows: lots.length ? await balanceForLots(lots) : [] });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat Inventory Balance.');
  }
}
