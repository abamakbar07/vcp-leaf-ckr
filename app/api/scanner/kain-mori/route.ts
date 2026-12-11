// GET /api/scanner/kain-mori?po=&rit= -> { kainMori }  nomor kain mori default KM-<WH>-<urutan PO hari itu>
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { defaultKainMori, reqRit, reqStr } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json({ kainMori: await defaultKainMori(reqStr(sp.get('po'), 'PO'), reqRit(sp.get('rit'))) });
  } catch (e) {
    return handleApiError(e, 'Gagal menghitung nomor kain mori.');
  }
}
