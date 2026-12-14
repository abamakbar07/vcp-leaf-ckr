// POST /api/tools/order-dn { dn, file_name, size_bytes, email_sent, email_subject }  catat PDF DN setelah upload (modul admin)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { registerDnFile } from '@/lib/tools/orderDnServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    await registerDnFile(await readJson(request), auth.user.full_name || auth.user.user_id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal mencatat PDF DN.');
  }
}
