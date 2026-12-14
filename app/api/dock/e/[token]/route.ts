// GET /api/dock/e/:token - data kedatangan untuk halaman link evidence driver. PUBLIK (token acak, lihat middleware.ts).
import { NextResponse } from 'next/server';
import { arrivalByDriverToken, driverView } from '@/lib/dock/data';
import { errorResponse } from '@/lib/dock/api';

export async function GET(_request: Request, ctx: RouteContext<'/api/dock/e/[token]'>) {
  try {
    const arrival = await arrivalByDriverToken((await ctx.params).token);
    if (!arrival) return NextResponse.json({ error: 'Link tidak valid atau sudah diganti. Minta link baru ke pos security.' }, { status: 404 });
    // serverNow: jam server untuk timestamp yang di-burn ke foto driver
    return NextResponse.json({ arrival: await driverView(arrival), serverNow: Date.now() });
  } catch (e) {
    return errorResponse(e, 'Gagal memuat data.');
  }
}
