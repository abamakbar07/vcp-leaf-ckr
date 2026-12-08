// POST /api/dock/register - registrasi kedatangan armada oleh driver. PUBLIK (tanpa login, lihat middleware.ts).
// Pengaman: validasi ketat, honeypot field "website", rate limit per IP, idempoten per plat + tanggal.
import { NextResponse } from 'next/server';
import { DRIVER_LINK_PATH, REGISTER_RATE_LIMIT } from '@/config/dockTimeslot';
import { logAuditEvent } from '@/lib/auth/session';
import { createArrival, ensureDriverToken } from '@/lib/dock/data';
import { parseRegistration } from '@/lib/dock/validate';
import { clientIp, errorResponse, rateLimited, readJson } from '@/lib/dock/api';

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (rateLimited(`dock-register:${ip}`, REGISTER_RATE_LIMIT.max, REGISTER_RATE_LIMIT.windowMs)) {
    return NextResponse.json({ error: 'Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi, atau lapor ke pos security.' }, { status: 429 });
  }

  const body = await readJson(request);
  if (!body) return NextResponse.json({ error: 'Data tidak valid.' }, { status: 400 });
  // Honeypot: field tersembunyi yang hanya diisi bot
  if (typeof body.website === 'string' && body.website.trim()) return NextResponse.json({ error: 'Data tidak valid.' }, { status: 400 });

  const parsed = parseRegistration(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const { arrival, existing } = await createArrival(parsed.value);
    if (!existing) {
      await logAuditEvent({
        actorUserId: null, eventType: 'DOCK_ARRIVAL_REGISTERED',
        details: { arrivalId: arrival.id, queueNo: arrival.queue_no, vehicle: arrival.vehicle_no, ip },
      }).catch(() => undefined);
    }
    // Link foto evidence langsung untuk driver. Registrasi ulang (plat sama hari ini) hanya dapat link
    // kalau no. HP sama, supaya orang lain yang tahu plat tidak bisa ikut upload.
    const canGetLink = !existing || arrival.driver_phone === parsed.value.driver_phone;
    const withToken = canGetLink ? await ensureDriverToken(arrival.id).catch(() => null) : null;
    return NextResponse.json({
      existing,
      evidence_path: withToken?.driver_token ? `${DRIVER_LINK_PATH}${withToken.driver_token}` : null,
      queue_no: arrival.queue_no,
      arrival_date: arrival.arrival_date,
      vehicle_no: arrival.vehicle_no,
      chamber: arrival.chamber,
      dock_no: arrival.dock_no,
    });
  } catch (e) {
    return errorResponse(e, 'Gagal menyimpan registrasi. Coba lagi atau lapor ke pos security.');
  }
}
