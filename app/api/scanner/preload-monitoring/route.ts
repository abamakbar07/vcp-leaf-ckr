/* eslint-disable @typescript-eslint/no-explicit-any */
// Monitoring kain mori sebelum loading (per PO + RIT). Tabel hanya bisa diakses service role.
// GET  /api/scanner/preload-monitoring?rit=<arrival_time>&po=<po>[&po=<po>...]  -> { rows }
// POST /api/scanner/preload-monitoring  { po, rit, wh_id, total_box, serrico_trap_qty, beetle_found, nomor_kain_mori?, photos?: { kolom: url } }
//      Simpan bertahap: baris PO+RIT yang sama di-update, foto lama tetap kalau tidak diganti. PIC = user login.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { readJson } from '@/lib/dock/api';
import { PRELOAD_PHOTO_FOLDER, PRELOAD_TABLE } from '@/lib/preloadMonitoring';

const BUCKET = 'staging-evidence';
const PHOTO_COLS = ['photo_serrico_out_url', 'photo_serrico_in_url', 'photo_mori_url'] as const;
const MAX_PO = 100;

/** URL harus file publik bucket evidence di folder pre-loading PO ini (cegah URL sembarang masuk report publik) */
function validUrl(url: string, po: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${BUCKET}/${PRELOAD_PHOTO_FOLDER(po)}/`;
  return url.startsWith(prefix) && /^[A-Za-z0-9_-]+\.jpg$/.test(url.slice(prefix.length));
}

const mergeNames = (prev: string | null | undefined, next: string) =>
  Array.from(new Set([...(prev || '').split(',').map(s => s.trim()).filter(Boolean), next])).join(', ');

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(request.url).searchParams;
  const rit = sp.get('rit') || '';
  const pos = Array.from(new Set(sp.getAll('po').map(s => s.trim()).filter(Boolean)));
  if (!rit || pos.length === 0) return NextResponse.json({ error: 'Parameter rit dan po wajib diisi.' }, { status: 400 });
  if (pos.length > MAX_PO) return NextResponse.json({ error: `Maksimal ${MAX_PO} PO per permintaan.` }, { status: 400 });

  const { data, error } = await supabaseAdmin.from(PRELOAD_TABLE).select('*').eq('arrival_time', rit).in('po_number', pos);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rows: data || [] });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJson(request);
  const po = String(body?.po || '').trim();
  const rit = String(body?.rit || '').trim();
  if (!po || !rit) return NextResponse.json({ error: 'PO dan RIT wajib diisi.' }, { status: 400 });

  const qty = Number(body?.serrico_trap_qty);
  if (!Number.isInteger(qty) || qty < 0) return NextResponse.json({ error: 'Serrico Qty harus berupa angka bulat ≥ 0.' }, { status: 400 });
  const beetle = body?.beetle_found === undefined || body?.beetle_found === '' ? 0 : Number(body.beetle_found);
  if (!Number.isInteger(beetle) || beetle < 0) return NextResponse.json({ error: 'Temuan beetle harus berupa angka bulat ≥ 0.' }, { status: 400 });
  const totalBox = Number(body?.total_box);
  const kainMori = String(body?.nomor_kain_mori ?? '').trim().slice(0, 100);

  const photos: Record<string, string> = {};
  for (const col of PHOTO_COLS) {
    const url = body?.photos?.[col];
    if (url === undefined || url === null || url === '') continue;
    if (typeof url !== 'string' || !validUrl(url, po)) return NextResponse.json({ error: 'URL foto tidak valid.' }, { status: 400 });
    photos[col] = url;
  }
  if (photos.photo_mori_url && !kainMori) return NextResponse.json({ error: 'Isi Nomor Kain Mori sebelum simpan foto kain mori.' }, { status: 400 });

  // PO + RIT harus ada di master order
  const { data: order, error: oErr } = await supabaseAdmin.from('vcp-op-orders').select('wh_id')
    .eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
  if (oErr) return NextResponse.json({ error: oErr.message }, { status: 500 });
  if (!order) return NextResponse.json({ error: 'PO + RIT tidak ditemukan di master order.' }, { status: 404 });

  const { data: existing, error: eErr } = await supabaseAdmin.from(PRELOAD_TABLE).select('*')
    .eq('po_number', po).eq('arrival_time', rit).maybeSingle();
  if (eErr) return NextResponse.json({ error: eErr.message }, { status: 500 });

  const pic = auth.user.full_name || auth.user.user_id;
  const row: Record<string, any> = {
    po_number: po, arrival_time: rit,
    wh_id: (order as any).wh_id || 'WH01',
    total_box: Number.isInteger(totalBox) && totalBox >= 0 ? totalBox : (existing as any)?.total_box ?? null,
    serrico_trap_qty: qty,
    beetle_found: beetle,
    nomor_kain_mori: kainMori || (existing as any)?.nomor_kain_mori || null,
    inspected_by: mergeNames((existing as any)?.inspected_by, pic),
    updated_at: new Date().toISOString(),
    ...photos,
  };

  const { data, error } = await supabaseAdmin.from(PRELOAD_TABLE)
    .upsert(row, { onConflict: 'po_number,arrival_time' }).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ row: data });
}
