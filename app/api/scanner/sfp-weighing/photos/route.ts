// Foto evidence penimbangan SFP per TANGGAL-PO-RIT (tidak terikat ke box). Jumlah foto bebas.
// POST   /api/scanner/sfp-weighing/photos { po, rit, category: 'WEIGHT'|'BOTTOM', photo_url } -> { photo }
//        photo_url harus file bucket evidence di folder sfpw_<tanggal>_<po>_<rit> (lib/sfpWeighing SFP_PHOTO_FOLDER).
// DELETE /api/scanner/sfp-weighing/photos?id=  -> hapus catatan foto salah (oleh pengunggah, atau Admin).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { readJson } from '@/lib/dock/api';
import { ApiError, handleApiError } from '@/lib/apiError';
import { isEvidenceUrl } from '@/lib/scannerData';
import { SFP_PHOTOS_TABLE, SFP_PHOTO_FOLDER } from '@/lib/sfpWeighing';
import { sfpOrder } from '@/lib/sfpWeighingData';

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const po = String(body?.po || '').trim();
    const rit = String(body?.rit || '').trim();
    const category = body?.category;
    const url = body?.photo_url;
    if (!po || !rit) throw new ApiError('PO dan RIT wajib diisi.');
    if (category !== 'WEIGHT' && category !== 'BOTTOM') throw new ApiError('Jenis foto tidak valid.');
    const order = await sfpOrder(po, rit);
    if (typeof url !== 'string' || !isEvidenceUrl(url, SFP_PHOTO_FOLDER(order.arrival_date || '', po, rit))) {
      throw new ApiError('URL foto tidak valid.');
    }
    const { data, error } = await db.from(SFP_PHOTOS_TABLE).insert({
      arrival_date: order.arrival_date || null, po_number: po, arrival_time: rit, wh_id: order.wh_id,
      category, photo_url: url, taken_by: auth.user.full_name || auth.user.user_id,
    }).select('*').single();
    if (error) throw error;
    return NextResponse.json({ photo: data });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan foto penimbangan.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) throw new ApiError('ID foto tidak valid.');
    const { data: photo, error } = await db.from(SFP_PHOTOS_TABLE).select('id, taken_by').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!photo) throw new ApiError('Foto tidak ditemukan.', 404);
    const me = auth.user.full_name || auth.user.user_id;
    const isAdmin = auth.user.role === 'Administrator' || auth.user.role === 'Admin';
    if (!isAdmin && photo.taken_by !== me) throw new ApiError('Hanya pengunggah foto atau Admin yang bisa menghapus.', 403);
    const { error: dErr } = await db.from(SFP_PHOTOS_TABLE).delete().eq('id', id);
    if (dErr) throw dErr;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menghapus foto penimbangan.');
  }
}
