// GET /api/inbound/serial?sn=&exclude=<asnId> -> { other: { asn_id, header } | null }
// Dokumen inbound lain tempat SN ini sudah tercatat (peringatan sebelum scan disimpan)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { parseId } from '@/lib/dock/api';
import { inboundErrorResponse, serialInOtherDoc } from '@/lib/inboundData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  const sn = (sp.get('sn') || '').trim();
  const exclude = parseId(sp.get('exclude') || '');
  if (!sn || sn.length > 100 || !exclude) return NextResponse.json({ error: 'Parameter tidak valid.' }, { status: 400 });
  try {
    return NextResponse.json({ other: await serialInOtherDoc(sn, exclude) });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal cek serial number.');
  }
}
