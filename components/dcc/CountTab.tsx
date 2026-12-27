'use client';
// Tab Hitung (checker): scan label lokasi atau pilih dari daftar, lalu masuk ke layar hitung.
import { useMemo, useState } from 'react';
import { api } from '@/lib/apiClient';
import { DCC_STATUS_LABEL, type DccCountDetail, type DccLocRow, type DccOverview } from '@/lib/dcc';
import { sortLayouts } from '@/config/dccLayouts';
import ScanBacklog, { useFailedScans, type FailedScan } from '@/components/scan/ScanBacklog';
import { CountScreen } from './CountScreen';
import { DCC_FAILED_KEY, describeDccScan, postDccScan, type DccScanCtx } from './postScan';
import { VoidCountDialog } from './VoidCountDialog';
import { DccCard, fmtDate, fmtNum, fmtPct, type Notify } from './ui';

type StatusFilter = 'todo' | 'BELUM' | 'SEDANG' | 'SELESAI' | 'all';

export function CountTab({ data, notify, active, onActive, onChanged }: {
  data: DccOverview; notify: Notify;
  active: DccCountDetail | null; onActive: (c: DccCountDetail | null) => void; onChanged: () => void;
}) {
  const [label, setLabel] = useState('');
  const [layout, setLayout] = useState('');
  const [status, setStatus] = useState<StatusFilter>('todo');
  const [planOnly, setPlanOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voidTarget, setVoidTarget] = useState<{ countId: number; locationId: string } | null>(null);

  const { failed, add, remove } = useFailedScans<DccScanCtx>(DCC_FAILED_KEY);

  const inCycle = useMemo(() => data.locations.filter(l => l.in_cycle && l.active), [data.locations]);
  const layouts = useMemo(() => sortLayouts(inCycle.map(l => l.layout)), [inCycle]);
  const list = useMemo(() => inCycle.filter(l =>
    (!layout || l.layout === layout) &&
    (status === 'all' || (status === 'todo' ? l.status !== 'SELESAI' : l.status === status)) &&
    (!planOnly || l.planned_date === data.today),
  ).sort((a, b) => (a.status === 'SEDANG' ? -1 : 0) - (b.status === 'SEDANG' ? -1 : 0) || a.location_id.localeCompare(b.location_id)), [inCycle, layout, status, planOnly, data.today]);

  const start = async (locationId: string) => {
    if (!data.cycle) return;
    setBusy(true);
    try {
      const r = await api<{ resumed: boolean; count: DccCountDetail }>('/api/dcc/counts', { method: 'POST', json: { cycle_id: data.cycle.id, location_id: locationId } });
      if (r.resumed) notify(`Melanjutkan hitungan ${locationId}.`, 'warning');
      onActive(r.count);
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // Kirim ulang untuk hitungan yang tidak sedang dibuka; layar hitung punya antreannya sendiri
  const retry = async (f: FailedScan<DccScanCtx>) => {
    try {
      await postDccScan(f.ctx, f.raw, true);
      remove(f.id);
      notify(`${f.raw} tersimpan di ${f.ctx.location}.`);
      onChanged();
    } catch (e) { add({ raw: f.raw, label: f.label, ctx: f.ctx, reason: (e as Error).message }); }
  };
  const others = failed.filter(f => f.ctx.countId !== active?.id);
  const backlog = <ScanBacklog waiting={0} failed={others} onRetry={f => void retry(f)} onRemove={remove} describe={describeDccScan} />;

  if (active) {
    return (
      <>
        {others.length > 0 && <div className="mx-auto max-w-xl">{backlog}</div>}
        <CountScreen key={active.id} initial={active} notify={notify} onExit={changed => { onActive(null); if (changed) onChanged(); }}
          failed={failed.filter(f => f.ctx.countId === active.id)} onFail={add} onRemoveFailed={remove} />
      </>
    );
  }

  if (others.length > 0 && (!data.cycle || data.cycle.status !== 'OPEN' || data.ib.needs_new)) return backlog;
  if (!data.cycle || data.cycle.status !== 'OPEN') {
    return <DccCard><p className="text-sm text-gray-600">Tidak ada siklus DCC yang sedang berjalan. Minta Admin membuat siklus di tab Kelola.</p></DccCard>;
  }
  if (data.ib.needs_new) {
    return <DccCard><p className="text-sm font-semibold text-red-700">Upload Inventory Balance terbaru dulu sebelum mulai DCC.</p></DccCard>;
  }

  const onLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const v = label.trim().toUpperCase();
    setLabel('');
    if (!v) return;
    const loc = data.locations.find(l => l.location_id === v);
    if (!loc) return notify(`Lokasi ${v} tidak ada di master lokasi.`, 'error');
    if (!loc.active) return notify(`Lokasi ${v} tidak aktif.`, 'error');
    if (!loc.in_cycle) return notify(`Lokasi ${v} tidak termasuk siklus ${data.cycle!.name}.`, 'error');
    void start(v);
  };

  const badge = (l: DccLocRow) => l.status === 'SELESAI' ? 'bg-green-600 text-white' : l.status === 'SEDANG' ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700';

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      {backlog}
      <DccCard>
        <form onSubmit={onLabel}>
          <label htmlFor="dcc-loc" className="mb-1 block text-xs font-bold text-gray-500">Scan label lokasi</label>
          <div className="flex gap-2">
            <input id="dcc-loc" autoFocus value={label} onChange={e => setLabel(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              placeholder="mis. KR04-HMS-A001-01" className="min-h-12 w-full rounded-lg border-2 border-gray-300 bg-white px-3 font-mono text-base font-semibold focus:border-blue-600 focus:outline-none" />
            <button type="submit" disabled={busy} className="min-h-12 shrink-0 rounded-lg bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">Mulai</button>
          </div>
        </form>
      </DccCard>

      <DccCard title={`Lokasi (${list.length})`}>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <select aria-label="Filter denah" value={layout} onChange={e => setLayout(e.target.value)} className="min-h-10 rounded-md border border-gray-300 bg-white px-2 text-sm font-semibold">
            <option value="">Semua denah</option>
            {layouts.map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <select aria-label="Filter status" value={status} onChange={e => setStatus(e.target.value as StatusFilter)} className="min-h-10 rounded-md border border-gray-300 bg-white px-2 text-sm font-semibold">
            <option value="todo">Belum + Sedang</option>
            <option value="BELUM">Belum</option>
            <option value="SEDANG">Sedang</option>
            <option value="SELESAI">Selesai</option>
            <option value="all">Semua</option>
          </select>
          <label className="inline-flex min-h-10 items-center gap-2 text-xs font-bold text-gray-700">
            <input type="checkbox" checked={planOnly} onChange={e => setPlanOnly(e.target.checked)} className="h-4 w-4" /> Rencana hari ini
          </label>
        </div>
        {list.length === 0 ? <p className="text-xs text-gray-500">Tidak ada lokasi dengan filter ini.</p> : (
          <ul className="max-h-[60vh] divide-y divide-gray-100 overflow-y-auto">
            {list.slice(0, 400).map(l => (
              <li key={l.location_id} className="flex items-center gap-1">
                <button type="button" disabled={busy} onClick={() => start(l.location_id)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-1 py-1.5 text-left hover:bg-gray-50 disabled:opacity-50">
                  <span className="min-w-0 flex-1">
                    <span className="block break-all font-mono text-sm font-bold text-gray-900">{l.location_id}</span>
                    <span className="block text-[11px] text-gray-500">
                      {l.status === 'SELESAI' ? `${fmtDate(l.work_date)} · ${l.done_by || '-'} · akurasi ${fmtPct(l.accuracy)}` : l.status === 'SEDANG' ? `ter-scan ${fmtNum(l.scanned)} / ${fmtNum(l.baseline)}` : `± ${fmtNum(l.ib_boxes)} box di IB`}
                      {l.planned_date === data.today ? ' · rencana hari ini' : ''}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${badge(l)}`}>{DCC_STATUS_LABEL[l.status ?? 'BELUM']}</span>
                </button>
                {l.status === 'SEDANG' && l.count_id && (
                  <button type="button" disabled={busy} onClick={() => setVoidTarget({ countId: l.count_id!, locationId: l.location_id })}
                    aria-label={`Batalkan hitungan ${l.location_id}`}
                    className="min-h-9 shrink-0 rounded-lg border border-red-300 bg-white px-2 text-[11px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">Batalkan</button>
                )}
              </li>
            ))}
          </ul>
        )}
        <VoidCountDialog target={voidTarget} notify={notify} onClose={() => setVoidTarget(null)} onDone={() => { setVoidTarget(null); onChanged(); }} />
        {list.length > 400 && <p className="mt-1 text-[11px] text-gray-500">Menampilkan 400 lokasi pertama. Pakai filter denah.</p>}
      </DccCard>
    </div>
  );
}
