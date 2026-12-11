// Foto evidence tambahan proses loading per armada (kondisi container, surat jalan, lainnya).
// GET    /api/scanner/dispatch-photos?dispatch_id=  -> { photos }
// POST   /api/scanner/dispatch-photos  { dispatch_id, category, note?, url }  (foto sudah diupload ke storage)
// DELETE /api/scanner/dispatch-photos?id=  - hapus foto (salah ambil)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { parseId, readJson } from '@/lib/dock/api';
import { DISPATCH_EXTRA_FOLDER, DISPATCH_PHOTO_CATEGORIES, DISPATCH_PHOTO_TABLE } from '@/lib/dispatchPhotos';
import { serverError } from '@/lib/apiError';

const BUCKET = 'staging-evidence';

/** URL harus file publik bucket evidence di folder armada ini (cegah URL sembarang masuk report publik) */
function validUrl(url: string, dispatchId: number): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${BUCKET}/${DISPATCH_EXTRA_FOLDER(dispatchId)}/`;
  return url.startsWith(prefix) && /^[A-Za-z0-9_-]+\.jpg$/.test(url.slice(prefix.length));
}

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId(new URL(request.url).searchParams.get('dispatch_id') || '');
  if (!id) return NextResponse.json({ error: 'dispatch_id tidak valid.' }, { status: 400 });

  const { data, error } = await supabaseAdmin.from(DISPATCH_PHOTO_TABLE).select('*').eq('dispatch_id', id).order('created_at');
  if (error) return serverError(error, 'Gagal memuat foto armada.');
  return NextResponse.json({ photos: data || [] });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJson(request);
  const dispatchId = parseId(String(body?.dispatch_id ?? ''));
  const category = String(body?.category || '');
  const url = String(body?.url || '');
  const note = String(body?.note ?? '').trim().slice(0, 200) || null;
  if (!dispatchId) return NextResponse.json({ error: 'dispatch_id tidak valid.' }, { status: 400 });
  if (!DISPATCH_PHOTO_CATEGORIES.some(c => c.key === category)) return NextResponse.json({ error: 'Kategori foto tidak dikenal.' }, { status: 400 });
  if (category === 'OTHER' && !note) return NextResponse.json({ error: 'Isi keterangan untuk evidence lainnya.' }, { status: 400 });
  if (!validUrl(url, dispatchId)) return NextResponse.json({ error: 'URL foto tidak valid.' }, { status: 400 });

  const { data: sess, error: sErr } = await supabaseAdmin.from('vcp-op-outbound_dispatch_sessions').select('id').eq('id', dispatchId).maybeSingle();
  if (sErr) return serverError(sErr, 'Gagal memeriksa data armada.');
  if (!sess) return NextResponse.json({ error: 'Data armada tidak ditemukan.' }, { status: 404 });

  const { data, error } = await supabaseAdmin.from(DISPATCH_PHOTO_TABLE).insert({
    dispatch_id: dispatchId, category, note, url, uploaded_by: auth.user.full_name || auth.user.user_id,
  }).select('*').single();
  if (error) return serverError(error, 'Gagal menyimpan foto armada.');
  return NextResponse.json({ photo: data });
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = parseId(new URL(request.url).searchParams.get('id') || '');
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });

  const { data, error } = await supabaseAdmin.from(DISPATCH_PHOTO_TABLE).delete().eq('id', id).select('*').maybeSingle();
  if (error) return serverError(error, 'Gagal menghapus foto armada.');
  if (!data) return NextResponse.json({ error: 'Foto tidak ditemukan.' }, { status: 404 });
  await logAuditEvent({
    actorUserId: auth.user.user_id, eventType: 'DISPATCH_PHOTO_DELETED',
    details: { photoId: id, dispatchId: data.dispatch_id, category: data.category, url: data.url },
  }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
