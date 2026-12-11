// GET  /api/scanner/monitoring?po=&rit=  -> { rows }  data monitoring staging (serrico + kain mori)
// POST /api/scanner/monitoring { po, rit, total_box, serrico_trap_qty, nomor_kain_mori, photos }  simpan bertahap
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { monitoringRows, reqRit, reqStr, saveMonitoring } from '@/lib/scannerData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json({ rows: await monitoringRows(reqStr(sp.get('po'), 'PO'), reqRit(sp.get('rit'))) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data monitoring.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    await saveMonitoring(await readJson(request), auth.user.full_name || auth.user.user_id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan monitoring.');
  }
}
