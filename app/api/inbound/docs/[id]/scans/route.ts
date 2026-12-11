// GET  /api/inbound/docs/:id/scans                       -> { logs }  semua scan SN dokumen
// POST /api/inbound/docs/:id/scans { scan, reasons[] }   -> { log }   simpan 1 scan (scanned_by = user login).
//      reasons tidak kosong = exception yang sudah di-bypass operator. Dokumen CLOSED ditolak (409).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { parseId, readJson } from '@/lib/dock/api';
import { inboundErrorResponse, insertInboundScan, listInboundScans } from '@/lib/inboundData';

export async function GET(_request: Request, ctx: RouteContext<'/api/inbound/docs/[id]/scans'>) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    return NextResponse.json({ logs: await listInboundScans(id) });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal memuat scan SN.');
  }
}

export async function POST(request: Request, ctx: RouteContext<'/api/inbound/docs/[id]/scans'>) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    return NextResponse.json({ log: await insertInboundScan(id, await readJson(request), auth.user.full_name || auth.user.user_id) });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal menyimpan scan.');
  }
}
