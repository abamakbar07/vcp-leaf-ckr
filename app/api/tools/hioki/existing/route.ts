// POST /api/tools/hioki/existing { serials } -> { rows: [{ serial_device, original_name, size_bytes }] }
// Riwayat upload untuk menandai file yang sudah pernah diupload (opsi "lewati duplikat").
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { readJson } from '@/lib/dock/api';
import { HiokiError, existingKeys, hiokiError } from '@/lib/tools/hiokiServer';

const MAX_SERIALS = 500;

export async function POST(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const raw = (await readJson(request))?.serials;
    if (!Array.isArray(raw)) throw new HiokiError('Daftar serial tidak valid.');
    const serials = Array.from(new Set(raw.map(s => String(s).trim()).filter(s => s && s.length <= 100)));
    if (serials.length > MAX_SERIALS) throw new HiokiError(`Maksimal ${MAX_SERIALS} serial device per pengecekan.`);
    return NextResponse.json({ rows: serials.length ? await existingKeys(serials) : [] });
  } catch (e) {
    return hiokiError(e, 'Gagal cek riwayat upload.');
  }
}
