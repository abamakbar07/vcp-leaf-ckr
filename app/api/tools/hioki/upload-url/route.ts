// POST /api/tools/hioki/upload-url { storage_path, serial_device, batch_id } -> { signedUrl }
// URL upload bertanda tangan per file: browser PUT file langsung ke storage (file .luw bisa besar).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { readJson } from '@/lib/dock/api';
import { hiokiError, signUpload } from '@/lib/tools/hiokiServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    return NextResponse.json(await signUpload(String(body?.storage_path || ''), String(body?.serial_device || '').trim(), String(body?.batch_id || '')));
  } catch (e) {
    return hiokiError(e, 'Gagal menyiapkan upload.');
  }
}
