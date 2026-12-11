// PUT /api/scanner/po-status { po, rit, wh, field: 'grouping'|'qc', next }  centang / batalkan status (oleh user yang login)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { setPoStatus } from '@/lib/scannerData';

export async function PUT(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json(await setPoStatus(await readJson(request), auth.user.full_name || auth.user.user_id));
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan status.');
  }
}
