// Report evidence publik untuk 1 kedatangan di loading dock (dirender oleh app/r/[token]/page.tsx, server component)
import { PUBLIC_REFRESH_SECONDS, fmtDate, fmtDateTime } from '@/config/reportShare';
import { StatusChip } from '@/components/ui/status';
import { DOCK_TONE, planDiffTone } from '@/components/dashboard/tones';
import { fmtKoli, GATE_PHOTOS, PROCESS_PHOTOS } from '@/config/dockTimeslot';
import type { DockReport, DockReportPhoto } from '@/lib/reports/dockReport';
import PhotoGallery, { type GalleryGroup } from '@/components/reports/PhotoGallery';
import { ReportFacts, ReportFooter, ReportSection, ReportTimeline } from '@/components/reports/ReportParts';
import AutoRefresh from '@/components/reports/AutoRefresh';
import CollapsingHeader, { ScrollTopButton, SectionNav } from '@/components/reports/CollapsingHeader';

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
              <span className="block text-note text-mute">Bukti {r.activity === 'BONGKAR' ? 'Bongkar' : 'Muat'} · Dock</span>
              <span className="block truncate text-body font-extrabold">{r.vehicle}</span>
            </ScrollTopButton>
            <StatusChip tone={DOCK_TONE[r.status]}>{r.stageLabel}</StatusChip>
          </div>
          <div className="truncate text-note text-mute tabular-nums">
            {[place, r.totalKoli !== null && fmtKoli(r.totalKoli), `${r.photoCount} foto`, r.lastUpdated ? `diperbarui ${fmtDateTime(r.lastUpdated)}` : ''].filter(Boolean).join(' · ')}
          </div>
          <SectionNav items={[['timeline', 'Riwayat'], ['foto', `Foto (${r.photoCount})`]]} />
        </>
      )} full={(
      <header className="mb-8">
        <div className="flex items-center justify-between gap-3">
          <p className="text-note font-semibold text-mute">Laporan bukti {r.activity === 'BONGKAR' ? 'bongkar' : 'muat'} · Loading Dock</p>
          <StatusChip tone={DOCK_TONE[r.status]} className="shrink-0 !text-body">{r.stageLabel}</StatusChip>
        </div>
        <h1 className="mt-1 text-head font-extrabold tracking-tight">{r.vehicle}</h1>
        <p className="text-body font-bold">{place || 'Chamber / dock belum ditentukan'}</p>

        <div className="my-4 flex flex-wrap items-center gap-2 border-y border-line py-2 text-note">
          <span className="text-mute">Rencana:</span>
          {r.planDate ? (
            <>
              <strong>{fmtDate(r.planDate)}</strong>
              <StatusChip tone={planDiffTone(r.planDayDiff)}>{r.planDiffLabel}</StatusChip>
            </>
          ) : <span className="text-mute">belum terhubung ke rencana</span>}
        </div>

        <ReportFacts rows={rows} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-note text-mute">Terakhir diperbarui: <strong className="text-ink">{r.lastUpdated ? fmtDateTime(r.lastUpdated) : '-'}</strong></span>
          <AutoRefresh seconds={PUBLIC_REFRESH_SECONDS} />
        </div>
      </header>
      )} />

      <ReportSection id="timeline" title={`Riwayat proses · foto gate wajib ${r.gateDone}/${r.gateRequired}`}>
        <ReportTimeline items={r.timeline} />
      </ReportSection>

      <ReportSection id="foto" title={`Foto bukti (${r.photoCount})`}>
        <PhotoGallery groups={groups(r)} />
      </ReportSection>

      <ReportFooter />
    </>
  );
}
