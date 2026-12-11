// GET /api/surat-jalan/dispatch?id= -> { dispatch: { vehicle_number, rit_number } | null }  data armada untuk header SJ
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { parseId } from '@/lib/dock/api';
import { sjDispatch } from '@/lib/outboundData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId(new URL(request.url).searchParams.get('id') || '');
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    return NextResponse.json({ dispatch: await sjDispatch(id) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data armada.');
  }
}
