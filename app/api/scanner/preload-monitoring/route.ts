/* eslint-disable @typescript-eslint/no-explicit-any */
// Monitoring kain mori sebelum loading (per PO + RIT). Tabel hanya bisa diakses service role.
// GET  /api/scanner/preload-monitoring?rit=<arrival_time>&po=<po>[&po=<po>...]  -> { rows, stagingMori: { [po]: nomor } }
// POST /api/scanner/preload-monitoring  { po, rit, wh_id, total_box, serrico_trap_qty, beetle_found, photos?: { kolom: url } }
//      Simpan bertahap: baris PO+RIT yang sama di-update, foto lama tetap kalau tidak diganti. PIC = user login.
//      Nomor kain mori TIDAK diinput di sini: selalu diambil dari monitoring staging (awal) PO+RIT yang sama.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { readJson } from '@/lib/dock/api';
import { PRELOAD_PHOTO_FOLDER, PRELOAD_TABLE } from '@/lib/preloadMonitoring';
import { serverError } from '@/lib/apiError';

const BUCKET = 'staging-evidence';
const PHOTO_COLS = ['photo_serrico_out_url', 'photo_serrico_in_url', 'photo_mori_url'] as const;
const MAX_PO = 100;
const STAGING_TABLE = 'vcp-op-staging_monitoring_logs';

/** Nomor kain mori dari monitoring staging (nilai terisi terakhir kalau ada beberapa baris lama) */
async function stagingKainMori(po: string, rit: string): Promise<string> {
  const { data, error } = await supabaseAdmin.from(STAGING_TABLE).select('nomor_kain_mori').eq('po_number', po).eq('arrival_time', rit);
  if (error) throw error;
  return ((data || []) as any[]).map(r => String(r.nomor_kain_mori || '').trim()).filter(Boolean).pop() || '';
}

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

  const [pre, stg] = await Promise.all([
    supabaseAdmin.from(PRELOAD_TABLE).select('*').eq('arrival_time', rit).in('po_number', pos),
    supabaseAdmin.from(STAGING_TABLE).select('po_number, nomor_kain_mori').eq('arrival_time', rit).in('po_number', pos),
  ]);
  if (pre.error) return serverError(pre.error, 'Gagal memproses data monitoring pre-loading.');
  if (stg.error) return serverError(stg.error, 'Gagal memproses data monitoring pre-loading.');
  const stagingMori: Record<string, string> = {};
  (stg.data || []).forEach((r: any) => { if (r.nomor_kain_mori) stagingMori[r.po_number] = r.nomor_kain_mori; });
  return NextResponse.json({ rows: pre.data || [], stagingMori });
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

  const photos: Record<string, string> = {};
  for (const col of PHOTO_COLS) {
    const url = body?.photos?.[col];
    if (url === undefined || url === null || url === '') continue;
    if (typeof url !== 'string' || !validUrl(url, po)) return NextResponse.json({ error: 'URL foto tidak valid.' }, { status: 400 });
    photos[col] = url;
  }

  // PO + RIT harus ada di master order
  const { data: order, error: oErr } = await supabaseAdmin.from('vcp-op-orders').select('wh_id')
    .eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
  if (oErr) return serverError(oErr, 'Gagal memproses data monitoring pre-loading.');
  if (!order) return NextResponse.json({ error: 'PO + RIT tidak ditemukan di master order.' }, { status: 404 });

  const { data: existing, error: eErr } = await supabaseAdmin.from(PRELOAD_TABLE).select('*')
    .eq('po_number', po).eq('arrival_time', rit).maybeSingle();
  if (eErr) return serverError(eErr, 'Gagal memproses data monitoring pre-loading.');

  let kainMori = '';
  try { kainMori = await stagingKainMori(po, rit); } catch (e: any) { return serverError(e, 'Gagal memproses data monitoring pre-loading.'); }
  if (photos.photo_mori_url && !kainMori) {
    return NextResponse.json({ error: 'Nomor kain mori belum ada di monitoring staging PO ini. Isi dulu di tab Monitoring.' }, { status: 400 });
  }

  const pic = auth.user.full_name || auth.user.user_id;
  const row: Record<string, any> = {
    po_number: po, arrival_time: rit,
    wh_id: (order as any).wh_id || 'WH01',
    total_box: Number.isInteger(totalBox) && totalBox >= 0 ? totalBox : (existing as any)?.total_box ?? null,
    serrico_trap_qty: qty,
    beetle_found: beetle,
    nomor_kain_mori: kainMori || null,
    inspected_by: mergeNames((existing as any)?.inspected_by, pic),
    updated_at: new Date().toISOString(),
    ...photos,
  };

  const { data, error } = await supabaseAdmin.from(PRELOAD_TABLE)
    .upsert(row, { onConflict: 'po_number,arrival_time' }).select('*').single();
  if (error) return serverError(error, 'Gagal memproses data monitoring pre-loading.');
  return NextResponse.json({ row: data });
}
