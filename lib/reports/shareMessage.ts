// lib/reports/shareMessage.ts - isi placeholder template WA (config/reportShare.ts) dari data report
import {
  WA_TEMPLATE_DISPATCH, WA_TEMPLATE_ORDER, buildWaShareUrl, fmtDate, fmtDateTime, fmtEta, renderWaMessage,
} from '@/config/reportShare';
import type { EvidenceReport } from './evidenceData';

export function buildShareMessage(r: EvidenceReport, url: string) {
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
  const text = r.kind === 'order'
    ? renderWaMessage(WA_TEMPLATE_ORDER, { ...common, no_po: r.po, blend: r.blend })
    : renderWaMessage(WA_TEMPLATE_DISPATCH, { ...common, jumlah_po: r.orders.length, daftar_po: r.orders.map(o => o.po).join(', ') });
  return { text, waUrl: buildWaShareUrl(text) };
}
