// POST /api/tools/order-dn/upload-url { dn, size_bytes } -> { signedUrl, path }
// URL upload bertanda tangan per PDF DN: browser PUT file langsung ke storage (bucket privat order-dn).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { signDnUpload } from '@/lib/tools/orderDnServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    return NextResponse.json(await signDnUpload(String(body?.dn || '').trim(), Number(body?.size_bytes)));
  } catch (e) {
    return handleApiError(e, 'Gagal menyiapkan upload PDF DN.');
  }
}
