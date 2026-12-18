// Penimbangan box gudang SFP (preparation / tab Monitoring). Tabel hanya bisa diakses service role.
// GET  /api/scanner/sfp-weighing?po=&rit=&from=YYYY-MM-DD&to=YYYY-MM-DD&status=OK|NOT OK&wh=
//      -> { rows, truncated, photos }  po tanpa rit = cari sebagian nomor PO; from/to = tanggal order (arrival_date).
//      photos hanya diisi kalau po + rit persis (foto evidence TANGGAL-PO-RIT).
// POST /api/scanner/sfp-weighing { po, rit, serial_number, actual_weight_kg }  -> { row, updated, scanned }
//      Per box. Gross/Net/Item diambil dari barcode SN (bukan dari browser), status dihitung ulang di server dengan
//      toleransi dari config. SN yang sama di PO + RIT -> update (timbang ulang). Foto evidence terpisah per
//      TANGGAL-PO-RIT (/api/scanner/sfp-weighing/photos), tidak terikat ke box.
// DELETE /api/scanner/sfp-weighing?id=  hapus data timbang 1 box + scan monitoring SN itu di PO + RIT yang sama
//      (kebalikan dari simpan timbang = scan). Dicatat di audit log. Dari Log Scan, hapus scan juga menghapus timbangnya.
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { supabaseAdmin as db } from '@/lib/supabaseAdmin';
import { readJson } from '@/lib/dock/api';
import { ApiError, handleApiError } from '@/lib/apiError';
import { parseHMSBarcode } from '@/lib/utils';
import { SFP_TOLERANCE_PCT } from '@/config/sfpWeighing';
import { SFP_WEIGHING_TABLE, calcSfp } from '@/lib/sfpWeighing';
import { querySfpRecords, readSfpFilter, sfpOrder, sfpPhotosOf } from '@/lib/sfpWeighingData';

export async function GET(request: Request) {
  const auth = await requireApiAuth(['operational', 'dashboard']);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const f = readSfpFilter(new URL(request.url).searchParams);
    const { rows, truncated } = await querySfpRecords(f);
    const photos = f.po && f.rit ? await sfpPhotosOf([{ po: f.po, rit: f.rit }]) : [];
    return NextResponse.json({ rows, truncated, photos, tolerancePct: SFP_TOLERANCE_PCT });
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
    const sn = String(body?.serial_number || '').trim().toUpperCase();
    const actual = Number(body?.actual_weight_kg);
    if (!po || !rit) throw new ApiError('PO dan RIT wajib diisi.');
    const parsed = parseHMSBarcode(sn);
    if (!parsed.isValid) throw new ApiError(`Serial No tidak valid: ${parsed.message}`);
    if (!Number.isFinite(actual) || actual <= 0 || actual > 2000) throw new ApiError('Actual Weight harus angka > 0 (kg).');
    const calc = calcSfp(parsed.grossWeight, parsed.netWeight, actual, SFP_TOLERANCE_PCT);
    if (!calc) throw new ApiError('Berat di barcode tidak valid (Net Weight harus > 0).');

    const order = await sfpOrder(po, rit);
    const [{ data: existing, error: eErr }, { count: scannedCount, error: sErr }] = await Promise.all([
      db.from(SFP_WEIGHING_TABLE).select('id').eq('po_number', po).eq('arrival_time', rit).eq('serial_number', sn).maybeSingle(),
      db.from('vcp-op-scan_logs').select('id', { count: 'exact', head: true }).eq('po_number', po).eq('arrival_time', rit).eq('serial_number', sn),
    ]);
    if (eErr) throw eErr;
    if (sErr) throw sErr;

    const row = {
      po_number: po, arrival_time: rit, arrival_date: order.arrival_date || null, wh_id: order.wh_id,
      serial_number: sn, item: parsed.lotCode,
      gross_weight_kg: parsed.grossWeight, net_weight_kg: parsed.netWeight, actual_weight_kg: actual,
      tolerance_pct: SFP_TOLERANCE_PCT, status: calc.status,
      weighed_by: auth.user.full_name || auth.user.user_id, weighed_at: new Date().toISOString(),
    };
    const { data, error } = await db.from(SFP_WEIGHING_TABLE)
      .upsert(row, { onConflict: 'po_number,arrival_time,serial_number' }).select('*').single();
    if (error) throw error;
    return NextResponse.json({ row: data, updated: !!existing, scanned: (scannedCount || 0) > 0 });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan penimbangan SFP.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) throw new ApiError('ID data timbang tidak valid.');
    const { data: row, error } = await db.from(SFP_WEIGHING_TABLE).delete().eq('id', id)
      .select('id, po_number, arrival_time, serial_number, item, actual_weight_kg, status').maybeSingle();
    if (error) throw error;
    if (!row) throw new ApiError('Data timbang tidak ditemukan (mungkin sudah dihapus).', 404);
    const { data: scans, error: sErr } = await db.from('vcp-op-scan_logs').delete()
      .eq('po_number', row.po_number).eq('arrival_time', row.arrival_time).eq('serial_number', row.serial_number).select('id');
    if (sErr) throw sErr;
    const scanDeleted = (scans || []).length;
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'SFP_WEIGHING_DELETED', details: { ...row, scanDeleted } }).catch(() => undefined);
    return NextResponse.json({ ok: true, scanDeleted });
  } catch (e) {
    return handleApiError(e, 'Gagal menghapus data timbang.');
  }
}
