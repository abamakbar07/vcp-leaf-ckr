// GET /api/scanner/serial?sn=  -> { usage: [{ po_number, arrival_time }] }  PO/RIT tempat SN sudah pernah di-scan
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { reqStr, serialUsage } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ usage: await serialUsage(reqStr(new URL(request.url).searchParams.get('sn'), 'Serial number', 100)) });
  } catch (e) {
    return handleApiError(e, 'Gagal cek serial number.');
  }
}
