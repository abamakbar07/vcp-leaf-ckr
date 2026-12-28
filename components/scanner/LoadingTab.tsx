/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { MutableRefObject, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { useStrayScan } from '@/components/scan/scanKeys';
import { parseHMSBarcode, getISOWeek } from '@/lib/utils';
import DispatchModal from './DispatchModal';
import PreloadMonitoringModal, { type PreloadRow } from './PreloadMonitoringModal';
import { monitorProgress } from '@/lib/preloadMonitoring';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import type { ScanCtx } from './useScanQueue';
import { ACT_PRIMARY } from '@/components/ui/styles';
import { StatusIcon } from '@/components/ui/status';
import ScanStage, { LotStatus, PickField, PickSummary, ProgressBar, type ScanIdle } from './ScanStage';
import { mark, shortDate, shortTime } from './scanMark';
import { LoadState, Notify, Order, ScanResult } from './types';

type LoadingCtx = Extract<ScanCtx, { tab: 'loading' }>;
const LOAD_TIMEOUT_MS = 15000;

interface Props {
  allOrders: Order[];
  whList: string[];
  defaultWH: string;
  checkerName: string;
  /** Admin/Administrator: foto AFTER boleh diupload walau scan loading belum lengkap */
  isAdmin?: boolean;
  notify: Notify;
  /** Popup konfirmasi (dari scan tab lain) sedang terbuka */
  dialogOpen: boolean;
  /** Masukkan 1 box ke antrean kirim */
  onScan: (raw: string, label: string, ctx: LoadingCtx) => void;
  /** Diisi tab ini: dipanggil setelah 1 box tersimpan. true = box ada di RIT yang sedang tampil (pesan sudah ditampilkan) */
  loadedListenerRef: MutableRefObject<((ctx: LoadingCtx) => boolean) | null>;
  backlog: ReactNode;
  result: ScanResult | null;
  onClearResult: () => void;
  onDone: () => void; // dipanggil setelah dispatch selesai (kembali ke tab Picking)
}

interface LoadLog { id: number; po_number: string; serial_number: string; is_loaded: boolean; net_weight_kg: number }

const whOf = (o: Order) => o.wh_id || 'WH01';
const ritOf = (o: Order) => o.arrival_time || '-';

export default function LoadingTab({ allOrders, whList, defaultWH, checkerName, isAdmin = false, notify, dialogOpen, onScan, loadedListenerRef, backlog, result, onClearResult, onDone }: Props) {
  const [wh, setWh] = useState(defaultWH);
  const [week, setWeek] = useState('');
  const [date, setDate] = useState('');
  const [rit, setRit] = useState('');
  const [logs, setLogs] = useState<LoadLog[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [showDispatch, setShowDispatch] = useState(false);
  const [dispatchTick, setDispatchTick] = useState(0); // naik setelah modal dispatch ditutup -> cek ulang status report
  const [poList, setPoList] = useState<string[]>([]);
  const [preload, setPreload] = useState<Record<string, PreloadRow>>({});
  const [stagingMori, setStagingMori] = useState<Record<string, string>>({});
  const [preloadError, setPreloadError] = useState<string | null>(null);
  const [preloadPo, setPreloadPo] = useState<string | null>(null);
  const [editPick, setEditPick] = useState(false); // kolom pilihan dibuka lagi setelah RIT terpilih
  const inputRef = useRef<HTMLInputElement>(null);
  // WH + tanggal + RIT yang dipilih. Jawaban untuk pilihan lain dibuang; scan hanya diterima setelah datanya tampil ('ready').
  const keyRef = useRef('');
  const [load, setLoad] = useState<LoadState>('idle');
  // Box yang tersimpan selama daftar sedang dimuat: jawaban server bisa belum memuatnya
  const savedSinceLoad = useRef<Set<number>>(new Set());

  const byWh = allOrders.filter(o => whOf(o) === wh);
  const weeks = Array.from(new Set(byWh.map(o => getISOWeek(o.arrival_date))));
  const dates = Array.from(new Set(byWh.filter(o => getISOWeek(o.arrival_date) === week).map(o => o.arrival_date)));
  const rits = Array.from(new Set(byWh.filter(o => o.arrival_date === date).map(ritOf)));

  // Monitoring kain mori sebelum loading (per PO dalam RIT ini) - lewat API karena tabelnya server-only
  const loadPreload = useCallback(async (key: string, r: string, pos: string[]) => {
    if (pos.length === 0) return;
    try {
      const q = new URLSearchParams([['rit', r], ...Array.from(new Set(pos)).map(p => ['po', p])]);
      const res = await fetch(`/api/scanner/preload-monitoring?${q}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      if (keyRef.current !== key) return;
      const map: Record<string, PreloadRow> = {};
      (j.rows || []).forEach((row: PreloadRow) => { map[row.po_number] = row; });
      setPreload(map);
      setStagingMori(j.stagingMori || {});
    } catch (err: any) { if (keyRef.current === key) setPreloadError(err.message); }
  }, []);

  const resetRit = () => {
    onClearResult();
    keyRef.current = '';
    setLogs([]); setLoad('idle'); setPanelOpen(false);
    setPoList([]); setPreload({}); setStagingMori({}); setPreloadError(null);
  };
  const fetchLogs = useCallback(async (w: string, d: string, r: string) => {
    const key = `${w}|${d}|${r}`;
    keyRef.current = key;
    savedSinceLoad.current = new Set();
    // Box RIT sebelumnya dikosongkan dulu: selama memuat (atau kalau gagal) tidak ada box RIT lain yang bisa tervalidasi
    setLogs([]); setLoad('loading'); setPanelOpen(true);
    onClearResult();
    try {
      const poList = allOrders
        .filter(o => whOf(o) === w && o.arrival_date === d && ritOf(o) === r)
        .map(o => o.po_number);
      setPoList(Array.from(new Set(poList)).sort());
      setPreload({});
      setStagingMori({});
      setPreloadError(null);
      loadPreload(key, r, poList);
      const q = new URLSearchParams({ rit: r });
      Array.from(new Set(poList)).forEach(po => q.append('po', po));
      const { logs: data } = await api<{ logs: LoadLog[] }>(`/api/scanner/loading?${q}`, { timeoutMs: LOAD_TIMEOUT_MS });
      if (keyRef.current !== key) return;
      setLogs(data.map(b => (savedSinceLoad.current.has(b.id) ? { ...b, is_loaded: true } : b)));
      setLoad('ready');
      setTimeout(() => inputRef.current?.focus(), 0);
    } catch (err: any) {
      if (keyRef.current !== key) return;
      setLoad('error');
      notify(`❌ Gagal memuat box RIT ${r}: ${err.message}`, 'error');
    }
  }, [allOrders, notify, loadPreload, onClearResult]);

  const onWh = (v: string) => { setWh(v); setWeek(''); setDate(''); setRit(''); resetRit(); };
  const onWeek = (v: string) => { setWeek(v); setDate(''); setRit(''); resetRit(); };
  const onDate = (v: string) => { setDate(v); setRit(''); resetRit(); };
  const onRit = (v: string) => {
    setRit(v);
    setEditPick(false);
    if (!v) return resetRit();
    fetchLogs(wh, date, v);
  };

  const total = logs.length;
  const loaded = logs.filter(b => b.is_loaded).length;
  const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
  const canDispatch = total > 0 && loaded >= total;
  const boxesOf = (po: string) => logs.filter(b => b.po_number === po).length;
  const preloadDone = poList.filter(po => monitorProgress(preload[po]).complete).length;
  const beetleTotal = poList.reduce((n, po) => n + (Number(preload[po]?.beetle_found) || 0), 0);

  useEffect(() => {
    loadedListenerRef.current = ctx => {
      savedSinceLoad.current.add(ctx.id);
      setLogs(prev => prev.map(b => (b.id === ctx.id ? { ...b, is_loaded: true } : b)));
      if (rit !== ctx.rit || !poList.includes(ctx.po)) return false;
      const saved = mark('MASUK TRUK', logs.find(b => b.id === ctx.id)?.serial_number ?? '');
      if (!preloadError && !monitorProgress(preload[ctx.po]).complete) {
        notify(`✅ VALID! Box Masuk Truk. ⚠️ Monitoring sebelum loading PO ${ctx.po} belum lengkap.`, 'warning', false, saved);
      } else notify('✅ VALID! Box Masuk Truk.', 'success', false, saved);
      return true;
    };
    return () => { loadedListenerRef.current = null; };
  });

  const scanBox = (raw: string) => {
    if (!raw) return;
    if (dialogOpen) return notify('❌ Scan TIDAK diproses. Selesaikan konfirmasi dulu, lalu scan ulang box ini.', 'error');
    if (!rit) return notify('⚠️ Pilih RIT / Jam dulu!', 'warning');
    if (load !== 'ready') return notify(`❌ Scan TIDAK diproses: box RIT ${rit} belum selesai dimuat. Tunggu, lalu scan ulang box ini.`, 'error');
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) return notify(`❌ ${parsed.message}`, 'error', false, mark('DITOLAK', raw));

    const box = logs.find(b => b.serial_number === parsed.serialNumber);
    if (!box) return notify(`❌ SALAH BARANG! Box ${parsed.serialNumber} BUKAN milik RIT ini / Belum di-Picking!`, 'error', false, mark('SALAH BARANG', raw));
    if (box.is_loaded) return notify('⚠️ DUPLIKAT! Box ini SUDAH tervalidasi masuk truk.', 'warning', false, mark('SUDAH MASUK TRUK', raw));
    onScan(raw, parsed.serialNumber, { tab: 'loading', po: box.po_number, rit, date, id: box.id });
  };

  const handleScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = e.currentTarget.value.trim();
    e.currentTarget.value = '';
    scanBox(raw);
  };

  // Scan saat fokus tidak di kolom scan (mis. setelah menutup form PO) tetap diproses
  useStrayScan(!dialogOpen, raw => {
    if (preloadPo || showDispatch) return notify('❌ Scan TIDAK diproses. Tutup jendela ini dulu, lalu scan ulang box ini.', 'error');
    scanBox(raw);
  });
  const focusScan = () => inputRef.current?.focus({ preventScroll: true });
  useEffect(() => {
    if (!dialogOpen || !inputRef.current?.value) return;
    inputRef.current.value = '';
    notify('❌ Scan TIDAK diproses. Selesaikan konfirmasi dulu, lalu scan ulang box ini.', 'error');
  }, [dialogOpen, notify]);

  // --- TAMPILAN ---
  const pickOpen = !rit || editPick;
  const idle: ScanIdle = load === 'ready' && total > 0
    ? { left: total - loaded, unit: 'box lagi', note: `${loaded} dari ${total} box masuk truk`, pct }
    : { note: load === 'loading' ? `Memuat box RIT ${shortTime(rit)}...` : load === 'error' ? 'Box gagal dimuat. Tekan Muat ulang di bawah.' : 'Belum ada box di staging RIT ini' };

  return (
    <div>
      {rit && <PickSummary main={`RIT ${shortTime(rit)}`} rest={`${wh} · ${shortDate(date)} · ${poList.length} PO`} open={editPick} onToggle={() => setEditPick(v => !v)} />}
      {pickOpen && (
        <div className="grid grid-cols-2 gap-3 border-b border-line p-3">
          <PickField label="Gudang" value={wh} onChange={onWh} empty="Pilih gudang" options={whList.map(w => ({ value: w, label: w }))} />
          <PickField label="Minggu" value={week} onChange={onWeek} disabled={!wh} empty="Pilih minggu" options={weeks.map(w => ({ value: w, label: w }))} />
          <PickField label="Tanggal tiba" value={date} onChange={onDate} disabled={!week} empty="Pilih tanggal" options={dates.map(d => ({ value: d, label: d }))} />
          <PickField label="RIT / jam" value={rit} onChange={onRit} disabled={!date} empty="Pilih RIT" options={rits.map(r => ({ value: r, label: r }))} />
        </div>
      )}

      <ScanStage result={result} onClear={onClearResult} idle={idle} showPanel={!pickOpen} inputRef={inputRef} onKeyDown={handleScan}
        placeholder="Scan Serial Number..." label="Scan box masuk truk" backlog={backlog} />

      {!panelOpen && <p className="p-4 text-center text-mute">Pilih RIT untuk memuat daftar box</p>}

      {panelOpen && (
        <div className="px-3 pt-3">
          {load === 'error' && (
            <button type="button" onClick={() => fetchLogs(wh, date, rit)} className={`${ACT_PRIMARY} mb-3`}>
              Muat ulang box RIT {shortTime(rit)}
            </button>
          )}
          <div className="flex justify-between gap-3 border-b border-line py-1.5"><span>Total Box di Staging:</span><strong className="tabular-nums">{total} Box</strong></div>
          <div className="flex justify-between gap-3 py-1.5"><span>Tervalidasi Masuk Truk:</span><strong className="tabular-nums">{loaded} Box</strong></div>
          <ProgressBar pct={pct} />

          {/* MONITORING KAIN MORI SEBELUM LOADING (per PO) */}
          <h2 className="mt-7 flex items-end justify-between gap-3 border-b-[3px] border-ink pb-1.5 text-lead font-extrabold">
            Monitoring sebelum loading <span className="flex-none tabular-nums">{preloadDone}/{poList.length} PO</span>
          </h2>
          <p className="py-2 text-note text-mute">Cek serrico, beetle dan kain mori tiap PO sebelum box dimuat.</p>
          {preloadError && <p className="mb-2 font-bold text-bad-ink">Gagal memuat data monitoring: {preloadError}</p>}
          {beetleTotal > 0 && <p className="mb-2 flex items-center gap-2 bg-bad px-3 py-2 font-bold text-on-status"><StatusIcon tone="warning" size={22} /> Ada {beetleTotal} temuan beetle di RIT ini.</p>}
          <ul>
            {poList.map(po => {
              const row = preload[po];
              const st = monitorProgress(row);
              const beetle = Number(row?.beetle_found) || 0;
              return (
                <li key={po} className="border-t border-line">
                  <button type="button" onClick={() => setPreloadPo(po)} className="flex min-h-16 w-full items-center justify-between gap-3 py-2 text-left hover:bg-soft">
                    <span className="min-w-0">
                      <span className="block font-bold">PO {po}</span>
                      <span className="block text-note text-mute">
                        {boxesOf(po)} box · serrico {st.serrico ? 'sudah' : 'belum'} · mori {stagingMori[po] || '-'} {st.mori ? 'sudah' : 'belum'}
                        {row ? <> · beetle <strong className={beetle > 0 ? 'text-bad-ink' : ''}>{beetle}</strong></> : null}
                      </span>
                    </span>
                    <span className="flex flex-none items-center gap-1">
                      <LotStatus tone={st.complete ? 'done' : row ? 'part' : 'open'}>{st.complete ? 'Lengkap' : row ? `Foto ${st.photos}/3` : 'Isi'}</LotStatus>
                      <ChevronRight size={22} aria-hidden />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <h2 className="mt-7 border-b-[3px] border-ink pb-1.5 text-lead font-extrabold">Foto dan laporan armada</h2>
          <button type="button" onClick={() => setShowDispatch(true)} className={`${ACT_PRIMARY} mt-3`}>Foto serrico &amp; dispatch</button>
          {!canDispatch && (
            <p className={`mt-1.5 text-note ${isAdmin ? 'font-semibold text-warn-ink' : 'text-mute'}`}>
              {isAdmin
                ? `Bypass Admin: foto AFTER bisa diupload walau scan loading baru ${loaded}/${total} box.`
                : 'Foto BEFORE bisa disimpan sekarang. Foto AFTER aktif setelah semua box masuk truk.'}
            </p>
          )}
          <GenerateReportButton
            className="mt-4"
            target={{ scope: 'dispatch', wh_id: wh, arrival_date: date, arrival_time: rit }}
            refreshKey={dispatchTick}
            label="Buat laporan armada"
            notify={(m, t) => notify(m, t, true)}
          />
        </div>
      )}

      {preloadPo && (
        <PreloadMonitoringModal
          po={preloadPo} rit={rit} whId={wh} totalBox={boxesOf(preloadPo)}
          existing={preload[preloadPo] || null}
          stagingMori={stagingMori[preloadPo] || null}
          checkerName={checkerName} notify={notify}
          onClose={() => { setPreloadPo(null); focusScan(); }}
          onSaved={row => {
            setPreload(p => ({ ...p, [row.po_number]: row }));
            setPreloadPo(null);
            setDispatchTick(t => t + 1);
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
        />
      )}

      {showDispatch && (
        <DispatchModal
          whId={wh}
          loadDate={date}
          loadRit={rit}
          allLoaded={canDispatch}
          adminBypass={isAdmin && !canDispatch}
          notify={notify}
          onClose={() => { setShowDispatch(false); setDispatchTick(t => t + 1); focusScan(); }}
          onDone={() => { setShowDispatch(false); onDone(); }}
        />
      )}
    </div>
  );
}