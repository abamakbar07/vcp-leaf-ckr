// POST   /api/dock/e/:token/photos  multipart { category, file (JPEG terkompres di HP) } - upload foto oleh driver / kerani
// DELETE /api/dock/e/:token/photos?photoId=  - hapus foto yang diupload lewat link ini (foto security tidak bisa)
// PUBLIK: akses dikontrol token acak per kedatangan + rate limit; ditolak setelah armada keluar / batal.
import { NextResponse } from 'next/server';
import { ALL_PHOTO_CATEGORIES, DRIVER_UPLOAD_MAX_BYTES, DRIVER_UPLOAD_RATE_LIMIT } from '@/config/dockTimeslot';
import { logAuditEvent } from '@/lib/auth/session';
import { addPhoto, arrivalByDriverToken, deleteDriverPhoto, driverView, uploadDriverPhoto } from '@/lib/dock/data';
import { clientIp, errorResponse, parseId, rateLimited } from '@/lib/dock/api';
import type { DockArrival } from '@/lib/dock/types';

type Ctx = RouteContext<'/api/dock/e/[token]/photos'>;

async function openArrival(ctx: Ctx): Promise<DockArrival | NextResponse> {
  const arrival = await arrivalByDriverToken((await ctx.params).token);
  if (!arrival) return NextResponse.json({ error: 'Link tidak valid atau sudah diganti. Minta link baru ke pos security.' }, { status: 404 });
  if (arrival.status === 'DEPARTED' || arrival.status === 'CANCELLED') {
    return NextResponse.json({ error: 'Kedatangan sudah selesai / batal. Foto tidak bisa diubah lagi.' }, { status: 409 });
  }
  return arrival;
}

/** JPEG diawali FF D8 FF */
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function POST(request: Request, ctx: Ctx) {
  try {
    const arrival = await openArrival(ctx);
    if (arrival instanceof NextResponse) return arrival;
    if (rateLimited(`dock-driver:${arrival.id}`, DRIVER_UPLOAD_RATE_LIMIT.max, DRIVER_UPLOAD_RATE_LIMIT.windowMs)) {
      return NextResponse.json({ error: 'Terlalu banyak upload. Tunggu beberapa menit lalu coba lagi.' }, { status: 429 });
    }

    const form = await request.formData().catch(() => null);
    const category = String(form?.get('category') || '');
    const file = form?.get('file');
    if (!ALL_PHOTO_CATEGORIES.some(c => c.key === category)) return NextResponse.json({ error: 'Kategori foto tidak dikenal.' }, { status: 400 });
    if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'Foto tidak ada.' }, { status: 400 });
    if (file.size > DRIVER_UPLOAD_MAX_BYTES) return NextResponse.json({ error: 'Ukuran foto terlalu besar.' }, { status: 413 });
    const buf = await file.arrayBuffer();
    if (!isJpeg(new Uint8Array(buf))) return NextResponse.json({ error: 'Format foto tidak didukung.' }, { status: 400 });

    const url = await uploadDriverPhoto(arrival.id, category, buf);
    await addPhoto(arrival.id, category, url, { id: null, name: `Driver: ${arrival.driver_name}` }, 'DRIVER');
    return NextResponse.json({ arrival: await driverView({ ...arrival }) });
  } catch (e) {
    return errorResponse(e, 'Gagal menyimpan foto.');
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  try {
    const arrival = await openArrival(ctx);
    if (arrival instanceof NextResponse) return arrival;
    const photoId = parseId(new URL(request.url).searchParams.get('photoId') || '');
    if (!photoId) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
    const photo = await deleteDriverPhoto(arrival.id, photoId);
    if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan atau bukan upload dari link ini.' }, { status: 404 });
    await logAuditEvent({
      actorUserId: null, eventType: 'DOCK_PHOTO_DELETED',
      details: { arrivalId: arrival.id, photoId, category: photo.category, url: photo.url, via: 'driver-link', ip: clientIp(request) },
    }).catch(() => undefined);
    return NextResponse.json({ arrival: await driverView(arrival) });
  } catch (e) {
    return errorResponse(e, 'Gagal menghapus foto.');
  }
}
