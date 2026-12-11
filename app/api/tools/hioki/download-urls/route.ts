// POST /api/tools/hioki/download-urls { ids, attachment? } -> { files: [{ id, name, url }] } (URL berlaku 5 menit)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { readJson } from '@/lib/dock/api';
import { HIOKI_MAX_SIGN, hiokiError, parseIds, signDownloads } from '@/lib/tools/hiokiServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const files = await signDownloads(parseIds(body?.ids, HIOKI_MAX_SIGN), body?.attachment === true);
    return NextResponse.json({ files });
  } catch (e) {
    return hiokiError(e, 'Gagal menyiapkan download.');
  }
}
