// POST /api/tools/order-dn/existing { dns } -> { dns: [{ dn, sent }] }  PDF DN yang sudah tersimpan di server (modul admin)
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { existingDns, parseDns } from '@/lib/tools/orderDnServer';

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const dns = parseDns((await readJson(request))?.dns);
    return NextResponse.json({ dns: dns.length ? await existingDns(dns) : [] });
  } catch (e) {
    return handleApiError(e, 'Gagal cek PDF DN di server.');
  }
}
