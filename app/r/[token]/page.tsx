// Halaman report evidence PUBLIK (tanpa login): /r/<token>
// Data selalu diambil langsung dari DB per request, jadi foto/status baru langsung tampil tanpa generate ulang link.
import { Suspense, cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { notFound } from 'next/navigation';
import {
  PUBLIC_REFRESH_SECONDS, REPORT_PATH_PREFIX, fmtDate, fmtDateTime, fmtEta,
} from '@/config/reportShare';
import type { SfpWeighingSummary } from '@/lib/reports/sfpWeighingReport';
import { STAGE_TONE } from '@/components/dashboard/tones';
import { Meter, StatusChip } from '@/components/ui/status';
import { ACT_SECONDARY } from '@/components/ui/styles';
import { ReportFacts, ReportFooter, ReportFrame, ReportSection, ReportTimeline, WeighingCounts } from '@/components/reports/ReportParts';
import { baseUrl, recordView, resolveToken } from '@/lib/reports/shareLinks';
import { loadDispatchReport, loadOrderReport, type EvidenceReport, type Progress } from '@/lib/reports/evidenceData';
import type { EvidencePhoto, PreloadInfo } from '@/lib/reports/shipmentData';
import { loadDockReport, type DockReport } from '@/lib/reports/dockReport';
import PhotoGallery, { type GalleryGroup } from '@/components/reports/PhotoGallery';
import DockReportView from '@/components/reports/DockReportView';
import AutoRefresh from '@/components/reports/AutoRefresh';
import CollapsingHeader, { ScrollTopButton, SectionNav } from '@/components/reports/CollapsingHeader';

const BOT_UA = /bot|crawler|spider|preview|WhatsApp|facebookexternalhit|TelegramBot|Slackbot|Discordbot/i;

// Satu kali query per request (dipakai generateMetadata dan halaman)
const getReport = cache(async (token: string) => {
  const link = await resolveToken(token);
  if (!link) return null;
  const report: EvidenceReport | DockReport | null = link.scope === 'order'
    ? await loadOrderReport(link.po_number as string, link.arrival_time as string)
    : link.scope === 'dock'
      ? await loadDockReport(Number(link.dock_arrival_id))
      : await loadDispatchReport(Number(link.dispatch_id));
  return report ? { link, report } : null;
});

const titleOf = (r: EvidenceReport | DockReport) =>
  r.kind === 'dock'
    ? `Bukti ${r.activity === 'BONGKAR' ? 'Bongkar' : 'Muat'} ${r.vehicle} · ${[r.chamber, r.dock && `Dock ${r.dock}`].filter(Boolean).join(' ') || r.queueNo}`
    : r.kind === 'order'
    ? `Bukti PO ${r.po}${r.wh ? ` · ${r.wh}` : ''} · ETA ${fmtEta(r.eta)}`
    : `Bukti Armada ${[r.wh, fmtDate(r.date), `ETA ${fmtEta(r.eta)}`].filter(Boolean).join(' · ')}`;

export async function generateMetadata({ params }: PageProps<'/r/[token]'>): Promise<Metadata> {
  const { token } = await params;
  const robots = { index: false, follow: false };
  const data = await getReport(token);
  if (!data) return { title: 'Tautan laporan tidak tersedia', robots };

  const r = data.report;
  const title = titleOf(r);
  const description = [
    `Status: ${r.stageLabel}`,
    r.kind !== 'dock' && r.wh && `WH ${r.wh}`,
    r.date && `Tgl ${fmtDate(r.date)}`,
    r.vehicle && `Armada ${r.vehicle}`,
    r.kind === 'dock' && r.vendor && `Pemasok ${r.vendor}`,
    `${r.photoCount} foto bukti`,
    r.lastUpdated && `Diperbarui ${fmtDateTime(r.lastUpdated)}`,
  ].filter(Boolean).join(' · ');
  const image = r.photos[0]?.url || '/assa-logo.jpg';

  return {
    metadataBase: new URL(baseUrl()),
    title, description, robots,
    openGraph: { title, description, type: 'website', siteName: 'ASSA VCP', locale: 'id_ID', images: [{ url: image, alt: title }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

export default function ReportPage({ params }: PageProps<'/r/[token]'>) {
  return (
    <ReportFrame>
      <Suspense fallback={<Skeleton />}>
        {params.then(({ token }) => <ReportContent token={token} />)}
      </Suspense>
    </ReportFrame>
  );
}

async function ReportContent({ token }: { token: string }) {
  const data = await getReport(token);
  if (!data) notFound();
  const { link, report: r } = data;

  // Hitung view hanya untuk pembukaan halaman oleh orang: bukan bot preview, bukan auto-refresh (request RSC)
  const h = await headers();
  if (!BOT_UA.test(h.get('user-agent') || '') && !h.get('rsc')) after(() => recordView(link).catch(() => undefined));

  if (r.kind === 'dock') return <DockReportView r={r} />;

  return (
    <>
      <CollapsingHeader full={<Header r={r} />} compact={<CompactHeader r={r} />} />
      <ReportSection id="progres" title="Progres">
        <ProgressBlock p={r.progress} />
        {r.kind === 'dispatch' && <PoList r={r} />}
        {r.kind === 'order' && <div className="mt-4 border-t border-line pt-3"><PreloadLine p={r.preload} /></div>}
      </ReportSection>
      {r.kind === 'order' && r.weighing && <WeighingBlock token={token} s={r.weighing} />}
      <ReportSection id="timeline" title="Riwayat proses">
        <ReportTimeline items={r.timeline} />
      </ReportSection>
      <ReportSection id="foto" title={`Foto bukti (${r.photoCount})`}>
        <PhotoGallery groups={galleryGroups(r)} />
      </ReportSection>
      <ReportFooter />
    </>
  );
}

function Header({ r }: { r: EvidenceReport }) {
  const rows: [string, string][] = r.kind === 'order'
    ? [['No. PO', r.po], ['WH', r.wh || '-'], ['Tanggal', fmtDate(r.date)], ['ETA', fmtEta(r.eta)], ['Rit', r.ritLabel || fmtEta(r.eta)], ['Armada', r.vehicle || '-'], ...(r.container ? [['Kontainer', r.container] as [string, string]] : []), ['Blend / Tujuan', r.blend || '-']]
    : [['Armada', r.vehicle || '-'], ...(r.container ? [['Kontainer', r.container] as [string, string]] : []), ['Rit', r.ritLabel || fmtEta(r.eta)], ['Jumlah PO', String(r.orders.length)]];
  // Laporan armada: WH, tanggal & ETA jadi sorotan utama (bukan nomor mobil)
  const highlight: [string, string][] = [['WH', r.wh || '-'], ['Tanggal', fmtDate(r.date)], ['ETA', fmtEta(r.eta)]];
  return (
    <header className="mb-8">
      <div className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-note font-semibold text-mute">{r.kind === 'order' ? 'Laporan bukti pengiriman' : 'Laporan bukti armada'}</p>
          <StatusChip tone={STAGE_TONE[r.stage]} className="shrink-0 !text-body">{r.stageLabel}</StatusChip>
        </div>
        {r.kind === 'order' && <h1 className="mt-1 break-words text-head font-extrabold tracking-tight">PO {r.po}{r.wh && <span className="ml-2 text-title text-mute">{r.wh}</span>}</h1>}
      </div>
      {r.kind !== 'order' && (
        <>
          <h1 className="sr-only">{`${r.wh || ''} ${fmtDate(r.date)} ETA ${fmtEta(r.eta)}`}</h1>
          <div aria-hidden className="mb-4 grid grid-cols-[auto_1fr_auto] gap-x-6 border-y-[3px] border-ink py-2">
            {highlight.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <div className="text-note text-mute">{k}</div>
                <div className="break-words text-title font-extrabold tabular-nums sm:text-head">{v}</div>
              </div>
            ))}
          </div>
        </>
      )}
      <ReportFacts rows={rows} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-note text-mute">Terakhir diperbarui: <strong className="text-ink">{r.lastUpdated ? fmtDateTime(r.lastUpdated) : '-'}</strong></span>
        <AutoRefresh seconds={PUBLIC_REFRESH_SECONDS} />
      </div>
    </header>
  );
}

function CompactHeader({ r }: { r: EvidenceReport }) {
  const title = r.kind === 'order' ? [`PO ${r.po}`, r.wh].filter(Boolean).join(' · ') : [r.wh, fmtDate(r.date), `ETA ${fmtEta(r.eta)}`].filter(Boolean).join(' · ');
  const info = [
    r.kind === 'order' ? `ETA ${fmtEta(r.eta)}` : '',
    r.kind === 'order' ? r.vehicle : r.kind === 'dispatch' ? [r.vehicle, `${r.orders.length} PO`].filter(Boolean).join(' · ') : '',
    r.container,
    `${r.photoCount} foto`,
    r.lastUpdated ? `diperbarui ${fmtDateTime(r.lastUpdated)}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <ScrollTopButton className="flex-1">
          <span className="block text-note text-mute">{r.kind === 'order' ? 'Bukti Pengiriman' : 'Bukti Armada'}</span>
          <span className="block truncate text-body font-extrabold">{title}</span>
        </ScrollTopButton>
        <StatusChip tone={STAGE_TONE[r.stage]}>{r.stageLabel}</StatusChip>
      </div>
      <div className="truncate text-note text-mute tabular-nums">{info}</div>
      <SectionNav items={[['progres', 'Progres'], ...(r.kind === 'order' && r.weighing ? [['timbang', 'Timbang'] as [string, string]] : []), ['timeline', 'Riwayat'], ['foto', `Foto (${r.photoCount})`]]} />
    </>
  );
}

// Penimbangan box (order WH SFP): ringkasan + tombol ke halaman evidence penimbangan
function WeighingBlock({ token, s }: { token: string; s: SfpWeighingSummary }) {
  const any = s.boxes > 0 || s.photosWeight + s.photosBottom > 0;
  return (
    <ReportSection id="timbang" title="Penimbangan box">
      {any ? (
        <>
          <WeighingCounts boxes={s.boxes} ok={s.ok} notOk={s.notOk} />
          <p className="mb-3 text-note text-mute">Foto timbangan <strong className="text-ink">{s.photosWeight}</strong> · foto bottom <strong className="text-ink">{s.photosBottom}</strong>{s.photosWeight + s.photosBottom === 0 ? ' (belum ada foto)' : ''}</p>
          <a href={`${REPORT_PATH_PREFIX}${token}/timbang`} className={`${ACT_SECONDARY} report-no-print`}>Lihat evidence penimbangan</a>
        </>
      ) : (
        <p className="text-body text-mute">Tidak ada penimbangan untuk PO ini.</p>
      )}
    </ReportSection>
  );
}

function Bar({ label, value, total, sub }: { label: string; value: number; total: number; sub: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="report-keep">
      <div className="flex items-baseline justify-between text-body font-bold"><span>{label}</span><span className="tabular-nums">{pct}%</span></div>
      <Meter value={value} total={total} className="my-1 h-2.5" />
      <div className="text-note text-mute tabular-nums">{sub}</div>
    </div>
  );
}

function ProgressBlock({ p }: { p: Progress }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 print:grid-cols-2">
      <Bar label="Scan monitoring" value={p.scanned} total={p.target} sub={`${p.scanned} / ${p.target} CT · ${p.boxes} boks`} />
      <Bar label="Muat ke truk" value={p.loaded} total={p.target} sub={`${p.loaded} / ${p.target} CT · ${p.loadedBoxes}/${p.boxes} boks`} />
    </div>
  );
}

function PoList({ r }: { r: Extract<EvidenceReport, { kind: 'dispatch' }> }) {
  return (
    <ul className="mt-4 border-t border-line">
      {r.orders.map(o => (
        <li key={o.po} className="report-keep flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-line py-2.5">
          <div className="min-w-0">
            <div className="break-words text-body font-bold">PO {o.po}</div>
            <div className="text-note text-mute tabular-nums">{o.blend || '-'} · muat {o.progress.loaded}/{o.progress.target} CT · {o.photos.length} foto</div>
            <PreloadLine p={o.preload} />
          </div>
          <StatusChip tone={STAGE_TONE[o.stage]}>{o.stageLabel}</StatusChip>
        </li>
      ))}
    </ul>
  );
}

function PreloadLine({ p }: { p: PreloadInfo | null }) {
  if (!p) return <div className="text-note text-mute">Pre-loading: belum dicek</div>;
  return (
    <div className="text-note text-mute">
      Pre-loading: <strong className="text-ink">{p.complete ? 'lengkap' : 'sebagian'}</strong>
      {p.kainMori ? <> · kain mori {p.kainMori}</> : null}
      {' · '}beetle <strong className={p.beetle > 0 ? 'text-bad-ink' : 'text-ink'}>{p.beetle}</strong>
    </div>
  );
}

function galleryGroups(r: EvidenceReport): GalleryGroup[] {
  const toItem = (p: EvidencePhoto) => ({
    url: p.url,
    label: p.po ? `PO ${p.po} · ${p.label}` : p.label,
    caption: p.takenAt ? fmtDateTime(p.takenAt) : '',
  });
  const by = (s: EvidencePhoto['stage']) => r.photos.filter(p => p.stage === s).map(toItem);
  return [
    { title: '1. Bukti staging (monitoring)', photos: by('MONITORING') },
    { title: '2. Monitoring kain mori sebelum muat (per PO)', photos: by('PRELOAD') },
    { title: '3. Armada sebelum muat (trap & kondisi kontainer)', photos: [...by('TRAP_BEFORE'), ...by('CONTAINER_BEFORE')] },
    { title: '4. Armada setelah muat (trap & kondisi kontainer)', photos: [...by('TRAP_AFTER'), ...by('CONTAINER_AFTER')] },
    { title: '5. Surat jalan & bukti lainnya', photos: by('DOCUMENT') },
  ];
}

function Skeleton() {
  return (
    <div className="space-y-8" role="status">
      <p className="text-note text-mute">Memuat laporan...</p>
      <div className="h-40 bg-soft" />
      <div className="h-24 bg-soft" />
      <div className="h-64 bg-soft" />
    </div>
  );
}
