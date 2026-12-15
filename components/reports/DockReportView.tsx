// Report evidence publik untuk 1 kedatangan di loading dock (dirender oleh app/r/[token]/page.tsx, server component)
import { PUBLIC_REFRESH_SECONDS, fmtDate, fmtDateTime } from '@/config/reportShare';
import { DOCK_STATUS_BADGE_CLS, fmtKoli, GATE_PHOTOS, PROCESS_PHOTOS, planDiffCls } from '@/config/dockTimeslot';
import type { DockReport, DockReportPhoto } from '@/lib/reports/dockReport';
import PhotoGallery, { type GalleryGroup } from '@/components/reports/PhotoGallery';
import AutoRefresh from '@/components/reports/AutoRefresh';
import CollapsingHeader, { ScrollTopButton, SectionNav } from '@/components/reports/CollapsingHeader';

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3 scroll-mt-28">
      <h2 className="font-bold text-sm mb-3">{title}</h2>
      {children}
    </section>
  );
}

const toItem = (p: DockReportPhoto) => ({ url: p.url, label: p.label, caption: p.takenAt ? fmtDateTime(p.takenAt) : '' });

function groups(r: DockReport): GalleryGroup[] {
  const gate = r.photos.filter(p => p.group === 'GATE');
  const proc = r.photos.filter(p => p.group === 'PROCESS');
  return [
    { title: `1. Bukti pemeriksaan gate (${GATE_PHOTOS.length} kategori)`, photos: gate.map(toItem) },
    { title: `2. Proses ${r.activity.toLowerCase()} (${PROCESS_PHOTOS.length - 1} tahap)`, photos: proc.map(toItem) },
  ];
}

export default function DockReportView({ r }: { r: DockReport }) {
  const rows: [string, string][] = [
    ['Antrian', r.queueNo],
    ['Tanggal datang', fmtDate(r.date)],
    ['Kegiatan', `${r.activity} · ${r.material}`],
    ['Pemasok', r.vendor || '-'],
    ['No. Kendaraan', r.vehicle],
    ['Sopir', [r.driver, r.driverPhone].filter(Boolean).join(' · ')],
    ['No. Kontainer', r.containerNo || '-'],
    ['No. Segel', r.sealNo || '-'],
    ['No. DN', r.dnNo || '-'],
    ['Rit ke-', r.trip || '-'],
    ['Total koli', r.totalKoli === null ? 'Belum diisi' : fmtKoli(r.totalKoli)],
  ];
  const place = [r.chamber, r.dock && `Dock ${r.dock}`].filter(Boolean).join(' · ');

  return (
    <>
      <CollapsingHeader compact={(
        <>
          <div className="flex items-center justify-between gap-2">
            <ScrollTopButton className="flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500 leading-none">Bukti {r.activity === 'BONGKAR' ? 'Bongkar' : 'Muat'} · Dock</span>
              <span className="block font-extrabold text-sm leading-tight truncate">{r.vehicle}</span>
            </ScrollTopButton>
            <span className={`flex-none px-2 py-0.5 rounded-md text-[11px] font-extrabold ${DOCK_STATUS_BADGE_CLS[r.status]}`}>{r.stageLabel}</span>
          </div>
          <div className="text-[11px] text-gray-600 truncate tabular-nums mt-0.5">
            {[place, r.totalKoli !== null && `📦 ${fmtKoli(r.totalKoli)}`, `📷 ${r.photoCount}`, r.lastUpdated ? `diperbarui ${fmtDateTime(r.lastUpdated)}` : ''].filter(Boolean).join(' · ')}
          </div>
          <SectionNav items={[['timeline', 'Riwayat'], ['foto', `Foto (${r.photoCount})`]]} />
        </>
      )} full={(
      <header className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">Laporan Bukti {r.activity === 'BONGKAR' ? 'Bongkar' : 'Muat'} · Loading Dock</div>
            <h1 className="text-lg font-extrabold leading-tight">{r.vehicle}</h1>
            <div className="text-sm font-bold text-indigo-800">{place || 'Chamber / dock belum ditentukan'}</div>
          </div>
          <span className={`flex-none px-2.5 py-1 rounded-md text-xs font-extrabold ${DOCK_STATUS_BADGE_CLS[r.status]}`}>{r.stageLabel}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
          <span className="text-gray-500">Rencana:</span>
          {r.planDate ? (
            <>
              <strong>{fmtDate(r.planDate)}</strong>
              <span className={`px-2 py-0.5 rounded font-bold ${planDiffCls(r.planDayDiff)}`}>{r.planDiffLabel}</span>
            </>
          ) : <span className="text-gray-500">belum terhubung ke rencana</span>}
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k}><dt className="text-[11px] text-gray-500">{k}</dt><dd className="font-bold break-words">{v}</dd></div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-gray-100">
          <span className="text-xs text-gray-600">Terakhir diperbarui: <strong>{r.lastUpdated ? fmtDateTime(r.lastUpdated) : '-'}</strong></span>
          <AutoRefresh seconds={PUBLIC_REFRESH_SECONDS} />
        </div>
      </header>
      )} />

      <Section id="timeline" title={`Riwayat Proses · foto gate wajib ${r.gateDone}/${r.gateRequired}`}>
        <ol className="relative border-l-2 border-gray-200 ml-2">
          {r.timeline.map(t => (
            <li key={t.key} className="ml-4 pb-3 last:pb-0">
              <span className={`absolute -left-[9px] mt-1 w-4 h-4 rounded-full border-2 ${t.done ? 'bg-green-600 border-green-600' : 'bg-white border-gray-300'}`} />
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className={`text-sm font-bold ${t.done ? 'text-gray-900' : 'text-gray-400'}`}>{t.label}</span>
                <span className="text-xs text-gray-500 tabular-nums">{t.at ? fmtDateTime(t.at) : t.done ? '' : 'Belum'}</span>
              </div>
              {t.detail && <div className="text-xs text-gray-500">{t.detail}</div>}
            </li>
          ))}
        </ol>
      </Section>

      <Section id="foto" title={`Foto Bukti (${r.photoCount})`}>
        <PhotoGallery groups={groups(r)} />
      </Section>

      <footer className="text-center text-[11px] text-gray-400 py-4">
        Data diambil langsung dari sistem ASSA VCP. Halaman memuat ulang otomatis tiap {PUBLIC_REFRESH_SECONDS} detik.
      </footer>
    </>
  );
}
