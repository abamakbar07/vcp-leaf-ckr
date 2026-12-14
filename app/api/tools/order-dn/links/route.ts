// POST /api/tools/order-dn/links { groups: [{ category, send_date, email_sent, rows: [{ po, eta, dn }] }] } -> { links }
// Sinkron DN per order dari versi email terbaru: link lama untuk (tanggal kirim, kategori) yang sama diganti. Modul admin.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { parseLinkGroups, syncDnLinks } from '@/lib/tools/orderDnServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const groups = parseLinkGroups((await readJson(request))?.groups);
    return NextResponse.json({ links: await syncDnLinks(groups, auth.user.full_name || auth.user.user_id) });
  } catch (e) {
    return handleApiError(e, 'Gagal sinkron DN order.');
  }
}
