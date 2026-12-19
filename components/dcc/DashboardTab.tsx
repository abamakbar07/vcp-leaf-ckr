'use client';
// Dashboard DCC: KPI siklus, progress per denah, ringkasan harian, heatmap + detail lokasi, export ringkasan.
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { writeWorkbook } from '@/lib/excel';
import { DCC_STATUS_LABEL, accuracyOf, type DccLocRow, type DccOverview } from '@/lib/dcc';
import { sortLayouts } from '@/config/dccLayouts';
import { DccHeatmap } from './DccHeatmap';
import { LocationDetail } from './LocationDetail';
import { DccCard, HEAT, HEAT_LEGEND, HEAT_MODE_LABEL, Kpi, fmtDate, fmtNum, fmtPct, type HeatMode, type Notify } from './ui';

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
    return <DccCard><p className="text-sm text-gray-600">Belum ada siklus DCC. Admin bisa membuat siklus di tab Kelola.</p></DccCard>;
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Lokasi selesai" value={`${fmtNum(stats.done)} / ${fmtNum(stats.total)}`} pct={stats.total ? (stats.done / stats.total) * 100 : 0} sub={`${stats.today} hari ini · ${stats.sedang} sedang`} />
        <Kpi label="Box ter-scan" value={fmtNum(stats.scanned)} pct={stats.boxTotal ? (stats.scanned / stats.boxTotal) * 100 : 0} sub={`dari ± ${fmtNum(stats.boxTotal)} box`} />
        <Kpi label="Akurasi SN" value={fmtPct(stats.acc)} sub="lokasi yang sudah selesai" tone={HEAT.green} />
        <Kpi label="Tidak ditemukan" value={fmtNum(stats.tdk)} sub="SN baseline tidak ter-scan" />
        <Kpi label="Beda lokasi" value={fmtNum(stats.bl)} sub="gudang sama, rak beda" />
        <Kpi label="Beda warehouse + tak dikenal" value={fmtNum(stats.bwtk)} sub="zone group beda / tidak ada di IB" />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <DccCard title="Progress per denah">
          {perLayout.map(p => (
            <div key={p.k} className="my-1.5 grid grid-cols-[64px_minmax(0,1fr)_92px] items-center gap-2 text-xs">
              <b>{p.k}</b>
              <div className="flex h-3.5 overflow-hidden rounded-sm bg-gray-200">
                <div style={{ width: `${(p.done / p.total) * 100}%`, backgroundColor: HEAT.green }} />
                <div style={{ width: `${(p.sedang / p.total) * 100}%`, backgroundColor: HEAT.blue }} />
              </div>
              <span className="text-right tabular-nums">{p.done} / {p.total} lokasi</span>
            </div>
          ))}
        </DccCard>
        <DccCard title="Ringkasan harian" actions={
          <button type="button" onClick={exportSummary} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-bold text-gray-800 hover:bg-gray-100">
            <Download size={14} aria-hidden /> Export ringkasan
          </button>
        }>
          {data.daily.length === 0 ? <p className="text-xs text-gray-500">Belum ada lokasi yang selesai dihitung.</p> : (
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-gray-500"><th className="py-1">Tanggal</th><th className="text-right">Lokasi</th><th className="text-right">Box</th><th className="text-right">Akurasi</th><th className="text-right">Selisih</th><th className="pl-2">IB dipakai</th></tr></thead>
                <tbody>
                  {data.daily.map(d => (
                    <tr key={d.work_date} className="border-t border-gray-100">
                      <td className="py-1">{fmtDate(d.work_date)}{d.work_date === data.today ? ' (hari ini)' : ''}</td>
                      <td className="text-right tabular-nums">{d.locations}</td>
                      <td className="text-right tabular-nums">{fmtNum(d.scanned)}</td>
                      <td className="text-right tabular-nums">{fmtPct(d.accuracy)}</td>
                      <td className="text-right tabular-nums">{fmtNum(d.n_selisih)}</td>
                      <td className="pl-2">{d.ib_dates.map(fmtDate).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-1 text-[11px] text-gray-500">Setiap lokasi dibandingkan dengan IB yang aktif saat lokasi itu mulai dihitung.</p>
        </DccCard>
      </div>

      <DccCard title="Heatmap denah">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Mode warna" className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
            {(Object.keys(HEAT_MODE_LABEL) as HeatMode[]).map(m => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                className={`min-h-10 px-3 text-xs font-bold ${mode === m ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{HEAT_MODE_LABEL[m]}</button>
            ))}
          </div>
          <select aria-label="Filter denah" value={layout} onChange={e => setLayout(e.target.value)} className="min-h-10 rounded-md border border-gray-300 bg-white px-2 text-sm font-semibold">
            <option value="">Semua denah</option>
            {layouts.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <div className="flex flex-wrap gap-2.5 text-[11px] text-gray-500">
            {HEAT_LEGEND[mode].map(([c, t]) => <span key={t} className="inline-flex items-center gap-1"><i className="inline-block h-3 w-3 rounded-sm border border-gray-300" style={{ backgroundColor: c }} />{t}</span>)}
          </div>
        </div>
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
          <DccHeatmap locations={data.locations} mode={mode} layoutFilter={layout} selected={picked} today={data.today} onPick={setPicked} />
          <div className="xl:sticky xl:top-2 xl:self-start">
            <LocationDetail loc={pickedLoc} cycleId={data.cycle.id} canScan={canScan && data.cycle.status === 'OPEN'} onCount={onCount} notify={notify} onChanged={onChanged} />
          </div>
        </div>
        <p className="mt-2 text-[11px] text-gray-500">Angka kecil miring = jumlah hitung ulang. Garis biru = rencana hari ini. Arsir = lokasi tidak aktif.</p>
      </DccCard>
    </div>
  );
}
