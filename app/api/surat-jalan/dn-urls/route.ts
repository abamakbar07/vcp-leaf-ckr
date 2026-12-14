// POST /api/surat-jalan/dn-urls { dns } -> { files: [{ dn, name, url }] }  URL PDF DN bertanda tangan (10 menit)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { parseDns, signDnDownloads } from '@/lib/tools/orderDnServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ files: await signDnDownloads(parseDns((await readJson(request))?.dns, 50)) });
  } catch (e) {
    return handleApiError(e, 'Gagal menyiapkan PDF DN.');
  }
}
