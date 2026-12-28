'use client';
// Admin: Report Monitoring Terpadu (template SERRICO) + ZIP foto evidence BULANAN per warehouse.
// Data diambil sekali per bulan + WH; Excel bulanan (default tanpa foto, hanya link) dan ZIP foto dipecah per bagian
// supaya memori browser aman (semua foto 1 ZIP ada di RAM sebelum diunduh).
import { useMemo, useState } from 'react';
import { Check, Download } from 'lucide-react';
import type { ToastType } from '@/components/ui/Toast';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { fmtDate } from '@/config/reportShare';
import { CheckLabel, Section } from './ui';
import {
  ZIP_PART_MAX_PHOTOS, downloadMonitoringExcel, downloadMonitoringZip, fetchMonthlyMonitoringReport, reportPhotoUrls, splitZipParts,
} from '@/lib/monitoringReportExport';
import type { MonitoringReport } from '@/lib/reports/monitoringReportTypes';

interface Props {
  orders: { wh_id?: string | null }[];
  notify: (msg: string, type?: ToastType) => void;
}

// Bulan berjalan di WIB (YYYY-MM)
const thisMonthWib = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);

export default function MonthlyMonitoringReportSection({ orders, notify }: Props) {
  const whs = useMemo(() => Array.from(new Set(['WH01', ...orders.map(o => o.wh_id || 'WH01')])).sort(), [orders]);
  const [month, setMonth] = useState(thisMonthWib);
  const [wh, setWh] = useState('WH01');
  const [withPhotos, setWithPhotos] = useState(false);
  const [report, setReport] = useState<MonitoringReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  const [doneParts, setDoneParts] = useState<number[]>([]);

  const parts = useMemo(() => (report ? splitZipParts(report) : []), [report]);
  const photoCount = useMemo(() => (report ? reportPhotoUrls(report).length : 0), [report]);
  const days = useMemo(() => (report ? new Set(report.rows.map(r => r.date)).size : 0), [report]);

  const onProgress = (text: string, done?: number, total?: number) =>
    setProgress(total ? `${text} ${done ?? 0}/${total}${text === 'Menyusun ZIP' ? '%' : ''}` : `${text}...`);
  const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  const reset = () => { setReport(null); setDoneParts([]); };

  const prepare = async () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return notify('⚠️ Pilih bulan dulu.', 'warning');
    setBusy('prepare'); setProgress('Mengambil data sebulan...'); reset();
    try {
      const r = await fetchMonthlyMonitoringReport(month, wh);
      if (r.rows.length === 0) notify('⚠️ Tidak ada order pada bulan / WH ini.', 'warning');
      setReport(r);
    } catch (e) { notify(`❌ ${errMsg(e)}`, 'error'); }
    finally { setBusy(null); setProgress(''); }
  };

  const excel = async () => {
    if (!report) return;
    setBusy('excel');
    try {
      const { failed } = await downloadMonitoringExcel(report, withPhotos, onProgress);
      notify(failed > 0 ? `⚠️ Excel diunduh, ${failed} foto gagal dimuat (link tetap ada).` : `✅ Report bulanan ${report.rows.length} PO diunduh.`, failed > 0 ? 'warning' : 'success');
    } catch (e) { notify(`❌ ${errMsg(e)}`, 'error'); }
    finally { setBusy(null); setProgress(''); }
  };

  const zipPart = async (no: number) => {
    const p = parts.find(x => x.no === no);
    if (!p) return;
    setBusy(`zip-${no}`);
    try {
      const { photos, failed } = await downloadMonitoringZip(p.report, (t, d, n) => onProgress(`Bagian ${no}: ${t}`, d, n), p.name);
      setDoneParts(x => Array.from(new Set([...x, no])));
      notify(failed > 0 ? `⚠️ Bagian ${no} diunduh (${photos} foto), ${failed} gagal: lihat FOTO_GAGAL_DIUNDUH.txt.` : `✅ Bagian ${no}: ${photos} foto diunduh.`, failed > 0 ? 'warning' : 'success');
    } catch (e) { notify(`❌ Bagian ${no}: ${errMsg(e)}`, 'error'); }
    finally { setBusy(null); setProgress(''); }
  };

  return (
    <Section title="Report Monitoring Bulanan"
      note={<>Report Monitoring Terpadu dan foto evidence, format <b>EVIDENCE MONITORING MATERIAL</b>, per bulan dan warehouse. ZIP berisi foto asli per tanggal &gt; PO plus Excel-nya; kalau foto banyak, ZIP dipecah (maks ±{ZIP_PART_MAX_PHOTOS} foto per file).</>}>
      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <div className="min-w-0 sm:w-44"><label className={FIELD_LABEL} htmlFor="mr-month">Bulan</label>
          <input id="mr-month" type="month" value={month} onChange={e => { setMonth(e.target.value); reset(); }} className={FIELD} disabled={!!busy} /></div>
        <div className="min-w-0 sm:w-44"><label className={FIELD_LABEL} htmlFor="mr-wh">Warehouse</label>
          <select id="mr-wh" value={wh} onChange={e => { setWh(e.target.value); reset(); }} className={FIELD} disabled={!!busy}>
            {whs.map(x => <option key={x} value={x}>{x}</option>)}
            <option value="ALL">-- SEMUA WH --</option>
          </select></div>
        <button type="button" onClick={prepare} disabled={!!busy} className={`${report ? BTN_SECONDARY : BTN_PRIMARY} max-sm:col-span-2`}>
          {busy === 'prepare' ? 'Mengambil data...' : 'Siapkan Report'}
        </button>
      </div>

      {report && report.rows.length > 0 && (
        <div className="mt-4 space-y-3 border-t border-line pt-3">
          <p className="text-note text-mute">
            {fmtDate(report.from)} s.d. {fmtDate(report.to)} · WH {report.wh === 'ALL' ? 'semua' : report.wh} ·{' '}
            <b className="text-ink">{report.rows.length} PO</b> di {days} tanggal · <b className="text-ink">{photoCount} foto</b> (±{Math.round(photoCount * 0.12)} MB)
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={excel} disabled={!!busy} className={`${BTN_PRIMARY} max-sm:w-full`}>
              <Download size={16} aria-hidden /> {busy === 'excel' ? 'Menyiapkan...' : 'Unduh Excel Bulanan'}
            </button>
            <CheckLabel checked={withPhotos} onChange={setWithPhotos} disabled={!!busy}>
              Tampilkan foto di Excel {photoCount > ZIP_PART_MAX_PHOTOS && <span className="text-warn-ink">(lama, {photoCount} foto)</span>}
            </CheckLabel>
          </div>

          <div>
            <h3 className="mb-1 text-note font-extrabold text-ink">ZIP foto evidence{parts.length > 1 ? ` (${parts.length} bagian, unduh satu per satu)` : ''}</h3>
            {photoCount === 0 ? <p className="text-note text-mute">Belum ada foto evidence di bulan ini.</p> : (
              <div className="flex flex-wrap gap-2">
                {parts.map(p => (
                  <button type="button" key={p.no} onClick={() => zipPart(p.no)} disabled={!!busy || p.photos === 0} className={BTN_SECONDARY}>
                    {doneParts.includes(p.no) ? <Check size={16} strokeWidth={3} aria-label="Sudah diunduh" className="text-ok-ink" /> : <Download size={16} aria-hidden />}
                    {busy === `zip-${p.no}` ? 'Menyiapkan ' : ''}
                    {parts.length > 1 ? `Bagian ${p.no}: ` : ''}{fmtDate(p.report.from)}{p.report.to !== p.report.from ? ` – ${fmtDate(p.report.to)}` : ''} · {p.photos} foto
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {progress && <p role="status" className="mt-2 text-note font-bold text-ink">{progress}</p>}
    </Section>
  );
}
