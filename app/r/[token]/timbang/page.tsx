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
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <div className="max-w-2xl mx-auto p-3 sm:p-5">
        <Suspense fallback={<div className="h-64 bg-white rounded-xl border border-gray-200 animate-pulse" />}>
          {params.then(({ token }) => <Content token={token} />)}
        </Suspense>
      </div>
    </main>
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
      <header className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3">
        <a href={`${REPORT_PATH_PREFIX}${token}`} className="text-xs font-bold text-indigo-700">← Laporan bukti pengiriman</a>
        <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mt-2">Evidence Penimbangan Box</div>
        <h1 className="text-lg font-extrabold leading-tight">PO {o.po_number}<span className="ml-2 align-middle px-1.5 py-0.5 rounded bg-gray-900 text-white text-xs font-extrabold">{o.wh_id}</span></h1>
        <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm mt-3">
          <div><dt className="text-[11px] text-gray-500">Tanggal</dt><dd className="font-bold">{fmtDate(o.arrival_date)}</dd></div>
          <div><dt className="text-[11px] text-gray-500">ETA</dt><dd className="font-bold">{fmtEta(o.arrival_time)}</dd></div>
          <div><dt className="text-[11px] text-gray-500">Blend / Tujuan</dt><dd className="font-bold break-words">{o.blend_code || '-'}</dd></div>
        </dl>
        <div className="flex justify-end mt-3 pt-3 border-t border-gray-100"><AutoRefresh seconds={PUBLIC_REFRESH_SECONDS} /></div>
      </header>

      <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3">
        <h2 className="font-bold text-sm mb-3">Ringkasan</h2>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-gray-50 border border-gray-200 p-2"><div className="text-[10px] font-bold text-gray-500 uppercase">Box ditimbang</div><div className="text-xl font-extrabold tabular-nums">{s.boxes}</div></div>
          <div className="rounded-lg bg-green-50 border border-green-200 p-2"><div className="text-[10px] font-bold text-green-800 uppercase">OK</div><div className="text-xl font-extrabold tabular-nums text-green-800">{s.ok}</div></div>
          <div className={`rounded-lg p-2 border ${s.notOk ? 'bg-red-50 border-red-300' : 'bg-gray-50 border-gray-200'}`}><div className={`text-[10px] font-bold uppercase ${s.notOk ? 'text-red-700' : 'text-gray-500'}`}>NOT OK</div><div className={`text-xl font-extrabold tabular-nums ${s.notOk ? 'text-red-700' : ''}`}>{s.notOk}</div></div>
        </div>
        <p className="text-[11px] text-gray-500 mt-2">
          Berbasis berat NET: Actual Net = berat timbang − berat karton (gross − net). OK kalau Actual Net dalam toleransi
          {w.tolerancePct !== null ? ` ±${fmtKg(w.tolerancePct)}%` : ''} dari Net Weight.
        </p>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3">
        <h2 className="font-bold text-sm mb-3">Hasil per box ({s.boxes})</h2>
        {w.boxes.length === 0 ? <p className="text-xs text-gray-500">Belum ada box ditimbang.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] whitespace-nowrap">
              <thead className="bg-gray-900 text-white">
                <tr>
                  <th className="p-1.5 text-left">#</th><th className="p-1.5 text-left">Item</th><th className="p-1.5 text-right">Net</th>
                  <th className="p-1.5 text-right">Timbang</th><th className="p-1.5 text-right">Act. Net</th><th className="p-1.5 text-right">GAP</th>
                  <th className="p-1.5 text-right">GAP %</th><th className="p-1.5 text-left">Status</th><th className="p-1.5 text-left">Waktu</th>
                </tr>
              </thead>
              <tbody>
                {w.boxes.map((b, i) => {
                  const bad = b.status !== 'OK';
                  return (
                    <tr key={i} className={`border-b ${bad ? 'bg-red-50 text-red-800' : ''}`}>
                      <td className="p-1.5 tabular-nums">{i + 1}</td><td className="p-1.5 font-semibold">{b.item}</td>
                      <td className="p-1.5 text-right tabular-nums">{fmtKg(b.net)}</td><td className="p-1.5 text-right tabular-nums">{fmtKg(b.actual)}</td>
                      <td className="p-1.5 text-right tabular-nums">{fmtKg(b.actualNet)}</td><td className="p-1.5 text-right tabular-nums">{fmtKg(b.gap)}</td>
                      <td className="p-1.5 text-right tabular-nums">{b.gapPct === null ? '—' : `${fmtKg(b.gapPct)}%`}</td>
                      <td className="p-1.5"><span className={`inline-block px-1.5 py-0.5 rounded font-extrabold ${bad ? 'bg-red-600 text-white' : 'bg-green-100 text-green-900'}`}>{b.status}</span></td>
                      <td className="p-1.5 tabular-nums">{fmtDateTime(b.weighedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 mb-3">
        <h2 className="font-bold text-sm mb-3">Foto Penimbangan ({s.photosWeight + s.photosBottom})</h2>
        <PhotoGallery groups={[
          { title: `Foto angka timbangan (${s.photosWeight})`, photos: photo('WEIGHT', 'Timbangan') },
          { title: `Foto kondisi bottom box (${s.photosBottom})`, photos: photo('BOTTOM', 'Bottom') },
        ]} />
      </section>
      <footer className="text-center text-[11px] text-gray-400 py-4">
        Data diambil langsung dari sistem ASSA VCP. Halaman memuat ulang otomatis tiap {PUBLIC_REFRESH_SECONDS} detik.
      </footer>
    </>
  );
}
