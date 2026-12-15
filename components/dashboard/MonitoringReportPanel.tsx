'use client';
// Report Monitoring Terpadu (format template SERRICO) + ZIP foto evidence, mengikuti filter tanggal / WH / RIT dashboard.
import { useState } from 'react';
import type { ToastType } from '@/components/ui/Toast';
import { fmtDate, fmtEta } from '@/config/reportShare';
import {
  downloadMonitoringExcel, downloadMonitoringZip, fetchMonitoringReport, reportPhotoUrls,
} from '@/lib/monitoringReportExport';

interface Props {
  date: string;
  wh: string;
  rit: string;
  notify: (msg: string, type?: ToastType) => void;
}

const BIG_ZIP_PHOTOS = 600; // konfirmasi dulu kalau foto sangat banyak (unduhan besar di HP)

export default function MonitoringReportPanel({ date, wh, rit, notify }: Props) {
  const [withPhotos, setWithPhotos] = useState(true);
  const [busy, setBusy] = useState<null | 'excel' | 'zip'>(null);
  const [progress, setProgress] = useState('');

  const onProgress = (text: string, done?: number, total?: number) =>
    setProgress(total ? `${text} ${done ?? 0}/${total}${text === 'Menyusun ZIP' ? '%' : ''}` : `${text}...`);

  const filterText = `${fmtDate(date)} · WH ${wh === 'ALL' ? 'semua' : wh} · RIT ${rit === 'ALL' ? 'semua' : fmtEta(rit)}`;

  const run = async (kind: 'excel' | 'zip') => {
    if (!date) return notify('⚠️ Pilih tanggal dulu.', 'warning');
    setBusy(kind);
    setProgress('Mengambil data...');
    try {
      const r = await fetchMonitoringReport(date, wh, rit);
      if (r.rows.length === 0) throw new Error('Tidak ada order pada tanggal / filter ini.');
      if (kind === 'excel') {
        const { failed } = await downloadMonitoringExcel(r, withPhotos, onProgress);
        notify(failed > 0 ? `⚠️ Report diunduh, ${failed} foto gagal dimuat (tetap ada link-nya).` : `✅ Report monitoring ${r.rows.length} PO diunduh.`, failed > 0 ? 'warning' : 'success');
      } else {
        const n = reportPhotoUrls(r).length;
        if (n > BIG_ZIP_PHOTOS && !window.confirm(`Ada ${n} foto (perkiraan ±${Math.round(n * 0.12)} MB). Lanjut unduh ZIP?`)) return;
        const { photos, failed } = await downloadMonitoringZip(r, onProgress);
        notify(failed > 0 ? `⚠️ ZIP diunduh (${photos} foto), ${failed} foto gagal: lihat FOTO_GAGAL_DIUNDUH.txt.` : `✅ ZIP ${photos} foto + report diunduh.`, failed > 0 ? 'warning' : 'success');
      }
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(null); setProgress(''); }
  };

  const btn = 'min-h-10 px-3 rounded-md text-white font-bold text-xs disabled:opacity-60';

  return (
    <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
      <h2 className="font-bold text-gray-900 mb-0.5">🧾 Report Monitoring Terpadu &amp; Foto Evidence</h2>
      <p className="text-xs text-gray-500 mb-3">
        Format <b>EVIDENCE MONITORING MATERIAL</b>: 1 baris per PO + RIT berisi data monitoring (SKU, kain mori, serrico trap, beetle),
        foto preparation, foto sebelum loading, foto armada sebelum/setelah muat, dan catatan foto yang belum ada.
        ZIP berisi semua foto asli per PO (nama file sesuai kolom) plus file Excel report-nya.
        Mengikuti filter dashboard: <b>{filterText}</b>.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 mr-2">
          <input type="checkbox" checked={withPhotos} onChange={e => setWithPhotos(e.target.checked)} disabled={!!busy} />
          Tampilkan foto di Excel
        </label>
        <button onClick={() => run('excel')} disabled={!!busy} className={`${btn} bg-green-700`}>
          {busy === 'excel' ? '⏳ Menyiapkan...' : '📊 Download Report Excel'}
        </button>
        <button onClick={() => run('zip')} disabled={!!busy} className={`${btn} bg-blue-700`}>
          {busy === 'zip' ? '⏳ Menyiapkan...' : '🗂️ Download ZIP Foto + Report'}
        </button>
        {progress && <span className="text-xs text-gray-600 font-semibold">{progress}</span>}
      </div>
    </section>
  );
}
