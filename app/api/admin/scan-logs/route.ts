// POST /api/admin/scan-logs { pos: string[] (maks 100), after, until?, limit (maks 5000) } -> { rows, until, total? }
// Export scan log per halaman (respons dibatasi supaya tetap di bawah batas ukuran respons serverless).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { OrderError, scanLogsPage, stringList } from '@/lib/ordersData';

const SCAN_LOG_PAGE_MAX = 5000;

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    // Halaman admin versi lama masih mengirim offset: minta muat ulang daripada mengirim data yang salah
    if (body?.offset !== undefined) throw new OrderError('Aplikasi sudah diperbarui. Muat ulang halaman lalu export lagi.');
    const pos = stringList(body?.pos, 'PO', 100);
    const after = Number(body?.after ?? 0);
    const until = body?.until === undefined || body?.until === null ? null : Number(body.until);
    const limit = Number(body?.limit ?? SCAN_LOG_PAGE_MAX);
    if (!Number.isInteger(after) || after < 0 || (until !== null && (!Number.isInteger(until) || until < 0))) throw new OrderError('Batas halaman tidak valid.');
    if (!Number.isInteger(limit) || limit < 1 || limit > SCAN_LOG_PAGE_MAX) throw new OrderError(`Limit 1 - ${SCAN_LOG_PAGE_MAX}.`);
    if (pos.length === 0) throw new OrderError('Daftar PO kosong.');
    return NextResponse.json(await scanLogsPage(pos, after, until, limit));
  } catch (e) {
    return handleApiError(e, 'Gagal memuat scan log.');
  }
}
