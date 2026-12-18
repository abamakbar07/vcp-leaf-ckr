// lib/reports/shareMessage.ts - isi placeholder template WA (config/reportShare.ts) dari data report
import {
  WA_TEMPLATE_DISPATCH, WA_TEMPLATE_DOCK, WA_TEMPLATE_ORDER, buildWaShareUrl, fmtDate, fmtDateTime, fmtEta, renderWaMessage,
  type WaVars,
} from '@/config/reportShare';
import { fmtKoli } from '@/config/dockTimeslot';
import type { DockReport } from './dockReport';
import type { ShareableReport } from './shareTarget';
import { sfpWeighingText } from './sfpWeighingReport';

/** Placeholder template WA dock (dipakai juga oleh rekap harian) */
export function dockWaVars(r: DockReport, url: string): WaVars {
  return {
    kegiatan: r.activity,
    chamber: r.chamber || 'CHAMBER -',
    dock: r.dock,
    tanggal: fmtDate(r.date),
    tgl_plan: r.planDate ? fmtDate(r.planDate) : 'belum terhubung ke rencana',
    selisih_plan: r.planDate ? `(${r.planDiffLabel})` : '',
    no_antrian: r.queueNo,
    vendor: r.vendor,
    material: r.material,
    no_polisi: r.vehicle,
    driver: r.driver,
    no_kontainer: r.containerNo,
    no_seal: r.sealNo,
    no_dn: r.dnNo,
    trip: r.trip,
    total_koli: r.totalKoli === null ? 'belum diisi' : fmtKoli(r.totalKoli),
    status: r.stageLabel,
    tanggal_jam: fmtDateTime(r.lastUpdated || new Date()),
    jumlah_foto: r.photoCount,
    link_report: url,
  };
}

export function buildShareMessage(r: ShareableReport, url: string) {
  if (r.kind === 'dock') {
    const text = renderWaMessage(WA_TEMPLATE_DOCK, dockWaVars(r, url)).replace(/ +$/gm, ''); // hapus spasi sisa placeholder kosong di akhir baris
    return { text, waUrl: buildWaShareUrl(text) };
  }
  const common = {
    tanggal: fmtDate(r.date),
    eta: fmtEta(r.eta),
    rit: r.ritLabel || fmtEta(r.eta),
    no_polisi: r.vehicle,
    wh: r.wh,
    status_terakhir: r.stageLabel,
    tanggal_jam: fmtDateTime(r.lastUpdated || new Date()),
    jumlah_foto: r.photoCount,
    link_report: url,
  };
  // Baris penimbangan hanya untuk order WH SFP (order lain: baris dihapus dari template)
  const orderTemplate = r.kind === 'order' && !r.weighing ? WA_TEMPLATE_ORDER.replace(/^Penimbangan:.*\n/m, '') : WA_TEMPLATE_ORDER;
  const text = r.kind === 'order'
    ? renderWaMessage(orderTemplate, { ...common, no_po: r.po, blend: r.blend, penimbangan: sfpWeighingText(r.weighing) })
    : renderWaMessage(WA_TEMPLATE_DISPATCH, { ...common, jumlah_po: r.orders.length, daftar_po: r.orders.map(o => o.po).join(', ') });
  return { text, waUrl: buildWaShareUrl(text) };
}
