// GET  /api/scanner/dispatch?wh=&date=&rit=  -> { session }  sesi dispatch armada untuk WH + tanggal + RIT (null kalau belum ada)
// POST /api/scanner/dispatch { wh, date, rit, rit_number, vehicle_number, container_number, photos } -> { session }
//      buat sesi (+ link order) atau update sesi yang ada; URL foto harus di folder dispatch_<wh>_<date>_<rit>
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { getDispatch, reqDate, reqRit, reqStr, saveDispatch } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json({ session: await getDispatch(reqStr(sp.get('wh') || 'WH01', 'WHID', 20), reqDate(sp.get('date')), reqRit(sp.get('rit'))) });
  } catch (e) {
    return handleApiError(e, 'Gagal cek data dispatch.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ session: await saveDispatch(await readJson(request), auth.user.full_name || auth.user.user_id) });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan dispatch.');
  }
}
