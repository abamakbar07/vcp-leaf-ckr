// Halaman evidence PENIMBANGAN box SFP (PUBLIK, tanpa login): /r/<token>/timbang
// Token sama dengan laporan bukti pengiriman per PO. Data langsung dari DB per request. Tanpa nama user & serial number.
import { Suspense, cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PUBLIC_REFRESH_SECONDS, REPORT_PATH_PREFIX, fmtDate, fmtDateTime, fmtEta } from '@/config/reportShare';
import { isSfpWh } from '@/config/sfpWeighing';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { resolveToken } from '@/lib/reports/shareLinks';
import { loadSfpWeighingPublic } from '@/lib/reports/sfpWeighingReport';
import { fmtKg } from '@/lib/sfpWeighing';
import { ChevronLeft } from 'lucide-react';
import { StatusChip } from '@/components/ui/status';
import { ReportFacts, ReportFooter, ReportFrame, ReportSection, WeighingCounts } from '@/components/reports/ReportParts';
import PhotoGallery from '@/components/reports/PhotoGallery';
import AutoRefresh from '@/components/reports/AutoRefresh';

const getData = cache(async (token: string) => {
  const link = await resolveToken(token);
  if (!link || link.scope !== 'order' || !link.po_number || !link.arrival_time) return null;
  const { data: order, error } = await supabaseAdmin.from('vcp-op-orders').select('po_number, arrival_time, arrival_date, wh_id, blend_code')
    .eq('po_number', link.po_number).eq('arrival_time', link.arrival_time).maybeSingle();
  if (error) throw error;
  if (!order || !isSfpWh(order.wh_id)) return null;
  return { order, w: await loadSfpWeighingPublic(order.po_number, order.arrival_time) };
});

export async function generateMetadata({ params }: PageProps<'/r/[token]/timbang'>): Promise<Metadata> {
  const { token } = await params;
  const robots = { index: false, follow: false };
  const d = await getData(token);
  if (!d) return { title: 'Tautan laporan tidak tersedia', robots };
  const s = d.w.summary;
  return {
    title: `Penimbangan PO ${d.order.po_number} · ETA ${fmtEta(d.order.arrival_time)}`,
    description: `${s.boxes} box ditimbang · OK ${s.ok} · NOT OK ${s.notOk} · ${s.photosWeight + s.photosBottom} foto`,
    robots,
  };
}

export default function WeighingReportPage({ params }: PageProps<'/r/[token]/timbang'>) {
  return (
    <ReportFrame>
      <Suspense fallback={<p role="status" className="text-note text-mute">Memuat laporan...</p>}>
        {params.then(({ token }) => <Content token={token} />)}
      </Suspense>
    </ReportFrame>
  );
}

async function Content({ token }: { token: string }) {
  const d = await getData(token);
  if (!d) notFound();
  const { order: o, w } = d;
  const s = w.summary;
  const photo = (cat: 'WEIGHT' | 'BOTTOM', label: string) => w.photos.filter(p => p.category === cat)
    .map((p, i) => ({ url: p.url, label: `${label} ${i + 1}`, caption: fmtDateTime(p.takenAt) }));

  return (
    <>
      <a href={`${REPORT_PATH_PREFIX}${token}`} className="report-no-print -ml-1 mb-2 inline-flex min-h-tap items-center gap-1 text-note font-bold underline underline-offset-4">
        <ChevronLeft size={18} aria-hidden /> Laporan bukti pengiriman
      </a>
      <header className="mb-8">
        <p className="text-note font-semibold text-mute">Evidence penimbangan box</p>
        <h1 className="mb-4 break-words text-head font-extrabold tracking-tight">PO {o.po_number}<span className="ml-2 text-title text-mute">{o.wh_id}</span></h1>
        <ReportFacts className="grid-cols-3" rows={[['Tanggal', fmtDate(o.arrival_date)], ['ETA', fmtEta(o.arrival_time)], ['Blend / Tujuan', o.blend_code || '-']]} />
        <div className="mt-4"><AutoRefresh seconds={PUBLIC_REFRESH_SECONDS} /></div>
      </header>

      <ReportSection title="Ringkasan">
        <WeighingCounts boxes={s.boxes} ok={s.ok} notOk={s.notOk} />
        <p className="text-note text-mute">
          Berbasis berat NET: Actual Net = berat timbang − berat karton (gross − net). OK kalau Actual Net dalam toleransi
          {w.tolerancePct !== null ? ` ±${fmtKg(w.tolerancePct)}%` : ''} dari Net Weight.
        </p>
      </ReportSection>

      <ReportSection title={`Hasil per box (${s.boxes})`}>
        {w.boxes.length === 0 ? <p className="text-body text-mute">Belum ada box ditimbang.</p> : (
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full whitespace-nowrap text-note print:text-[11px]">
              <thead className="border-b-2 border-ink">
                <tr>
                  <th className="p-1.5 text-left">#</th><th className="p-1.5 text-left">Item</th><th className="p-1.5 text-left">Status</th><th className="p-1.5 text-right">Net</th>
                  <th className="p-1.5 text-right">Timbang</th><th className="p-1.5 text-right">Act. Net</th><th className="p-1.5 text-right">GAP</th>
                  <th className="p-1.5 text-right">GAP %</th><th className="p-1.5 text-left">Waktu</th>
                </tr>
              </thead>
              <tbody>
                {w.boxes.map((b, i) => (
                  <tr key={i} className="report-keep border-b border-line tabular-nums">
                    <td className="p-1.5">{i + 1}</td><td className="p-1.5 font-semibold">{b.item}</td>
                    <td className="p-1.5"><StatusChip tone={b.status !== 'OK' ? 'error' : 'success'}>{b.status}</StatusChip></td>
                    <td className="p-1.5 text-right">{fmtKg(b.net)}</td><td className="p-1.5 text-right">{fmtKg(b.actual)}</td>
                    <td className="p-1.5 text-right">{fmtKg(b.actualNet)}</td><td className="p-1.5 text-right">{fmtKg(b.gap)}</td>
                    <td className="p-1.5 text-right">{b.gapPct === null ? '-' : `${fmtKg(b.gapPct)}%`}</td>
                    <td className="p-1.5">{fmtDateTime(b.weighedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ReportSection>

      <ReportSection title={`Foto penimbangan (${s.photosWeight + s.photosBottom})`}>
        <PhotoGallery groups={[
          { title: 'Foto angka timbangan', photos: photo('WEIGHT', 'Timbangan') },
          { title: 'Foto kondisi bottom box', photos: photo('BOTTOM', 'Bottom') },
        ]} />
      </ReportSection>
      <ReportFooter />
    </>
  );
}
