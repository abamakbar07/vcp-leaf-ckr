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
import { STAGE_BADGE_CLS } from '@/lib/stage';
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
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <div className="max-w-2xl mx-auto p-3 sm:p-5">
        <Suspense fallback={<Skeleton />}>
          {params.then(({ token }) => <ReportContent token={token} />)}
        </Suspense>
      </div>
    </main>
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
      <Section id="progres" title="Progres">
        <ProgressBlock p={r.progress} />
        {r.kind === 'dispatch' && <PoList r={r} />}
        {r.kind === 'order' && <div className="mt-3 pt-3 border-t border-gray-100"><PreloadLine p={r.preload} /></div>}
      </Section>
      {r.kind === 'order' && r.weighing && <WeighingBlock token={token} s={r.weighing} />}
      <Section id="timeline" title="Riwayat Proses">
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
        <PhotoGallery groups={galleryGroups(r)} />
      </Section>
      <footer className="text-center text-[11px] text-gray-400 py-4">
        Data diambil langsung dari sistem ASSA VCP. Halaman memuat ulang otomatis tiap {PUBLIC_REFRESH_SECONDS} detik.
      </footer>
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
    <header className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">{r.kind === 'order' ? 'Laporan Bukti Pengiriman' : 'Laporan Bukti Armada'}</div>
          {r.kind === 'order' && <h1 className="text-lg font-extrabold leading-tight">PO {r.po}{r.wh && <span className="ml-2 align-middle px-1.5 py-0.5 rounded bg-gray-900 text-white text-xs font-extrabold">{r.wh}</span>}</h1>}
        </div>
        <span className={`flex-none px-2.5 py-1 rounded-md text-xs font-extrabold ${STAGE_BADGE_CLS[r.stage]}`}>{r.stageLabel}</span>
      </div>
      {r.kind !== 'order' && (
        <>
          <h1 className="sr-only">{`${r.wh || ''} ${fmtDate(r.date)} ETA ${fmtEta(r.eta)}`}</h1>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {highlight.map(([k, v]) => (
              <div key={k} className="rounded-lg bg-gray-900 text-white px-2.5 py-2 min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-300">{k}</div>
                <div className="text-lg sm:text-xl font-extrabold leading-tight tabular-nums break-words">{v}</div>
              </div>
            ))}
          </div>
        </>
      )}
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
  );
}

function CompactHeader({ r }: { r: EvidenceReport }) {
  const title = r.kind === 'order' ? [`PO ${r.po}`, r.wh].filter(Boolean).join(' · ') : [r.wh, fmtDate(r.date), `ETA ${fmtEta(r.eta)}`].filter(Boolean).join(' · ');
  const info = [
    r.kind === 'order' ? `ETA ${fmtEta(r.eta)}` : '',
    r.kind === 'order' ? r.vehicle : r.kind === 'dispatch' ? [r.vehicle, `${r.orders.length} PO`].filter(Boolean).join(' · ') : '',
    r.container,
    `📷 ${r.photoCount}`,
    r.lastUpdated ? `diperbarui ${fmtDateTime(r.lastUpdated)}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <ScrollTopButton className="flex-1">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500 leading-none">{r.kind === 'order' ? 'Bukti Pengiriman' : 'Bukti Armada'}</span>
          <span className="block font-extrabold text-sm leading-tight truncate">{title}</span>
        </ScrollTopButton>
        <span className={`flex-none px-2 py-0.5 rounded-md text-[11px] font-extrabold ${STAGE_BADGE_CLS[r.stage]}`}>{r.stageLabel}</span>
      </div>
      <div className="text-[11px] text-gray-600 truncate tabular-nums mt-0.5">{info}</div>
      <SectionNav items={[['progres', 'Progres'], ...(r.kind === 'order' && r.weighing ? [['timbang', 'Timbang'] as [string, string]] : []), ['timeline', 'Riwayat'], ['foto', `Foto (${r.photoCount})`]]} />
    </>
  );
}

// Penimbangan box (order WH SFP): ringkasan + tombol ke halaman evidence penimbangan
function WeighingBlock({ token, s }: { token: string; s: SfpWeighingSummary }) {
  const any = s.boxes > 0 || s.photosWeight + s.photosBottom > 0;
  return (
    <Section id="timbang" title="Penimbangan Box">
      {any ? (
        <>
          <div className="grid grid-cols-3 gap-2 text-center mb-2">
            <div className="rounded-lg bg-gray-50 border border-gray-200 p-2"><div className="text-[10px] font-bold text-gray-500 uppercase">Box ditimbang</div><div className="text-lg font-extrabold tabular-nums">{s.boxes}</div></div>
            <div className="rounded-lg bg-green-50 border border-green-200 p-2"><div className="text-[10px] font-bold text-green-800 uppercase">OK</div><div className="text-lg font-extrabold tabular-nums text-green-800">{s.ok}</div></div>
            <div className={`rounded-lg p-2 border ${s.notOk ? 'bg-red-50 border-red-300' : 'bg-gray-50 border-gray-200'}`}><div className={`text-[10px] font-bold uppercase ${s.notOk ? 'text-red-700' : 'text-gray-500'}`}>NOT OK</div><div className={`text-lg font-extrabold tabular-nums ${s.notOk ? 'text-red-700' : ''}`}>{s.notOk}</div></div>
          </div>
          <div className="text-xs text-gray-600 mb-3">Foto timbangan <strong>{s.photosWeight}</strong> · foto bottom <strong>{s.photosBottom}</strong>{s.photosWeight + s.photosBottom === 0 ? ' (belum ada foto)' : ''}</div>
          <a href={`${REPORT_PATH_PREFIX}${token}/timbang`} className="block w-full text-center min-h-11 leading-[2.75rem] rounded-lg bg-indigo-600 text-white text-sm font-bold">
            ⚖️ Lihat evidence penimbangan
          </a>
        </>
      ) : (
        <p className="text-xs text-gray-500">Tidak ada penimbangan untuk PO ini.</p>
      )}
    </Section>
  );
}

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3 scroll-mt-28">
      <h2 className="font-bold text-sm mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Bar({ label, value, total, color, sub }: { label: string; value: number; total: number; color: string; sub: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-xs font-bold"><span>{label}</span><span className="tabular-nums">{pct}%</span></div>
      <div className="bg-gray-200 rounded h-2.5 overflow-hidden my-1"><div className={`h-full ${color}`} style={{ width: `${pct}%` }} /></div>
      <div className="text-[11px] text-gray-500 tabular-nums">{sub}</div>
    </div>
  );
}

function ProgressBlock({ p }: { p: Progress }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <Bar label="Scan monitoring" value={p.scanned} total={p.target} color="bg-gray-900" sub={`${p.scanned} / ${p.target} CT · ${p.boxes} boks`} />
      <Bar label="Muat ke truk" value={p.loaded} total={p.target} color="bg-orange-500" sub={`${p.loaded} / ${p.target} CT · ${p.loadedBoxes}/${p.boxes} boks`} />
    </div>
  );
}

function PoList({ r }: { r: Extract<EvidenceReport, { kind: 'dispatch' }> }) {
  return (
    <ul className="mt-4 divide-y divide-gray-100 border-t border-gray-100">
      {r.orders.map(o => (
        <li key={o.po} className="py-2 flex items-center justify-between gap-2 text-sm">
          <div className="min-w-0">
            <div className="font-bold">PO {o.po}</div>
            <div className="text-[11px] text-gray-500 tabular-nums">{o.blend || '-'} · muat {o.progress.loaded}/{o.progress.target} CT · 📷 {o.photos.length}</div>
            <PreloadLine p={o.preload} />
          </div>
          <span className={`flex-none px-2 py-0.5 rounded text-[11px] font-extrabold ${STAGE_BADGE_CLS[o.stage]}`}>{o.stageLabel}</span>
        </li>
      ))}
    </ul>
  );
}

function PreloadLine({ p }: { p: PreloadInfo | null }) {
  if (!p) return <div className="text-[11px] text-gray-400">Pre-loading: belum dicek</div>;
  return (
    <div className="text-[11px] text-gray-600">
      Pre-loading: {p.complete ? '✅ lengkap' : 'sebagian'}
      {p.kainMori ? <> · kain mori {p.kainMori}</> : null}
      {' · '}beetle <strong className={p.beetle > 0 ? 'text-red-600' : 'text-green-700'}>{p.beetle}</strong>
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
    <div className="animate-pulse space-y-3" aria-label="Memuat laporan">
      <div className="h-40 bg-white rounded-xl border border-gray-200" />
      <div className="h-24 bg-white rounded-xl border border-gray-200" />
      <div className="h-64 bg-white rounded-xl border border-gray-200" />
    </div>
  );
}
