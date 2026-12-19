// GET /api/dock/arrivals?date=YYYY-MM-DD - daftar kedatangan tanggal itu + yang masih terbuka dari hari sebelumnya.
// GET /api/dock/arrivals?from=YYYY-MM-DD&to=YYYY-MM-DD - semua kedatangan dalam rentang (view detail, Admin, maks 62 hari).
import { NextResponse } from 'next/server';
import { wibDate } from '@/config/dockTimeslot';
import { requireApiAuth } from '@/lib/auth/session';
import { canAccessModule } from '@/lib/auth/rbac';
import { listArrivals, listArrivalsRange } from '@/lib/dock/data';
import { asYmd } from '@/lib/dock/validate';
import { errorResponse } from '@/lib/dock/api';

const MAX_RANGE_DAYS = 62;

export async function GET(request: Request) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(request.url).searchParams;
  if (sp.has('from') || sp.has('to')) {
    if (!canAccessModule(auth.user.role, 'dockPlan')) return NextResponse.json({ error: 'View detail rentang tanggal hanya untuk Admin.' }, { status: 403 });
    const from = asYmd(sp.get('from')), to = asYmd(sp.get('to'));
    if (!from || !to || from > to) return NextResponse.json({ error: 'Rentang tanggal tidak valid.' }, { status: 400 });
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    if (days > MAX_RANGE_DAYS) return NextResponse.json({ error: `Rentang maksimal ${MAX_RANGE_DAYS} hari.` }, { status: 400 });
    try {
      return NextResponse.json({ from, to, today: wibDate(), arrivals: await listArrivalsRange(from, to) });
    } catch (e) {
      return errorResponse(e, 'Gagal memuat data kedatangan.');
    }
  }

  const date = asYmd(sp.get('date')) || wibDate();
  try {
    return NextResponse.json({ date, today: wibDate(), arrivals: await listArrivals(date) });
  } catch (e) {
    return errorResponse(e, 'Gagal memuat data kedatangan.');
  }
}
