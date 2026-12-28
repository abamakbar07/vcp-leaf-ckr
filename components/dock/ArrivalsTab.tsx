'use client';
// Tab "Kedatangan": daftar armada per tanggal (+ yang masih terbuka dari hari sebelumnya), buka detail untuk foto & status.
// Admin punya "View detail": tabel lengkap per rentang tanggal untuk mencari data.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { StatusWord } from '@/components/dcc/ui';
import { BTN_SECONDARY } from '@/components/ui/styles';
import {
  DIRECTION_SHORT, DOCK_STATUSES, DOCK_STATUS_LABEL, MATERIAL_LABEL, PHOTO_LABEL, addDays, requiredGatePhotos, wibDate, type DockStatus,
} from '@/config/dockTimeslot';
import { fmtDate } from '@/config/reportShare';
import type { ArrivalItem } from '@/lib/dock/types';
import ArrivalDetailPanel from './ArrivalDetailPanel';
import ArrivalsDetailTable from './ArrivalsDetailTable';
import { INPUT, PlanDiffBadge, QueueNo, StatusBadge, api, timeWib, type Notify } from './ui';

const REFRESH_MS = 30_000;

export default function ArrivalsTab({ isAdmin, notify }: { isAdmin: boolean; notify: Notify }) {
  const [date, setDate] = useState(wibDate());
  const [rows, setRows] = useState<ArrivalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'ALL' | DockStatus>('ACTIVE');
  // View detail (Admin): tabel lengkap + rentang tanggal
  const [view, setView] = useState<'card' | 'table'>('card');
  const [from, setFrom] = useState(() => addDays(wibDate(), -6)); // default 7 hari terakhir
  const table = isAdmin && view === 'table';

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const url = table ? `/api/dock/arrivals?from=${from <= date ? from : date}&to=${date}` : `/api/dock/arrivals?date=${date}`;
    try { setRows((await api<{ arrivals: ArrivalItem[] }>(url)).arrivals); setFailed(false); }
    catch (e) { setFailed(true); if (!silent) notify(`❌ ${e instanceof Error ? e.message : e}`, 'error'); }
    finally { if (!silent) setLoading(false); }
  }, [date, from, table, notify]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible' && openId === null) load(true); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load, openId]);

  const onChanged = useCallback(() => { load(true); }, [load]);
  const onClose = useCallback(() => setOpenId(null), []);

  const list = useMemo(() => {
    const term = q.trim().toUpperCase();
    return rows.filter(r =>
      (status === 'ALL' || (status === 'ACTIVE' ? r.status !== 'DEPARTED' && r.status !== 'CANCELLED' : r.status === status)) &&
      (!term || [r.queue_no, r.vehicle_no, r.vendor_name, r.driver_name, r.driver_phone, r.container_no, r.seal_no, r.dn_no, r.chamber, r.gate_checked_by].some(v => (v || '').toUpperCase().includes(term))));
  }, [rows, q, status]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    rows.forEach(r => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [rows]);

  const dayBtn = `${BTN_SECONDARY} w-11 shrink-0 !px-0`;

  return (
    <div>
      {isAdmin && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <div role="tablist" aria-label="Tampilan" className="flex border border-mute">
            {([['card', 'Daftar'], ['table', 'View detail']] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => { setView(k); if (k === 'table') setStatus('ALL'); else setStatus('ACTIVE'); }}
                className={`min-h-tap px-4 text-note font-bold -outline-offset-4 ${view === k ? 'bg-ink text-page' : 'hover:bg-soft'}`}>{label}</button>
            ))}
          </div>
          {table && <span className="text-note text-mute">Semua kolom, bisa pilih rentang tanggal (maks 62 hari).</span>}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {table && (
          <label className="flex items-center gap-2 text-note font-semibold max-sm:w-full"><span className="max-sm:w-8">Dari</span>
            <input type="date" value={from} max={date} onChange={e => e.target.value && setFrom(e.target.value)} className={`${INPUT} sm:w-44`} />
          </label>
        )}
        <div className="flex items-center gap-2 max-sm:w-full">
          {table && <span className="text-note font-semibold max-sm:w-8 max-sm:shrink-0">s/d</span>}
          <button type="button" onClick={() => setDate(d => addDays(d, -1))} className={dayBtn} aria-label="Hari sebelumnya"><ChevronLeft size={22} aria-hidden /></button>
          <input type="date" aria-label="Tanggal" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={`${INPUT} min-w-0 sm:w-44`} />
          <button type="button" onClick={() => setDate(d => addDays(d, 1))} className={dayBtn} aria-label="Hari berikutnya"><ChevronRight size={22} aria-hidden /></button>
          {date !== wibDate() && <button type="button" onClick={() => setDate(wibDate())} className={`${BTN_SECONDARY} shrink-0`}>Hari ini</button>}
          <button type="button" onClick={() => load()} disabled={loading} aria-label="Muat ulang" title="Muat ulang" className={dayBtn}><RefreshCw size={20} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} /></button>
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} aria-label="Cari kedatangan" placeholder={table ? 'Cari antrian / plat / vendor / driver / HP / kontainer / seal / DN' : 'Cari antrian / plat / vendor / kontainer / DN'} className={`${INPUT} !w-auto min-w-0 flex-1 sm:min-w-52`} />
        <select aria-label="Filter status" value={status} onChange={e => setStatus(e.target.value as typeof status)} className={`${INPUT} !w-auto max-sm:max-w-[45%]`}>
          <option value="ACTIVE">Aktif (belum keluar)</option>
          <option value="ALL">Semua ({rows.length})</option>
          {DOCK_STATUSES.map(s => <option key={s} value={s}>{DOCK_STATUS_LABEL[s]} ({counts[s] || 0})</option>)}
        </select>
      </div>

      {list.length === 0 && (
        <div className="border-t-[3px] border-ink py-8 text-center text-body text-mute">
          {loading ? 'Memuat...' : failed ? <>Daftar belum bisa dimuat.<br /><button type="button" onClick={() => load()} className={`${BTN_SECONDARY} mt-3 text-ink`}>Muat ulang</button></> : 'Belum ada kedatangan. Driver mendaftar lewat form registrasi (link di atas).'}
        </div>
      )}

      {table && list.length > 0 && (
        <>
          <p className="mb-1 text-note text-mute">{list.length} kedatangan · {fmtDate(from <= date ? from : date)} s/d {fmtDate(date)}</p>
          <ArrivalsDetailTable rows={list} onOpen={setOpenId} />
        </>
      )}

      {!table && list.length > 0 && <ul className="border-t-[3px] border-ink">
        {list.map(r => {
          const carried = r.arrival_date !== date;
          return (
            <li key={r.id} className="border-b border-line">
              <button type="button" onClick={() => setOpenId(r.id)}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 py-3 text-left -outline-offset-4 hover:bg-soft sm:px-2 lg:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
                <span className="w-18">
                  <QueueNo value={r.queue_no} className="block text-[1.75rem] leading-8 [&>span]:block [&>span]:text-note [&>span]:leading-4" />
                  <span className="mt-1 block text-note tabular-nums text-mute">{timeWib(r.registered_at)}</span>
                </span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center justify-between gap-x-3"><strong className="text-title font-extrabold">{r.vehicle_no}</strong><StatusBadge status={r.status} /></span>
                  <span className={`block text-lead font-bold ${r.chamber ? '' : 'text-mute'}`}>{r.chamber ? `${r.chamber}${r.dock_no ? ` · Dock ${r.dock_no}` : ''}` : 'Belum ada chamber'}</span>
                  <span className="block text-note text-mute">{DIRECTION_SHORT[r.direction]} · {MATERIAL_LABEL[r.material]} · {r.vendor_name}</span>
                </span>
                <span className="col-start-2 flex min-w-0 flex-col items-start gap-y-0.5 lg:col-start-3">
                  {r.gateMissing.length
                    ? <StatusWord tone="error">Gate kurang: {r.gateMissing.slice(0, 3).map(k => PHOTO_LABEL[k]).join(', ')}{r.gateMissing.length > 3 ? ` +${r.gateMissing.length - 3}` : ''}</StatusWord>
                    : <StatusWord tone="success">Foto gate lengkap ({requiredGatePhotos(!!r.container_no).length})</StatusWord>}
                  {carried && <StatusWord tone="warning">Dari {fmtDate(r.arrival_date)}</StatusWord>}
                  {r.plan ? <PlanDiffBadge diff={r.planDayDiff} /> : <span className="text-note text-mute">{r.suggestions.length > 0 ? `${r.suggestions.length} saran plan` : 'Tanpa plan'}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>}

      {openId !== null && <ArrivalDetailPanel arrivalId={openId} isAdmin={isAdmin} notify={notify} onClose={onClose} onChanged={onChanged} />}
    </div>
  );
}
