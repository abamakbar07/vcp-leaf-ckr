'use client';
// Tab "Rekap" (Admin): rekap harian untuk WhatsApp/email, download semua foto (ZIP per kedatangan), export Excel.
import { useState } from 'react';
import {
  DIRECTION_SHORT, DOCK_STATUS_LABEL, MATERIAL_LABEL, PHOTO_LABEL, addDays, planDiffLabel, wibDate,
} from '@/config/dockTimeslot';
import { fmtDate, fmtDateTime, fmtEta } from '@/config/reportShare';
import { copyFromPromise, copyText } from '@/lib/clipboard';
import { writeWorkbook } from '@/lib/excel';
import type { ArrivalItem, DockPhoto, PlanItem } from '@/lib/dock/types';
import { BTN, INPUT, PlanDiffBadge, StatusBadge, api, timeWib, type Notify } from './ui';

interface RecapArrival extends ArrivalItem { photos: DockPhoto[]; reportUrl: string | null }
interface Recap { date: string; message: string; arrivals: RecapArrival[]; notArrived: PlanItem[] }

const BUCKET = 'staging-evidence';
const storagePath = (url: string) => {
  const i = url.indexOf(`/public/${BUCKET}/`);
  return i < 0 ? null : decodeURIComponent(url.slice(i + `/public/${BUCKET}/`.length).split('?')[0]);
};
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');

function triggerDownload(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export default function DockRecap({ notify }: { notify: Notify }) {
  const [date, setDate] = useState(wibDate());
  const [recap, setRecap] = useState<Recap | null>(null);
  const [busy, setBusy] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);

  const fetchRecap = () => api<Recap>('/api/dock/recap', { method: 'POST', json: { date } });

  // Clipboard dipanggil di event klik (syarat Safari iOS), isinya menyusul
  const prepareAndCopy = async () => {
    setBusy(true);
    const req = fetchRecap();
    const copied = copyFromPromise(req.then(r => r.message));
    try {
      const r = await req;
      setRecap(r);
      const ok = await copied;
      notify(ok ? '✅ Rekap tersalin, siap di-paste ke WhatsApp / email.' : '⚠️ Rekap siap. Salin manual dari kotak di bawah.', ok ? 'success' : 'warning');
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  const ensure = async () => recap && recap.date === date ? recap : (async () => { const r = await fetchRecap(); setRecap(r); return r; })();

  const downloadZip = async () => {
    setBusy(true);
    try {
      const r = await ensure();
      const items = r.arrivals.flatMap(a => {
        const folder = safe(`${a.queue_no}_${a.vehicle_no}_${a.chamber || 'NA'}${a.dock_no ? `_D${a.dock_no}` : ''}`);
        const seen: Record<string, number> = {};
        return a.photos.map(p => {
          seen[p.category] = (seen[p.category] || 0) + 1;
          // Hanya URL publik bucket staging-evidence (path valid) yang diunduh
          return { url: storagePath(p.url) ? p.url : null, name: `${folder}/${String(seen[p.category]).padStart(2, '0')}_${p.category}.jpg` };
        });
      }).filter((x): x is { url: string; name: string } => !!x.url);
      if (items.length === 0) throw new Error('Belum ada foto di tanggal ini.');

      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      zip.file('REKAP.txt', r.message);
      let idx = 0, done = 0;
      setZipProgress({ done: 0, total: items.length });
      const worker = async () => {
        while (idx < items.length) {
          const it = items[idx++];
          // Bucket publik: unduh lewat URL publik (tanpa anon key)
          const res = await fetch(it.url, { cache: 'no-store' });
          const data = res.ok ? await res.blob() : null;
          if (!data || data.size === 0) throw new Error(`${it.name}: ${res.ok ? 'file kosong' : `HTTP ${res.status}`}`);
          zip.file(it.name, data);
          setZipProgress({ done: ++done, total: items.length });
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
      triggerDownload(await zip.generateAsync({ type: 'blob' }), `Foto_LoadingDock_${date}.zip`);
      notify(`✅ ${items.length} foto diunduh.`, 'success');
    } catch (e) {
      notify(`❌ Gagal membuat ZIP: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); setZipProgress(null); }
  };

  const exportExcel = async () => {
    setBusy(true);
    try {
      const r = await ensure();
      const t = (iso: string | null) => (iso ? fmtDateTime(iso) : '-');
      const rekap = r.arrivals.map((a, i) => ({
        'No': i + 1, 'Antrian': a.queue_no, 'Tgl Aktual': a.arrival_date, 'Tgl Rencana': a.plan?.plan_date || '-',
        'Selisih (hari)': a.planDayDiff ?? '-', 'Keterangan Rencana': a.plan ? planDiffLabel(a.planDayDiff) : 'Belum terhubung',
        'Jam Slot Rencana': a.plan?.slot_time ? fmtEta(a.plan.slot_time) : '-',
        'Kegiatan': DIRECTION_SHORT[a.direction], 'Jenis': MATERIAL_LABEL[a.material], 'Pemasok': a.vendor_name,
        'No. Kendaraan': a.vehicle_no, 'Sopir': a.driver_name, 'No. HP': a.driver_phone,
        'No. Kontainer': a.container_no || '-', 'No. Segel': a.seal_no || '-', 'No. DN': a.dn_no || '-', 'Rit ke-': a.trip_no ?? '-',
        'Chamber': a.chamber || '-', 'Dock': a.dock_no || '-', 'Status': DOCK_STATUS_LABEL[a.status],
        'Registrasi': t(a.registered_at), 'Gate OK': t(a.gate_checked_at), 'Gate oleh': a.gate_checked_by || '-',
        'Di Dock': t(a.docked_at), 'Mulai': t(a.process_started_at), 'Selesai': t(a.process_done_at), 'Keluar': t(a.departed_at),
        'Total Koli': a.total_koli ?? '-', 'Koli diisi oleh': a.total_koli_by || '-',
        'Foto Gate Kurang': a.gateMissing.map(k => PHOTO_LABEL[k]).join(', ') || '-', 'Jumlah Foto': a.photos.length,
        'Link Laporan': a.reportUrl || '-',
      }));
      const foto = r.arrivals.flatMap(a => a.photos.map(p => ({
        'Antrian': a.queue_no, 'No. Kendaraan': a.vehicle_no, 'Kategori': PHOTO_LABEL[p.category] || p.category,
        'Waktu': t(p.taken_at), 'Oleh': p.uploaded_by_name || '-', 'URL': p.url,
      })));
      const noShow = r.notArrived.map(p => ({
        'Tgl Rencana': p.plan_date, 'Jam': p.slot_time ? fmtEta(p.slot_time) : '-', 'Pemasok': p.vendor_name, 'Kegiatan': DIRECTION_SHORT[p.direction],
        'Jenis': MATERIAL_LABEL[p.material], 'No. Kontainer': p.container_no || '-', 'No. DN': p.dn_no || '-', 'Rit ke-': p.trip_no ?? '-',
        'Chamber': p.chamber || '-', 'Dock': p.dock_no || '-', 'Status': p.matchStatus === 'NO_SHOW' ? 'Tidak datang' : 'Belum datang',
      }));
      await writeWorkbook([
        { name: 'Rekap Kedatangan', rows: rekap.length ? rekap : [{ Keterangan: 'Tidak ada kedatangan' }] },
        { name: 'Foto Bukti', rows: foto.length ? foto : [{ Keterangan: 'Tidak ada foto' }] },
        { name: 'Rencana Belum Datang', rows: noShow.length ? noShow : [{ Keterangan: 'Semua rencana sudah datang' }] },
      ], `Rekap_LoadingDock_${date}.xlsx`);
    } catch (e) {
      notify(`❌ Gagal export: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  const shown = recap && recap.date === date ? recap : null;

  return (
    <div className="space-y-3">
      <section className="bg-white rounded-lg border border-gray-200 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setDate(d => addDays(d, -1))} className={`${BTN} border border-gray-300 bg-white`}>◀</button>
            <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={`${INPUT} w-40`} />
            <button type="button" onClick={() => setDate(d => addDays(d, 1))} className={`${BTN} border border-gray-300 bg-white`}>▶</button>
          </div>
          <button type="button" disabled={busy} onClick={prepareAndCopy} className={`${BTN} bg-emerald-700 text-white`}>📋 Salin rekap harian (WA)</button>
          <button type="button" disabled={busy} onClick={downloadZip} className={`${BTN} bg-gray-900 text-white`}>
            {zipProgress ? `⏳ ${zipProgress.done}/${zipProgress.total} foto` : '🗂️ Unduh semua foto (ZIP)'}
          </button>
          <button type="button" disabled={busy} onClick={exportExcel} className={`${BTN} bg-green-700 text-white`}>📊 Export Excel</button>
        </div>
        <p className="text-[11px] text-gray-500 mt-2">
          Rekap membuat link report publik untuk setiap kedatangan yang sudah punya foto. ZIP berisi folder per kedatangan
          (antrian_plat_chamber_dock) dengan foto bernama kategori, siap dilampirkan ke email.
        </p>
      </section>

      {shown && (
        <>
          <section className="bg-white rounded-lg border border-gray-200 p-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-extrabold">Pesan rekap {fmtDate(shown.date)}</h3>
              <button type="button" onClick={async () => { const ok = await copyText(shown.message); notify(ok ? '✅ Tersalin!' : '❌ Gagal menyalin', ok ? 'success' : 'error'); }}
                className={`${BTN} border border-gray-300 bg-white`}>📋 Salin lagi</button>
            </div>
            <textarea readOnly value={shown.message} rows={12} onFocus={e => e.currentTarget.select()}
              className="w-full text-xs font-mono border border-gray-300 rounded-md p-2 bg-gray-50" />
          </section>

          <section className="bg-white rounded-lg border border-gray-200 p-3">
            <h3 className="text-sm font-extrabold mb-2">Kedatangan ({shown.arrivals.length})</h3>
            <ul className="divide-y divide-gray-100">
              {shown.arrivals.map(a => (
                <li key={a.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-sm">{a.vehicle_no} <span className="text-gray-500 font-normal">{a.queue_no} · {timeWib(a.registered_at)}</span></div>
                    <div className="text-gray-600">{DIRECTION_SHORT[a.direction]} · {a.vendor_name} · {a.chamber || '-'} Dock {a.dock_no || '-'} · 📦 {a.total_koli ?? '–'} koli · 📷 {a.photos.length}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {a.plan ? <PlanDiffBadge diff={a.planDayDiff} /> : <span className="text-[10px] text-orange-700 font-bold">tanpa rencana</span>}
                    <StatusBadge status={a.status} />
                    {a.reportUrl && <a href={a.reportUrl} target="_blank" rel="noopener noreferrer" className="underline font-bold">laporan</a>}
                  </div>
                </li>
              ))}
            </ul>
            {shown.notArrived.length > 0 && (
              <div className="mt-3 text-xs">
                <div className="font-bold text-red-700 mb-1">Plan belum / tidak datang ({shown.notArrived.length})</div>
                <ul className="list-disc ml-5 text-gray-700">
                  {shown.notArrived.map(p => <li key={p.id}>{p.vendor_name || '-'} · Kontainer {p.container_no || '-'} · DN {p.dn_no || '-'} · Rit ke-{p.trip_no ?? '-'}</li>)}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
