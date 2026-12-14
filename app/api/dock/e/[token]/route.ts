// GET   /api/dock/e/:token - data kedatangan untuk halaman link evidence driver. PUBLIK (token acak, lihat middleware.ts).
// PATCH /api/dock/e/:token { total_koli } - driver / kerani mengisi total koli bersama foto proses bongkar/muat.
import { NextResponse } from 'next/server';
import { DRIVER_LINK_CLOSED, DRIVER_UPLOAD_RATE_LIMIT, parseKoli } from '@/config/dockTimeslot';
import { logAuditEvent } from '@/lib/auth/session';
import { arrivalByDriverToken, driverView, setDriverKoli } from '@/lib/dock/data';
import { clientIp, errorResponse, rateLimited, readJson } from '@/lib/dock/api';

const NOT_FOUND = 'Link tidak valid atau sudah diganti. Minta link baru ke pos security.';

export async function GET(_request: Request, ctx: RouteContext<'/api/dock/e/[token]'>) {
  try {
    const arrival = await arrivalByDriverToken((await ctx.params).token);
    if (!arrival) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    // serverNow: jam server untuk timestamp yang di-burn ke foto driver
    return NextResponse.json({ arrival: await driverView(arrival), serverNow: Date.now() });
  } catch (e) {
    return errorResponse(e, 'Gagal memuat data.');
  }
}

export async function PATCH(request: Request, ctx: RouteContext<'/api/dock/e/[token]'>) {
  try {
    const arrival = await arrivalByDriverToken((await ctx.params).token);
    if (!arrival) return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
    if (DRIVER_LINK_CLOSED.includes(arrival.status)) {
      return NextResponse.json({ error: 'Kedatangan sudah selesai / batal. Data tidak bisa diubah lagi.' }, { status: 409 });
    }
    if (rateLimited(`dock-driver:${arrival.id}`, DRIVER_UPLOAD_RATE_LIMIT.max, DRIVER_UPLOAD_RATE_LIMIT.windowMs)) {
      return NextResponse.json({ error: 'Terlalu banyak permintaan. Tunggu beberapa menit lalu coba lagi.' }, { status: 429 });
    }
    const body = await readJson(request);
    const koli = parseKoli(body?.total_koli);
    if (koli === undefined) return NextResponse.json({ error: 'Total koli harus angka bulat 0 - 100.000.' }, { status: 400 });

    const updated = await setDriverKoli(arrival, koli);
    if (updated !== arrival) {
      await logAuditEvent({
        actorUserId: null, eventType: 'DOCK_TOTAL_KOLI_SET',
        details: { arrivalId: arrival.id, from: arrival.total_koli ?? null, to: koli, via: 'driver-link', ip: clientIp(request) },
      }).catch(() => undefined);
    }
    return NextResponse.json({ arrival: await driverView(updated) });
  } catch (e) {
    return errorResponse(e, 'Gagal menyimpan total koli.');
  }
}
