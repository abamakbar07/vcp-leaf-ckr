'use client';
// Report Monitoring Terpadu (format template SERRICO) + ZIP foto evidence, mengikuti filter tanggal / WH / RIT dashboard.
import { useState } from 'react';
import { FileArchive, FileSpreadsheet } from 'lucide-react';
import { Section } from '@/components/dashboard/StatCard';
import { BTN_SECONDARY, CHECK_ROW } from '@/components/ui/styles';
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

  return (
    <Section title="Report monitoring dan foto evidence"
      hint={<>Format <b>EVIDENCE MONITORING MATERIAL</b>: 1 baris per PO + RIT dengan data monitoring (SKU, kain mori, serrico trap, beetle), foto tiap tahap, dan catatan foto yang belum ada.
        ZIP berisi semua foto asli per PO plus file Excel-nya. Mengikuti filter dashboard: <b>{filterText}</b>.</>}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className={`${CHECK_ROW} max-sm:w-full`}>
          <input type="checkbox" checked={withPhotos} onChange={e => setWithPhotos(e.target.checked)} disabled={!!busy} className="h-5 w-5 accent-ink" />
          Tampilkan foto di Excel
        </label>
        <button type="button" onClick={() => run('excel')} disabled={!!busy} className={`${BTN_SECONDARY} max-sm:w-full`}>
          <FileSpreadsheet size={16} aria-hidden />{busy === 'excel' ? 'Menyiapkan...' : 'Unduh report Excel'}
        </button>
        <button type="button" onClick={() => run('zip')} disabled={!!busy} className={`${BTN_SECONDARY} max-sm:w-full`}>
          <FileArchive size={16} aria-hidden />{busy === 'zip' ? 'Menyiapkan...' : 'Unduh ZIP foto + report'}
        </button>
        {progress && <span role="status" className="text-note font-semibold text-mute">{progress}</span>}
      </div>
    </Section>
  );
}
