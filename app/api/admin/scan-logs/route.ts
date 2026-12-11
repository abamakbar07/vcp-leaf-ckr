// POST /api/admin/scan-logs { pos?: string[] (maks 100), offset, limit (maks 5000) } -> { rows }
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
    const pos = body?.pos === undefined || body?.pos === null ? null : stringList(body.pos, 'PO', 100);
    const offset = Number(body?.offset ?? 0);
    const limit = Number(body?.limit ?? SCAN_LOG_PAGE_MAX);
    if (!Number.isInteger(offset) || offset < 0) throw new OrderError('Offset tidak valid.');
    if (!Number.isInteger(limit) || limit < 1 || limit > SCAN_LOG_PAGE_MAX) throw new OrderError(`Limit 1 - ${SCAN_LOG_PAGE_MAX}.`);
    if (pos && pos.length === 0) return NextResponse.json({ rows: [] });
    return NextResponse.json({ rows: await scanLogsPage(pos, offset, limit) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat scan log.');
  }
}
