// Penimbangan box gudang SFP (preparation / tab Monitoring). Tabel hanya bisa diakses service role.
// GET  /api/scanner/sfp-weighing?po=&rit=&from=YYYY-MM-DD&to=YYYY-MM-DD&status=OK|NOT OK&wh=
//      -> { rows, truncated }  po tanpa rit = cari sebagian nomor PO; from/to = tanggal timbang (WIB).
//      Dengan po + rit + dn=1: juga { dnSuggest } (DN dari email order untuk PO + ETA, atau DN terakhir dipakai).
// POST /api/scanner/sfp-weighing { po, rit, dn_number, serial_number, actual_weight_kg, photos: { photo_weighing_url?, photo_bottom_url? } }
//      Gross/Net/Item diambil dari barcode SN (bukan dari browser), status dihitung ulang di server dengan toleransi
//      dari config. SN yang sama di PO + RIT yang sama -> update (timbang ulang); foto lama dipakai kalau tidak diganti.
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { readJson } from '@/lib/dock/api';
import { ApiError, handleApiError } from '@/lib/apiError';
import { isEvidenceUrl } from '@/lib/scannerData';
import { parseHMSBarcode } from '@/lib/utils';
import { sjDnFor } from '@/lib/tools/orderDnServer';
import { SFP_TOLERANCE_PCT, isSfpWh } from '@/config/sfpWeighing';
import { SFP_PHOTO_FOLDER, SFP_WEIGHING_TABLE, calcSfp } from '@/lib/sfpWeighing';
import { querySfpRecords, readSfpFilter } from '@/lib/sfpWeighingData';

const PHOTO_COLS = ['photo_weighing_url', 'photo_bottom_url'] as const;

export async function GET(request: Request) {
  const auth = await requireApiAuth(['operational', 'dashboard']);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const f = readSfpFilter(sp);
    const { po, rit } = f;
    const { rows, truncated } = await querySfpRecords(f);

    let dnSuggest: string | null = null;
    if (po && rit && sp.get('dn') === '1') {
      dnSuggest = rows[0]?.dn_number || null; // DN terakhir dipakai di PO + RIT ini
      if (!dnSuggest) {
        const { data: order } = await db.from('vcp-op-orders').select('arrival_date')
          .eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
        if (order?.arrival_date) {
          const dns = await sjDnFor(order.arrival_date, po, rit).catch(() => []);
          dnSuggest = dns.find(d => d.match)?.dn || (dns.length === 1 ? dns[0].dn : null);
        }
      }
    }
    return NextResponse.json({ rows, truncated, dnSuggest, tolerancePct: SFP_TOLERANCE_PCT });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data penimbangan SFP.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const po = String(body?.po || '').trim();
    const rit = String(body?.rit || '').trim();
    const dn = String(body?.dn_number || '').trim().toUpperCase();
    const sn = String(body?.serial_number || '').trim().toUpperCase();
    const actual = Number(body?.actual_weight_kg);
    if (!po || !rit) throw new ApiError('PO dan RIT wajib diisi.');
    if (!dn || dn.length > 60) throw new ApiError('No. DN wajib diisi (maks 60 karakter).');
    const parsed = parseHMSBarcode(sn);
    if (!parsed.isValid) throw new ApiError(`Serial No tidak valid: ${parsed.message}`);
    if (!Number.isFinite(actual) || actual <= 0 || actual > 2000) throw new ApiError('Actual Weight harus angka > 0 (kg).');

    const { data: order, error: oErr } = await db.from('vcp-op-orders').select('wh_id, arrival_date')
      .eq('po_number', po).eq('arrival_time', rit).limit(1).maybeSingle();
    if (oErr) throw oErr;
    if (!order) throw new ApiError('PO + RIT tidak ditemukan di master order.', 404);
    if (!isSfpWh(order.wh_id)) throw new ApiError(`Penimbangan box hanya untuk WH SFP (PO ini WH ${order.wh_id || '-'}).`);

    const folder = SFP_PHOTO_FOLDER(po);
    const photos: Record<string, string> = {};
    for (const col of PHOTO_COLS) {
      const url = body?.photos?.[col];
      if (url === undefined || url === null || url === '') continue;
      if (typeof url !== 'string' || !isEvidenceUrl(url, folder)) throw new ApiError('URL foto tidak valid.');
      photos[col] = url;
    }

    const [{ data: existing, error: eErr }, { count: scannedCount, error: sErr }] = await Promise.all([
      db.from(SFP_WEIGHING_TABLE).select('id, photo_weighing_url, photo_bottom_url')
        .eq('po_number', po).eq('arrival_time', rit).eq('serial_number', sn).maybeSingle(),
      db.from('vcp-op-scan_logs').select('id', { count: 'exact', head: true })
        .eq('po_number', po).eq('arrival_time', rit).eq('serial_number', sn),
    ]);
    if (eErr) throw eErr;
    if (sErr) throw sErr;
    const photoWeighing = photos.photo_weighing_url || existing?.photo_weighing_url;
    const photoBottom = photos.photo_bottom_url || existing?.photo_bottom_url;
    if (!photoWeighing) throw new ApiError('Foto saat penimbangan wajib diisi.');
    if (!photoBottom) throw new ApiError('Foto kondisi bottom box wajib diisi.');

    const calc = calcSfp(parsed.grossWeight, parsed.netWeight, actual, SFP_TOLERANCE_PCT);
    if (!calc) throw new ApiError('Berat di barcode tidak valid (Net Weight harus > 0).');

    const row = {
      po_number: po, arrival_time: rit, arrival_date: order.arrival_date || null, wh_id: order.wh_id,
      dn_number: dn, serial_number: sn, item: parsed.lotCode,
      gross_weight_kg: parsed.grossWeight, net_weight_kg: parsed.netWeight, actual_weight_kg: actual,
      tolerance_pct: SFP_TOLERANCE_PCT, status: calc.status,
      photo_weighing_url: photoWeighing, photo_bottom_url: photoBottom,
      weighed_by: auth.user.full_name || auth.user.user_id,
      weighed_at: new Date().toISOString(),
    };
    const { data, error } = await db.from(SFP_WEIGHING_TABLE)
      .upsert(row, { onConflict: 'po_number,arrival_time,serial_number' }).select('*').single();
    if (error) throw error;
    return NextResponse.json({ row: data, updated: !!existing, scanned: (scannedCount || 0) > 0 });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan penimbangan SFP.');
  }
}
