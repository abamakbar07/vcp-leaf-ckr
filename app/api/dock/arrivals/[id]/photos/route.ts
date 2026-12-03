// POST   /api/dock/arrivals/:id/photos  { category, url } - simpan foto yang sudah diupload ke storage (lib/storage.ts)
// DELETE /api/dock/arrivals/:id/photos?photoId=  - hapus foto (salah ambil)
import { NextResponse } from 'next/server';
import { ALL_PHOTO_CATEGORIES, DOCK_PHOTO_FOLDER } from '@/config/dockTimeslot';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { addPhoto, deletePhoto, getArrivalDetail, getArrivalRow } from '@/lib/dock/data';
import { errorResponse, parseId, readJson } from '@/lib/dock/api';

const BUCKET = 'staging-evidence';

/** URL harus file publik bucket evidence di folder kedatangan ini (cegah URL sembarang masuk ke report publik) */
function validUrl(url: string, arrivalId: number): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${BUCKET}/${DOCK_PHOTO_FOLDER(arrivalId)}/`;
  return url.startsWith(prefix) && /^[A-Za-z0-9_-]+\.jpg$/.test(url.slice(prefix.length));
}

export async function POST(request: Request, ctx: RouteContext<'/api/dock/arrivals/[id]/photos'>) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  const body = await readJson(request);
  const category = String(body?.category || '');
  const url = String(body?.url || '');
  if (!ALL_PHOTO_CATEGORIES.some(c => c.key === category)) return NextResponse.json({ error: 'Kategori foto tidak dikenal.' }, { status: 400 });
  if (!validUrl(url, id)) return NextResponse.json({ error: 'URL foto tidak valid.' }, { status: 400 });

  try {
    const arrival = await getArrivalRow(id);
    if (!arrival) return NextResponse.json({ error: 'Data kedatangan tidak ditemukan.' }, { status: 404 });
    if (arrival.status === 'CANCELLED') return NextResponse.json({ error: 'Kedatangan sudah dibatalkan.' }, { status: 409 });
    const photo = await addPhoto(id, category, url, { id: auth.user.id, name: auth.user.full_name || auth.user.user_id });
    return NextResponse.json({ photo, arrival: await getArrivalDetail(id) });
  } catch (e) {
    return errorResponse(e, 'Gagal menyimpan foto.');
  }
}

export async function DELETE(request: Request, ctx: RouteContext<'/api/dock/arrivals/[id]/photos'>) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  const photoId = parseId(new URL(request.url).searchParams.get('photoId') || '');
  if (!id || !photoId) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });

  try {
    const photo = await deletePhoto(id, photoId);
    if (!photo) return NextResponse.json({ error: 'Foto tidak ditemukan.' }, { status: 404 });
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'DOCK_PHOTO_DELETED',
      details: { arrivalId: id, photoId, category: photo.category, url: photo.url },
    }).catch(() => undefined);
    return NextResponse.json({ arrival: await getArrivalDetail(id) });
  } catch (e) {
    return errorResponse(e, 'Gagal menghapus foto.');
  }
}
