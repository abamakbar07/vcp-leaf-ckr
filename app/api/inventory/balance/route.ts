// POST /api/inventory/balance { lots, picked? } -> { rows, picked? }  baris IB aktif per LOT (cache cek fumigasi di Scanner / Picking)
//   picked: true -> ikut kirim SN yang sudah di-picking setelah IB di-upload (acuan FFFO)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { BALANCE_MAX_LOTS, balanceForLots, pickedSerialsSinceSnapshot } from '@/lib/inventoryData';
import { stringList } from '@/lib/ordersData';

export async function POST(request: Request) {
  const auth = await requireApiAuth(['operational', 'admin']);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const lots = stringList(body?.lots, 'LOT', BALANCE_MAX_LOTS);
    const rows = lots.length ? await balanceForLots(lots) : [];
    if (body?.picked !== true) return NextResponse.json({ rows });
    return NextResponse.json({ rows, picked: await pickedSerialsSinceSnapshot(lots) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat Inventory Balance.');
  }
}
