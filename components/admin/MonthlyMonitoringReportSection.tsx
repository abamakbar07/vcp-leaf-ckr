'use client';
// Admin: Report Monitoring Terpadu (template SERRICO) + ZIP foto evidence BULANAN per warehouse.
// Data diambil sekali per bulan + WH; Excel bulanan (default tanpa foto, hanya link) dan ZIP foto dipecah per bagian
// supaya memori browser aman (semua foto 1 ZIP ada di RAM sebelum diunduh).
import { useMemo, useState } from 'react';
import type { ToastType } from '@/components/ui/Toast';
import { BTN, BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { fmtDate } from '@/config/reportShare';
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
    <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
      <h2 className="font-bold text-base text-gray-900 mb-0.5">🧾 Report Monitoring Terpadu &amp; Foto Evidence (Bulanan)</h2>
      <p className="text-xs text-gray-500 mb-3">
        Format <b>EVIDENCE MONITORING MATERIAL</b> untuk satu bulan per warehouse, dikelompokkan per tanggal order.
        ZIP berisi foto asli per tanggal &gt; PO (nama file sesuai kolom template) plus Excel bagian itu; kalau foto banyak,
        ZIP dipecah per rentang tanggal (maks ±{ZIP_PART_MAX_PHOTOS} foto per file).
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
        <div><label className={FIELD_LABEL}>Bulan</label>
          <input type="month" value={month} onChange={e => { setMonth(e.target.value); reset(); }} className={FIELD} disabled={!!busy} /></div>
        <div><label className={FIELD_LABEL}>Warehouse</label>
          <select value={wh} onChange={e => { setWh(e.target.value); reset(); }} className={FIELD} disabled={!!busy}>
            {whs.map(x => <option key={x} value={x}>{x}</option>)}
            <option value="ALL">-- SEMUA WH --</option>
          </select></div>
        <div className="col-span-2 md:col-span-2">
          <button onClick={prepare} disabled={!!busy} className={`${BTN_PRIMARY} w-full md:w-auto`}>
            {busy === 'prepare' ? '⏳ Mengambil data...' : '🔎 Siapkan Report'}
          </button>
        </div>
      </div>

      {report && report.rows.length > 0 && (
        <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-3">
          <p className="text-xs font-semibold text-gray-700">
            {fmtDate(report.from)} s.d. {fmtDate(report.to)} · WH {report.wh === 'ALL' ? 'semua' : report.wh} ·{' '}
            <b>{report.rows.length} PO</b> di {days} tanggal · <b>{photoCount} foto</b> (±{Math.round(photoCount * 0.12)} MB)
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 mr-2">
              <input type="checkbox" checked={withPhotos} onChange={e => setWithPhotos(e.target.checked)} disabled={!!busy} />
              Tampilkan foto di Excel {photoCount > ZIP_PART_MAX_PHOTOS && <span className="text-amber-700">(lama, {photoCount} foto)</span>}
            </label>
            <button onClick={excel} disabled={!!busy} className={`${BTN} bg-green-700 text-white`}>
              {busy === 'excel' ? '⏳ Menyiapkan...' : '📊 Download Excel Bulanan'}
            </button>
          </div>

          <div>
            <p className="text-xs font-bold text-gray-500 mb-1">ZIP foto evidence{parts.length > 1 ? ` (${parts.length} bagian, unduh satu per satu)` : ''}</p>
            {photoCount === 0 ? <p className="text-xs text-gray-500">Belum ada foto evidence di bulan ini.</p> : (
              <div className="flex flex-wrap gap-2">
                {parts.map(p => (
                  <button key={p.no} onClick={() => zipPart(p.no)} disabled={!!busy || p.photos === 0} className={BTN_SECONDARY}>
                    {busy === `zip-${p.no}` ? '⏳' : doneParts.includes(p.no) ? '✅' : '🗂️'}{' '}
                    {parts.length > 1 ? `Bagian ${p.no}: ` : ''}{fmtDate(p.report.from)}{p.report.to !== p.report.from ? ` – ${fmtDate(p.report.to)}` : ''} · {p.photos} foto
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {progress && <p className="mt-2 text-xs text-gray-600 font-semibold">{progress}</p>}
    </section>
  );
}
