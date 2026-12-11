// PUT /api/scanner/picking/manual { wh, date, lot, qty_ct, eligible_ct, fum_flag }  picking manual (tanpa scan) per LOT
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { saveManualPick } from '@/lib/scannerData';

export async function PUT(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    await saveManualPick(await readJson(request), auth.user.full_name || auth.user.user_id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan picking manual.');
  }
}
