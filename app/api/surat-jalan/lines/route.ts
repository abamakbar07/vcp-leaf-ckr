// GET /api/surat-jalan/lines?po=&rit= -> { lines }  semua box hasil scan Monitoring untuk satu PO + RIT
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { OutboundError, sjLines } from '@/lib/outboundData';

const req = (v: string | null, label: string) => {
  const s = (v || '').trim();
  if (!s || s.length > 60) throw new OutboundError(`${label} tidak valid.`);
  return s;
};

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json({ lines: await sjLines(req(sp.get('po'), 'PO'), req(sp.get('rit'), 'RIT')) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat isi surat jalan.');
  }
}
