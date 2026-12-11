// GET  /api/scanner/picking?wh=&date=  -> { items, logs, manual }  target & hasil picking per WH + tanggal order
// POST /api/scanner/picking { wh, date, scan, fum } -> { duplicate, sqlMissing }  simpan 1 scan picking
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { insertPick, pickingData, reqDate, reqStr } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json(await pickingData(reqStr(sp.get('wh'), 'WHID', 20), reqDate(sp.get('date'))));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data picking.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json(await insertPick(await readJson(request), auth.user.full_name || auth.user.user_id));
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan scan picking.');
  }
}
