/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/reports/shareTarget.ts - SERVER ONLY. Ubah input request (body/query) jadi target link + muat report-nya.
import { findDispatchId, loadDispatchReport, loadOrderReport, type EvidenceReport } from './evidenceData';
import { loadDockReport, type DockReport } from './dockReport';
import type { ShareTarget } from './shareLinks';

/** Semua jenis report yang bisa dibagikan lewat link publik */
export type ShareableReport = EvidenceReport | DockReport;

export type TargetInput = {
  scope?: string; po_number?: string; arrival_time?: string;
  dispatch_id?: string | number; wh_id?: string; arrival_date?: string;
  dock_arrival_id?: string | number;
};

export type Resolved =
  | { ok: true; target: ShareTarget; report: ShareableReport }
  | { ok: false; status: number; error: string; reason?: 'NO_DISPATCH' | 'NOT_FOUND' };

const str = (v: any) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());

export async function resolveTarget(input: TargetInput): Promise<Resolved> {
  const scope = str(input.scope);
  if (scope === 'order') {
    const po = str(input.po_number), rit = str(input.arrival_time);
    if (!po || !rit) return { ok: false, status: 400, error: 'po_number dan arrival_time wajib diisi.' };
    const report = await loadOrderReport(po, rit);
    if (!report) return { ok: false, status: 404, error: `PO ${po} (RIT ${rit}) tidak ditemukan.`, reason: 'NOT_FOUND' };
    return { ok: true, target: { scope: 'order', po, arrivalTime: rit }, report };
  }
  if (scope === 'dispatch') {
    let id = Number(str(input.dispatch_id));
    if (!Number.isInteger(id) || id <= 0) {
      const wh = str(input.wh_id) || 'WH01', date = str(input.arrival_date), rit = str(input.arrival_time);
      if (!date || !rit) return { ok: false, status: 400, error: 'dispatch_id, atau wh_id + arrival_date + arrival_time, wajib diisi.' };
      id = (await findDispatchId(wh, date, rit)) || 0;
      if (!id) return { ok: false, status: 404, error: 'Data armada belum disimpan untuk RIT ini. Simpan data dispatch (no. RIT, plat, foto) dulu.', reason: 'NO_DISPATCH' };
    }
    const report = await loadDispatchReport(id);
    if (!report) return { ok: false, status: 404, error: 'Data armada tidak ditemukan.', reason: 'NOT_FOUND' };
    return { ok: true, target: { scope: 'dispatch', dispatchId: id }, report };
  }
  if (scope === 'dock') {
    const id = Number(str(input.dock_arrival_id));
    if (!Number.isInteger(id) || id <= 0) return { ok: false, status: 400, error: 'dock_arrival_id wajib diisi.' };
    const report = await loadDockReport(id);
    if (!report) return { ok: false, status: 404, error: 'Data kedatangan tidak ditemukan.', reason: 'NOT_FOUND' };
    return { ok: true, target: { scope: 'dock', arrivalId: id }, report };
  }
  return { ok: false, status: 400, error: "scope harus 'order', 'dispatch', atau 'dock'." };
}
