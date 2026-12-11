// GET /api/scanner/po?po=&rit=&wh=  -> { items, logs, status }  item PO, hasil scan per LOT, status grouping / QC
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { poDetails, reqRit, reqStr } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await poDetails(reqStr(sp.get('po'), 'PO'), reqRit(sp.get('rit')), reqStr(sp.get('wh') || 'WH01', 'WHID', 20)));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat detail PO.');
  }
}
