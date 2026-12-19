'use client';
// Tab "Kedatangan": daftar armada per tanggal (+ yang masih terbuka dari hari sebelumnya), buka detail untuk foto & status.
// Admin punya "View detail": tabel lengkap per rentang tanggal untuk mencari data.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DIRECTION_SHORT, DOCK_STATUSES, MATERIAL_LABEL, addDays, requiredGatePhotos, wibDate, type DockStatus,
} from '@/config/dockTimeslot';
import { fmtDate } from '@/config/reportShare';
import type { ArrivalItem } from '@/lib/dock/types';
import ArrivalDetailPanel from './ArrivalDetailPanel';
import ArrivalsDetailTable from './ArrivalsDetailTable';
import { BTN, INPUT, PlanDiffBadge, StatusBadge, api, timeWib, type Notify } from './ui';

const REFRESH_MS = 30_000;

export default function ArrivalsTab({ isAdmin, notify }: { isAdmin: boolean; notify: Notify }) {
  const [date, setDate] = useState(wibDate());
  const [rows, setRows] = useState<ArrivalItem[]>([]);
  const [loading, setLoading] = useState(false);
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
    try { setRows((await api<{ arrivals: ArrivalItem[] }>(url)).arrivals); }
    catch (e) { if (!silent) notify(`❌ ${e instanceof Error ? e.message : e}`, 'error'); }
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

  return (
    <div>
      {isAdmin && (
        <div className="flex items-center gap-1 mb-2" role="tablist" aria-label="Tampilan">
          {([['card', '🗂️ Kartu'], ['table', '📋 View detail']] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => { setView(k); if (k === 'table') setStatus('ALL'); else setStatus('ACTIVE'); }}
              className={`${BTN} border ${view === k ? 'bg-indigo-700 border-indigo-700 text-white' : 'bg-white border-gray-300 text-gray-800'}`}>{label}</button>
          ))}
          {table && <span className="text-[11px] text-gray-500 ml-1">Semua kolom, bisa pilih rentang tanggal (maks 62 hari).</span>}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2 mb-3">
        {table && (
          <label className="flex items-center gap-1 text-xs font-bold text-gray-600">Dari
            <input type="date" value={from} max={date} onChange={e => e.target.value && setFrom(e.target.value)} className={`${INPUT} w-40`} />
          </label>
        )}
        <div className="flex items-center gap-1">
          {table && <span className="text-xs font-bold text-gray-600">s/d</span>}
          <button type="button" onClick={() => setDate(d => addDays(d, -1))} className={`${BTN} border border-gray-300 bg-white`} aria-label="Hari sebelumnya">◀</button>
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={`${INPUT} w-40`} />
          <button type="button" onClick={() => setDate(d => addDays(d, 1))} className={`${BTN} border border-gray-300 bg-white`} aria-label="Hari berikutnya">▶</button>
          {date !== wibDate() && <button type="button" onClick={() => setDate(wibDate())} className={`${BTN} border border-gray-300 bg-white`}>Hari ini</button>}
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={table ? 'Cari antrian / plat / vendor / driver / HP / kontainer / seal / DN' : 'Cari antrian / plat / vendor / kontainer / DN'} className={`${INPUT} flex-1 min-w-[200px]`} />
        <select value={status} onChange={e => setStatus(e.target.value as typeof status)} className={`${INPUT} w-auto`}>
          <option value="ACTIVE">Aktif (belum keluar)</option>
          <option value="ALL">Semua ({rows.length})</option>
          {DOCK_STATUSES.map(s => <option key={s} value={s}>{s} ({counts[s] || 0})</option>)}
        </select>
        <button type="button" onClick={() => load()} disabled={loading} className={`${BTN} bg-gray-900 text-white`}>{loading ? '⏳' : '🔄 Muat ulang'}</button>
      </div>

      {list.length === 0 && (
        <div className="bg-white rounded-lg border border-gray-200 p-6 text-center text-gray-500 text-sm">
          {loading ? 'Memuat...' : 'Belum ada kedatangan. Driver mendaftar lewat form registrasi (link di atas).'}
        </div>
      )}

      {table && list.length > 0 && (
        <>
          <p className="text-[11px] text-gray-500 mb-1">{list.length} kedatangan · {fmtDate(from <= date ? from : date)} s/d {fmtDate(date)}</p>
          <ArrivalsDetailTable rows={list} onOpen={setOpenId} />
        </>
      )}

      {!table && <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {list.map(r => {
          const gateReq = requiredGatePhotos(!!r.container_no).length;
          const carried = r.arrival_date !== date;
          return (
            <li key={r.id}>
              <button type="button" onClick={() => setOpenId(r.id)}
                className="w-full text-left bg-white rounded-lg border border-gray-200 shadow-sm p-3 hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-gray-500 tabular-nums">
                      {r.queue_no} · {timeWib(r.registered_at)}{carried && <span className="text-orange-700"> · dari {fmtDate(r.arrival_date)}</span>}
                    </div>
                    <div className="text-lg font-extrabold leading-tight">{r.vehicle_no}</div>
                    <div className="text-xs text-gray-600 truncate">{DIRECTION_SHORT[r.direction]} · {MATERIAL_LABEL[r.material]} · {r.vendor_name}</div>
                  </div>
                  <StatusBadge status={r.status} className="flex-none" />
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs">
                  <span className={`font-extrabold ${r.chamber ? 'text-indigo-800' : 'text-gray-400'}`}>
                    📍 {r.chamber ? `${r.chamber}${r.dock_no ? ` · Dock ${r.dock_no}` : ''}` : 'Belum ada chamber'}
                  </span>
                  {r.plan ? <PlanDiffBadge diff={r.planDayDiff} /> : r.suggestions.length > 0
                    ? <span className="text-[10px] font-bold text-orange-700">{r.suggestions.length} saran plan</span>
                    : <span className="text-[10px] text-gray-400">tanpa plan</span>}
                  <span className={`font-bold ${r.gateMissing.length ? 'text-red-700' : 'text-green-700'}`}>Gate {gateReq - r.gateMissing.length}/{gateReq}</span>
                  <span className="text-gray-500">📷 {r.photoCount}</span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>}

      {openId !== null && <ArrivalDetailPanel arrivalId={openId} isAdmin={isAdmin} notify={notify} onClose={onClose} onChanged={onChanged} />}
    </div>
  );
}
