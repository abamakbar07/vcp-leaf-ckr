'use client';
// Dashboard DCC: KPI siklus, progress per denah, ringkasan harian, heatmap + detail lokasi, export ringkasan.
import { useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import { BTN_SECONDARY, FIELD } from '@/components/ui/styles';
import { writeWorkbook } from '@/lib/excel';
import { DCC_STATUS_LABEL, accuracyOf, type DccLocRow, type DccOverview } from '@/lib/dcc';
import { sortLayouts } from '@/config/dccLayouts';
import { DccHeatmap } from './DccHeatmap';
import { LocationDetail } from './LocationDetail';
import { CELL_HEAD, DccCard, HEAT_LEGEND, HEAT_MODE_LABEL, Kpi, fmtDate, fmtNum, fmtPct, type HeatMode, type Notify } from './ui';

export function DashboardTab({ data, canScan, onCount, notify, onChanged }: {
  data: DccOverview; canScan: boolean; onCount: (locationId: string) => void; notify: Notify; onChanged: () => void;
}) {
  const [mode, setMode] = useState<HeatMode>('status');
  const [layout, setLayout] = useState('');
  const [picked, setPicked] = useState<string | null>(null);

  const inCycle = useMemo(() => data.locations.filter(l => l.in_cycle), [data.locations]);
  const stats = useMemo(() => {
    const done = inCycle.filter(l => l.status === 'SELESAI');
    const sum = (a: DccLocRow[], k: keyof DccLocRow) => a.reduce((s, l) => s + (Number(l[k]) || 0), 0);
    const tdk = sum(done, 'n_tidak_ditemukan'), bl = sum(done, 'n_beda_lokasi'), bw = sum(done, 'n_beda_wh'), tk = sum(done, 'n_tak_dikenal');
    const pending = inCycle.filter(l => l.status !== 'SELESAI');
    return {
      total: inCycle.length, done: done.length, sedang: inCycle.filter(l => l.status === 'SEDANG').length,
      scanned: sum(done, 'scanned'), boxTotal: sum(done, 'baseline') + sum(pending, 'ib_boxes'),
      acc: accuracyOf(sum(done, 'n_match'), tdk + bl + bw + tk), tdk, bl, bwtk: bw + tk,
      today: done.filter(l => l.work_date === data.today).length,
    };
  }, [inCycle, data.today]);

  const perLayout = useMemo(() => sortLayouts(inCycle.map(l => l.layout)).map(k => {
    const a = inCycle.filter(l => l.layout === k);
    return { k, total: a.length, done: a.filter(l => l.status === 'SELESAI').length, sedang: a.filter(l => l.status === 'SEDANG').length };
  }), [inCycle]);

  const layouts = useMemo(() => sortLayouts(data.locations.map(l => l.layout)), [data.locations]);
  const pickedLoc = data.locations.find(l => l.location_id === picked) ?? null;

  const exportSummary = async () => {
    if (!data.cycle) return;
    try {
      await writeWorkbook([
        { name: 'Per Lokasi', rows: inCycle.map(l => ({
          'Lokasi': l.location_id, 'Zone Group': l.zone_group, 'Denah': l.layout, 'Status': DCC_STATUS_LABEL[l.status ?? 'BELUM'],
          'Tanggal Hitung': l.status === 'SELESAI' ? l.work_date : '', 'Checker': l.done_by || '', 'IB Baseline': l.ib_as_of_date || '',
          'Baseline': l.baseline ?? '', 'Ter-scan': l.scanned ?? '', 'Match': l.n_match ?? '', 'Tidak Ditemukan': l.n_tidak_ditemukan ?? '',
          'Beda Lokasi': l.n_beda_lokasi ?? '', 'Beda Warehouse': l.n_beda_wh ?? '', 'Tak Dikenal': l.n_tak_dikenal ?? '',
          'Akurasi (%)': l.accuracy ?? '', 'Jumlah Hitung': l.attempts, 'Box di IB Aktif': l.ib_boxes,
        })) },
        { name: 'Per Hari', rows: data.daily.map(d => ({
          'Tanggal': d.work_date, 'Lokasi Selesai': d.locations, 'Box Ter-scan': d.scanned, 'Baseline': d.baseline, 'Match': d.n_match,
          'Selisih (SN)': d.n_selisih, 'Akurasi (%)': d.accuracy ?? '', 'Checker': d.checkers.join(', '), 'IB Dipakai': d.ib_dates.join(', '),
        })) },
        { name: 'Ringkasan', rows: [
          { 'Keterangan': 'Siklus', 'Nilai': data.cycle.name },
          { 'Keterangan': 'Gudang', 'Nilai': data.cycle.zone_groups.join(', ') },
          { 'Keterangan': 'Lokasi selesai', 'Nilai': `${stats.done} / ${stats.total}` },
          { 'Keterangan': 'Box ter-scan', 'Nilai': stats.scanned },
          { 'Keterangan': 'Akurasi SN (%)', 'Nilai': stats.acc ?? '' },
          { 'Keterangan': 'Tidak ditemukan', 'Nilai': stats.tdk },
          { 'Keterangan': 'Beda lokasi', 'Nilai': stats.bl },
          { 'Keterangan': 'Beda warehouse + tak dikenal', 'Nilai': stats.bwtk },
        ] },
      ], `DCC_${data.cycle.name.replace(/[^\w-]+/g, '_')}_${data.today}.xlsx`);
    } catch {
      notify('Gagal membuat file Excel.', 'error');
    }
  };

  if (!data.cycle) {
    return <DccCard><p className="text-body">Belum ada siklus DCC. Admin bisa membuat siklus di tab Kelola.</p></DccCard>;
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Lokasi selesai" value={`${fmtNum(stats.done)} / ${fmtNum(stats.total)}`} pct={stats.total ? (stats.done / stats.total) * 100 : 0} sub={`${stats.today} hari ini · ${stats.sedang} sedang`} />
        <Kpi label="Box ter-scan" value={fmtNum(stats.scanned)} pct={stats.boxTotal ? (stats.scanned / stats.boxTotal) * 100 : 0} sub={`dari ± ${fmtNum(stats.boxTotal)} box`} />
        <Kpi label="Akurasi SN" value={fmtPct(stats.acc)} sub="lokasi yang sudah selesai" />
        <Kpi label="Tidak ditemukan" value={fmtNum(stats.tdk)} sub="SN baseline tidak ter-scan" />
        <Kpi label="Beda lokasi" value={fmtNum(stats.bl)} sub="gudang sama, rak beda" />
        <Kpi label="Beda warehouse + tak dikenal" value={fmtNum(stats.bwtk)} sub="zone group beda / tidak ada di IB" />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
        <DccCard title="Progress per denah">
          {perLayout.map(p => (
            <div key={p.k} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 border-b border-line py-2 text-note">
              <b className="text-body">{p.k}</b>
              <span className="text-right tabular-nums">{p.sedang > 0 && <span className="text-mute">{p.sedang} sedang · </span>}<b>{p.done}</b> / {p.total} lokasi</span>
              <div className="col-span-2 mt-1 flex h-2 overflow-hidden bg-track">
                <div className="bg-ok-ink" style={{ width: `${(p.done / p.total) * 100}%` }} />
                <div className="border-y-2 border-ink" style={{ width: `${(p.sedang / p.total) * 100}%` }} />
              </div>
            </div>
          ))}
        </DccCard>
        <DccCard title="Ringkasan harian" actions={
          <button type="button" onClick={exportSummary} className={BTN_SECONDARY}>
            <Download size={18} aria-hidden /> Export ringkasan
          </button>
        }>
          {data.daily.length === 0 ? <p className="text-note text-mute">Belum ada lokasi yang selesai dihitung.</p> : (
            <div className="max-h-72 overflow-auto" tabIndex={0} role="region" aria-label="Ringkasan harian">
              <table className="w-full min-w-[34rem] text-note">
                <thead className="sticky top-0 bg-page"><tr className={CELL_HEAD}><th className="py-1.5">Tanggal</th><th className="text-right">Lokasi</th><th className="text-right">Box</th><th className="text-right">Akurasi</th><th className="text-right">Selisih</th><th className="pl-4">IB dipakai</th></tr></thead>
                <tbody>
                  {data.daily.map(d => (
                    <tr key={d.work_date} className="border-b border-line">
                      <td className="py-2">{fmtDate(d.work_date)}{d.work_date === data.today ? ' (hari ini)' : ''}</td>
                      <td className="text-right tabular-nums">{d.locations}</td>
                      <td className="text-right tabular-nums">{fmtNum(d.scanned)}</td>
                      <td className="text-right tabular-nums">{fmtPct(d.accuracy)}</td>
                      <td className="text-right tabular-nums">{fmtNum(d.n_selisih)}</td>
                      <td className="pl-4">{d.ib_dates.map(fmtDate).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-note text-mute">Setiap lokasi dibandingkan dengan IB yang aktif saat lokasi itu mulai dihitung.</p>
        </DccCard>
      </div>

      <DccCard title="Heatmap denah">
        <div className="mb-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Mode warna" className="flex border border-mute max-sm:w-full">
              {(Object.keys(HEAT_MODE_LABEL) as HeatMode[]).map(m => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                  className={`min-h-tap flex-auto px-3 text-note font-bold -outline-offset-4 ${mode === m ? 'bg-ink text-page' : 'hover:bg-soft'}`}>{HEAT_MODE_LABEL[m]}</button>
              ))}
            </div>
            <select aria-label="Filter denah" value={layout} onChange={e => setLayout(e.target.value)} className={`${FIELD} max-sm:flex-1 sm:w-auto`}>
              <option value="">Semua denah</option>
              {layouts.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
            <select aria-label="Pilih lokasi" value={picked ?? ''} onChange={e => setPicked(e.target.value || null)} className={`${FIELD} max-sm:flex-1 sm:w-auto`}>
              <option value="">Pilih lokasi</option>
              {data.locations.filter(l => !layout || l.layout === layout).map(l => <option key={l.location_id} value={l.location_id}>{l.location_id}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-note">
            {HEAT_LEGEND[mode].map(([c, t]) => <span key={t} className="inline-flex items-center gap-1.5"><i className="inline-block h-4 w-4 border border-mute" style={{ background: c }} />{t}</span>)}
          </div>
          <p className="text-note text-mute">Garis tebal = rencana hari ini. Arsir = tidak aktif. Angka kecil miring = jumlah hitung ulang.</p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <DccHeatmap locations={data.locations} mode={mode} layoutFilter={layout} selected={picked} today={data.today} onPick={setPicked} />
          {/* Di layar sempit detail menempel di bawah layar: denahnya panjang, jadi kalau di bawah denah tidak terlihat */}
          <div key={picked ?? ''} className={`xl:sticky xl:top-[calc(var(--app-header-h)+0.5rem)] xl:block xl:self-start ${pickedLoc ? 'max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:z-35 max-xl:max-h-[60svh] max-xl:overflow-y-auto max-xl:border-t-4 max-xl:border-ink max-xl:bg-page max-xl:p-4' : 'hidden'}`}>
            {pickedLoc && <button type="button" onClick={() => setPicked(null)} aria-label="Tutup detail lokasi" className="sticky top-0 float-right -mr-2 -mt-2 grid h-11 w-11 place-items-center bg-page hover:bg-soft"><X size={24} aria-hidden /></button>}
            <LocationDetail loc={pickedLoc} cycleId={data.cycle.id} canScan={canScan && data.cycle.status === 'OPEN'} onCount={onCount} notify={notify} onChanged={onChanged} />
          </div>
        </div>
      </DccCard>
    </div>
  );
}
