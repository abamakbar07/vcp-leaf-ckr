// POST /api/dock/recap { date } - rekap harian loading dock untuk Admin:
// buat/pakai link report publik tiap kedatangan yang sudah punya foto, susun pesan WA rekap,
// dan kembalikan seluruh foto (untuk download ZIP & export Excel di browser).
import { NextResponse } from 'next/server';
import {
  DIRECTION_SHORT, DOCK_STATUS_LABEL, MATERIAL_LABEL, fmtKoli, planDiffLabel, wibDate,
} from '@/config/dockTimeslot';
import {
  MIN_EVIDENCE_PHOTOS, WA_TEMPLATE_DOCK_DAILY, WA_TEMPLATE_DOCK_DAILY_ITEM, fmtDate, fmtDateTime, fmtEta, renderWaMessage,
} from '@/config/reportShare';
import { requireApiAuth } from '@/lib/auth/session';
import { loadDayRecap } from '@/lib/dock/data';
import { asYmd } from '@/lib/dock/validate';
import { ensureDockLinks, reportUrl } from '@/lib/reports/shareLinks';
import { errorResponse, readJson } from '@/lib/dock/api';

export async function POST(request: Request) {
  const auth = await requireApiAuth('dockPlan');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJson(request);
  const date = asYmd(body?.date) || wibDate();

  try {
    const { arrivals, notArrived } = await loadDayRecap(date);
    const tokens = await ensureDockLinks(arrivals.filter(a => a.photos.length >= MIN_EVIDENCE_PHOTOS).map(a => a.id), auth.user.id);
    const urlOf = (id: number) => (tokens.has(id) ? reportUrl(tokens.get(id) as string, request.url) : '');

    const daftar = arrivals.map((a, i) => renderWaMessage(WA_TEMPLATE_DOCK_DAILY_ITEM, {
      no: i + 1,
      no_polisi: a.vehicle_no,
      kegiatan: DIRECTION_SHORT[a.direction],
      material: MATERIAL_LABEL[a.material],
      vendor: a.vendor_name,
      chamber: a.chamber || 'Chamber -',
      dock: a.dock_no,
      no_kontainer: a.container_no,
      no_dn: a.dn_no,
      trip: a.trip_no,
      total_koli: a.total_koli !== null && a.total_koli !== undefined ? fmtKoli(a.total_koli) : 'belum diisi',
      status: DOCK_STATUS_LABEL[a.status],
      tgl_plan: a.plan ? fmtDate(a.plan.plan_date) : 'belum terhubung ke rencana',
      selisih_plan: a.plan ? `(${planDiffLabel(a.planDayDiff)})` : '',
      link_report: urlOf(a.id) || '(belum ada foto bukti)',
    }).replace(/ +$/gm, '')).join('\n\n');

    const koliSum = (dir: 'LOADING' | 'UNLOADING') => {
      const list = arrivals.filter(a => a.direction === dir);
      const sum = list.reduce((n, a) => n + (a.total_koli ?? 0), 0);
      const missing = list.filter(a => a.total_koli === null || a.total_koli === undefined).length;
      return `${fmtKoli(sum)}${missing ? ` (${missing} belum diisi)` : ''}`;
    };

    const tidakDatang = notArrived.length
      ? notArrived.map(p => `- ${p.slot_time ? `${fmtEta(p.slot_time)} ` : ''}${p.vendor_name || '-'} · Kontainer ${p.container_no || '-'} · DN ${p.dn_no || '-'} · Rit ke-${p.trip_no ?? '-'}`).join('\n')
      : '-';

    const message = renderWaMessage(WA_TEMPLATE_DOCK_DAILY, {
      tanggal: fmtDate(date),
      jumlah: arrivals.length,
      jumlah_bongkar: arrivals.filter(a => a.direction === 'UNLOADING').length,
      jumlah_muat: arrivals.filter(a => a.direction === 'LOADING').length,
      koli_bongkar: koliSum('UNLOADING'),
      koli_muat: koliSum('LOADING'),
      daftar: daftar || '(belum ada kedatangan)',
      tidak_datang: tidakDatang,
      tanggal_jam: fmtDateTime(new Date()),
    });

    return NextResponse.json({
      date,
      message,
      arrivals: arrivals.map(a => ({ ...a, reportUrl: urlOf(a.id) || null })),
      notArrived,
    });
  } catch (e) {
    return errorResponse(e, 'Gagal menyusun rekap harian.');
  }
}
