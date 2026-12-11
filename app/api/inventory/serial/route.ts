// GET /api/inventory/serial?sn= -> { rows }  baris Inventory Balance aktif untuk satu serial number
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { IbError, ibBySerial } from '@/lib/ibSearchServer';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const sn = (new URL(request.url).searchParams.get('sn') || '').trim();
    if (!sn || sn.length > 100) throw new IbError('Serial number tidak valid.');
    return NextResponse.json({ rows: await ibBySerial(sn) });
  } catch (e) {
    return handleApiError(e, 'Gagal mencari serial number.');
  }
}
