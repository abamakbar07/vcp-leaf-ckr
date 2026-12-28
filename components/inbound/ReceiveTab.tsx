/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, RefreshCw } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { sortForReceive, type AsnSummary, type InboundLog } from '@/lib/inbound';
import { LotStatus } from '@/components/scanner/ScanStage';
import { ACT_PRIMARY, ACT_SECONDARY } from '@/components/ui/styles';
import BarcodeView from './BarcodeView';
import { BTN_GHOST, Choice, ExceptionNote, ProgressBar, THEAD } from './shared';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  asn: AsnSummary;
  checker: string;
  notify: (msg: string, type?: ToastType) => void;
}

type Filter = 'pending' | 'done' | 'all';
const ZOOMS = [100, 150, 200, 300];

export default function ReceiveTab({ asn, checker, notify }: Props) {
  const asnId = asn.asn_id;
  const [logs, setLogs] = useState<InboundLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('pending');
  const [lot, setLot] = useState('');
  const [idx, setIdx] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [mode, setMode] = useState<'card' | 'list'>('card');
  const [busy, setBusy] = useState(false);

  // Jaga layar HP tetap menyala selama tab ini terbuka (kalau layar mati, barcode tidak bisa ditembak)
  useEffect(() => {
    let lock: any = null;
    const request = async () => { try { if ('wakeLock' in navigator) lock = await (navigator as any).wakeLock.request('screen'); } catch { /* tidak didukung / ditolak */ } };
    request();
    const onVis = () => { if (document.visibilityState === 'visible') request(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release?.(); };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { logs: rows } = await api<{ logs: InboundLog[] }>(`/api/inbound/docs/${asnId}/scans`);
      setLogs(sortForReceive(rows));
    } catch (err: any) { notify(`❌ Gagal memuat SN: ${err.message}`, 'error'); }
    finally { setLoading(false); }
  }, [asnId, notify]);

  useEffect(() => { load(); setIdx(0); }, [load]);

  const lots = useMemo(() => Array.from(new Set(logs.map(l => l.lot_code))).sort(), [logs]);
  const list = useMemo(() => logs.filter(l =>
    (!lot || l.lot_code === lot) &&
    (filter === 'all' || (filter === 'pending' ? !l.wms_received_at : !!l.wms_received_at))
  ), [logs, lot, filter]);

  const total = logs.length;
  const done = logs.filter(l => l.wms_received_at).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const safeIdx = Math.min(idx, Math.max(0, list.length - 1));
  const cur = list[safeIdx];

  const setReceived = async (l: InboundLog, on: boolean) => {
    setBusy(true);
    const at = on ? new Date().toISOString() : null;
    const by = on ? (checker.trim() || 'anon') : null;
    const prev = logs;
    setLogs(p => p.map(x => (x.id === l.id ? { ...x, wms_received_at: at, wms_received_by: by } : x))); // optimistis
    try {
      // Server mencatat waktu + nama user yang login; tampilan disamakan dengan hasil server
      const { log } = await api<{ log: Pick<InboundLog, 'id' | 'wms_received_at' | 'wms_received_by'> }>(
        `/api/inbound/scans/${l.id}`, { method: 'PATCH', json: { received: on } });
      setLogs(p => p.map(x => (x.id === log.id ? { ...x, ...log } : x)));
      // Tampilan "semua": lanjut ke SN berikutnya. Tampilan "belum": item hilang dari daftar, index otomatis menunjuk SN berikutnya.
      if (on && filter === 'all') setIdx(i => Math.min(i + 1, list.length - 1));
    } catch (err: any) {
      setLogs(prev);
      notify(`❌ Gagal menyimpan: ${err.message}`, 'error');
    } finally { setBusy(false); }
  };

  const copySn = async (sn: string) => {
    try { await navigator.clipboard.writeText(sn); notify('📋 SN disalin', 'success'); } catch { notify('Gagal menyalin', 'warning'); }
  };

  const pick = (f: Filter) => { setFilter(f); setIdx(0); };
  const fact = (k: string, v: ReactNode) => <div className="min-w-0"><dt className="text-note text-mute">{k}</dt><dd className="font-extrabold tabular-nums [overflow-wrap:anywhere]">{v}</dd></div>;

  return (
    <div className="text-body">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="tabular-nums"><strong className="text-title font-extrabold">{done}</strong> / {total} SN sudah receive di WMS</p>
          <ProgressBar pct={pct} className="mt-1" />
        </div>
        <button type="button" onClick={load} disabled={loading} aria-label="Muat ulang" className={`${BTN_GHOST} min-w-tap flex-none`}><RefreshCw size={18} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} /></button>
      </div>
      <Choice label="Status receive" className="mt-3 flex w-full" value={filter} onChange={pick}
        items={[['pending', `Belum (${total - done})`], ['done', `Sudah (${done})`], ['all', 'Semua']]} />

      {lot && (
        <p className="mt-2 flex items-center justify-between gap-2">
          <span>Hanya LOT <strong>{lot}</strong></span>
          <button type="button" onClick={() => { setLot(''); setIdx(0); }} className="min-h-tap font-bold underline underline-offset-4">Semua LOT</button>
        </p>
      )}

      {list.length === 0 ? (
        <div role="status" className="mt-3 bg-soft px-4 py-10 text-center text-lead font-bold">
          {total === 0 ? (loading ? 'Memuat SN...' : 'Belum ada SN yang di-scan untuk dokumen ini. Scan dulu di tab Scan SN.')
            : filter === 'pending' ? <span className="inline-flex items-center gap-2 text-ok-ink"><Check size={26} strokeWidth={3} aria-hidden />Semua SN sudah receive di WMS</span>
            : 'Tidak ada SN untuk filter ini.'}
        </div>
      ) : mode === 'card' && cur ? (
        <div className="mt-3">
          <BarcodeView value={cur.serial_number} zoom={zoom} />
          <p className="mt-1.5 select-all break-all text-center font-mono text-body font-extrabold sm:text-title">{cur.serial_number}</p>
          <dl className="mt-1.5 grid grid-cols-4 gap-2 border-t border-line pt-1.5">
            {fact('LOT', cur.lot_code)}{fact('PMRUN', cur.pmi_run_no)}{fact('CASEID', cur.case_number)}{fact('NET', `${cur.net_weight_kg} kg`)}
          </dl>
          {cur.is_exception && <p className="mt-2 text-note"><ExceptionNote>Exception: {cur.exception_reason}</ExceptionNote></p>}

          {cur.wms_received_at ? (
            <button type="button" onClick={() => setReceived(cur, false)} disabled={busy} className={`${ACT_SECONDARY} mt-3`}>
              <Check size={22} strokeWidth={3} aria-hidden className="text-ok-ink" />Sudah receive ({new Date(cur.wms_received_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}) · Batalkan
            </button>
          ) : (
            <button type="button" onClick={() => setReceived(cur, true)} disabled={busy} className={`${ACT_PRIMARY} mt-3`}>SUDAH RECEIVE DI WMS</button>
          )}
          <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <button type="button" onClick={() => setIdx(Math.max(0, safeIdx - 1))} disabled={safeIdx === 0} className={`${BTN_GHOST} min-h-12`}><ChevronLeft size={20} aria-hidden />Sebelumnya</button>
            <span className="min-w-12 text-center font-extrabold tabular-nums">{safeIdx + 1} / {list.length}</span>
            <button type="button" onClick={() => setIdx(Math.min(list.length - 1, safeIdx + 1))} disabled={safeIdx >= list.length - 1} className={`${BTN_GHOST} min-h-12`}>Berikutnya<ChevronRight size={20} aria-hidden /></button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
            <span className="text-note font-semibold text-mute">Zoom barcode</span>
            <Choice label="Zoom barcode" value={zoom} onChange={setZoom} items={ZOOMS.map(z => [z, `${z}%`])} />
            <button type="button" onClick={() => copySn(cur.serial_number)} className={BTN_GHOST}><Copy size={17} aria-hidden />Salin SN</button>
          </div>
          <p className="mt-2 text-note text-mute">Barcode terlalu rapat? Putar HP ke landscape atau naikkan zoom lalu geser.</p>
        </div>
      ) : (
        <div className="mt-3 max-h-[65vh] overflow-auto">
          <table className="w-full text-left text-note tabular-nums">
            <thead className={THEAD}><tr><th className="py-1.5 pr-2 font-semibold">LOT</th><th className="px-2 font-semibold max-sm:hidden">PMRUN</th><th className="px-2 font-semibold">CASEID</th><th className="px-2 font-semibold">SN</th><th className="pl-2 font-semibold">WMS</th></tr></thead>
            <tbody>
              {list.map((l, i) => (
                <tr key={l.id} onClick={() => { setIdx(i); setMode('card'); }} className="cursor-pointer border-b border-line hover:bg-soft">
                  {/* Tombol di sel pertama: baris juga bisa dibuka dari keyboard; klik diteruskan ke baris */}
                  <td className="pr-2"><button type="button" className="min-h-tap min-w-tap text-left text-body font-bold underline underline-offset-4">{l.lot_code}</button></td>
                  <td className="px-2 max-sm:hidden">{l.pmi_run_no}</td><td className="px-2 font-bold">{l.case_number}<span className="block whitespace-nowrap font-normal text-mute sm:hidden">PMRUN {l.pmi_run_no}</span></td>
                  <td className="px-1 font-mono text-mute sm:px-2">...{l.serial_number.slice(-8)}</td>
                  <td className="pl-2">{l.wms_received_at ? <LotStatus tone="done">Sudah</LotStatus> : <LotStatus tone="open">Belum</LotStatus>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Choice label="Tampilan" value={mode} onChange={setMode} items={[['card', 'Kartu'], ['list', 'Daftar']]} />
          <select value={lot} onChange={e => { setLot(e.target.value); setIdx(0); }} aria-label="LOT" className="min-h-tap min-w-0 flex-1 border border-ink bg-page px-2 text-note font-bold sm:max-w-56">
            <option value="">Semua LOT</option>{lots.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}
