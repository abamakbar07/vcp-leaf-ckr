// GET /api/surat-jalan/dn?date=YYYY-MM-DD&po=&rit= -> { dns }  DN dari email order untuk PO di tanggal itu
// (DN dengan ETA = RIT ditandai match). Sumber: tool Order Email (vcp-op-order_dn_links / _files).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { reqDate } from '@/lib/outboundData';
import { DnError, sjDnFor } from '@/lib/tools/orderDnServer';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const po = (sp.get('po') || '').trim();
    const rit = (sp.get('rit') || '').trim();
    if (!po || po.length > 200 || rit.length > 20) throw new DnError('PO / RIT tidak valid.');
    return NextResponse.json({ dns: await sjDnFor(reqDate(sp.get('date')), po, rit) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat DN.');
  }
}
