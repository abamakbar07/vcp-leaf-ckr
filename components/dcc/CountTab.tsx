'use client';
// Tab Hitung (checker): scan label lokasi atau pilih dari daftar, lalu masuk ke layar hitung.
import { useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { FIELD } from '@/components/ui/styles';
import ScanStage, { LotStatus } from '@/components/scanner/ScanStage';
import type { ScanResult } from '@/components/scanner/types';
import { DCC_STATUS_LABEL, type DccCountDetail, type DccOverview } from '@/lib/dcc';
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
  const inputRef = useRef<HTMLInputElement>(null);
  /** Label / hitungan yang ditolak: tetap tampil sampai scan berikutnya atau diketuk */
  const [rejected, setRejected] = useState<ScanResult | null>(null);
  const reject = (msg: string) => setRejected(cur => ({ seq: (cur?.seq ?? 0) + 1, items: [{ msg, type: 'error' }] }));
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
    setRejected(null);
    try {
      const r = await api<{ resumed: boolean; count: DccCountDetail }>('/api/dcc/counts', { method: 'POST', json: { cycle_id: data.cycle.id, location_id: locationId } });
      if (r.resumed) notify(`Melanjutkan hitungan ${locationId}.`, 'warning');
      onActive(r.count);
    } catch (e) {
      reject((e as Error).message);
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
        {others.length > 0 && <div className="px-3 pt-3 sm:px-4">{backlog}</div>}
        <CountScreen key={active.id} initial={active} notify={notify} onExit={changed => { onActive(null); if (changed) onChanged(); }}
          failed={failed.filter(f => f.ctx.countId === active.id)} onFail={add} onRemoveFailed={remove} />
      </>
    );
  }

  if (others.length > 0 && (!data.cycle || data.cycle.status !== 'OPEN' || data.ib.needs_new)) return backlog;
  if (!data.cycle || data.cycle.status !== 'OPEN') {
    return <DccCard className="max-sm:mx-3"><p className="text-body">Tidak ada siklus DCC yang sedang berjalan. Minta Admin membuat siklus di tab Kelola.</p></DccCard>;
  }
  if (data.ib.needs_new) {
    return <DccCard className="max-sm:mx-3"><p className="text-body font-bold text-bad-ink">Upload Inventory Balance terbaru dulu sebelum mulai DCC.</p></DccCard>;
  }

  const onLabel = (raw: string) => {
    const v = raw.trim().toUpperCase();
    setRejected(null);
    if (!v) return;
    const loc = data.locations.find(l => l.location_id === v);
    if (!loc) return reject(`Lokasi ${v} tidak ada di master lokasi.`);
    if (!loc.active) return reject(`Lokasi ${v} tidak aktif.`);
    if (!loc.in_cycle) return reject(`Lokasi ${v} tidak termasuk siklus ${data.cycle!.name}.`);
    void start(v);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = e.currentTarget.value;
    e.currentTarget.value = '';
    if (!busy) onLabel(v);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <p className="px-3 pb-1 text-lead font-extrabold sm:px-0">Scan label lokasi, atau pilih dari daftar</p>
      <ScanStage result={rejected} onClear={() => setRejected(null)} idle={{ note: '' }} showPanel={false} inputRef={inputRef} onKeyDown={onKeyDown}
        autoFocus placeholder="Scan lokasi..." label="Scan label lokasi" backlog={others.length > 0 ? backlog : null} />

      <div className="px-3 pt-4 sm:px-0">
        <DccCard title={`Lokasi (${list.length})`}>
          <div className="mb-2 grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <select aria-label="Filter denah" value={layout} onChange={e => setLayout(e.target.value)} className={`${FIELD} sm:w-auto`}>
              <option value="">Semua denah</option>
              {layouts.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
            <select aria-label="Filter status" value={status} onChange={e => setStatus(e.target.value as StatusFilter)} className={`${FIELD} sm:w-auto`}>
              <option value="todo">Belum + Sedang</option>
              <option value="BELUM">Belum</option>
              <option value="SEDANG">Sedang</option>
              <option value="SELESAI">Selesai</option>
              <option value="all">Semua</option>
            </select>
            <label className="inline-flex min-h-tap items-center gap-2.5 text-body font-semibold max-sm:col-span-2">
              <input type="checkbox" checked={planOnly} onChange={e => setPlanOnly(e.target.checked)} className="h-6 w-6 accent-ink" /> Rencana hari ini
            </label>
          </div>
          {list.length === 0 ? <p className="py-4 text-body text-mute">Tidak ada lokasi dengan filter ini.</p> : (
            <ul>
              {list.slice(0, 400).map(l => (
                <li key={l.location_id} className="flex items-stretch border-b border-line">
                  <button type="button" disabled={busy} onClick={() => start(l.location_id)} className="flex min-h-14 min-w-0 flex-1 items-center gap-2 py-2 pr-2 text-left -outline-offset-4 hover:bg-soft disabled:opacity-50">
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-bold [overflow-wrap:anywhere]">{l.location_id}</span>
                      <span className="block text-note text-mute">
                        {l.status === 'SELESAI' ? `${fmtDate(l.work_date)} · ${l.done_by || '-'} · akurasi ${fmtPct(l.accuracy)}` : l.status === 'SEDANG' ? `ter-scan ${fmtNum(l.scanned)} / ${fmtNum(l.baseline)}` : `± ${fmtNum(l.ib_boxes)} box di IB`}
                      </span>
                      {l.planned_date === data.today && <strong className="block text-note">Rencana hari ini</strong>}
                    </span>
                    <LotStatus tone={l.status === 'SELESAI' ? 'done' : l.status === 'SEDANG' ? 'part' : 'open'}>{DCC_STATUS_LABEL[l.status ?? 'BELUM']}</LotStatus>
                    {l.status !== 'SEDANG' && <ChevronRight size={20} aria-hidden className="shrink-0 text-mute" />}
                  </button>
                  {l.status === 'SEDANG' && l.count_id && (
                    <button type="button" disabled={busy} onClick={() => setVoidTarget({ countId: l.count_id!, locationId: l.location_id })}
                      aria-label={`Batalkan hitungan ${l.location_id}`}
                      className="shrink-0 border-l border-line px-3 text-note font-bold text-bad-ink underline underline-offset-4 -outline-offset-4 disabled:opacity-50">Batalkan</button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <VoidCountDialog target={voidTarget} notify={notify} onClose={() => setVoidTarget(null)} onDone={() => { setVoidTarget(null); onChanged(); }} />
          {list.length > 400 && <p className="mt-2 text-note text-mute">Menampilkan 400 lokasi pertama. Pakai filter denah.</p>}
        </DccCard>
      </div>
    </div>
  );
}
