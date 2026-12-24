/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useRef, useState } from 'react';
import { api } from '@/lib/apiClient';
import { parseHMSBarcode, getISOWeek } from '@/lib/utils';
import DispatchModal from './DispatchModal';
import PreloadMonitoringModal, { type PreloadRow } from './PreloadMonitoringModal';
import { monitorProgress } from '@/lib/preloadMonitoring';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import { Notify, Order } from './types';

interface Props {
  allOrders: Order[];
  whList: string[];
  defaultWH: string;
  checkerName: string;
  /** Admin/Administrator: foto AFTER boleh diupload walau scan loading belum lengkap */
  isAdmin?: boolean;
  notify: Notify;
  onDone: () => void; // dipanggil setelah dispatch selesai (kembali ke tab Picking)
}

interface LoadLog { id: number; po_number: string; serial_number: string; is_loaded: boolean; net_weight_kg: number }

const whOf = (o: Order) => o.wh_id || 'WH01';
const ritOf = (o: Order) => o.arrival_time || '-';

export default function LoadingTab({ allOrders, whList, defaultWH, checkerName, isAdmin = false, notify, onDone }: Props) {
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
  const inputRef = useRef<HTMLInputElement>(null);
  // Scan diproses berurutan: scan yang masuk saat request sebelumnya berjalan ikut antre, tidak hilang
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingRef = useRef<Set<number>>(new Set());

  const byWh = allOrders.filter(o => whOf(o) === wh);
  const weeks = Array.from(new Set(byWh.map(o => getISOWeek(o.arrival_date))));
  const dates = Array.from(new Set(byWh.filter(o => getISOWeek(o.arrival_date) === week).map(o => o.arrival_date)));
  const rits = Array.from(new Set(byWh.filter(o => o.arrival_date === date).map(ritOf)));

  // Monitoring kain mori sebelum loading (per PO dalam RIT ini) - lewat API karena tabelnya server-only
  const loadPreload = useCallback(async (r: string, pos: string[]) => {
    if (pos.length === 0) return;
    try {
      const q = new URLSearchParams([['rit', r], ...Array.from(new Set(pos)).map(p => ['po', p])]);
      const res = await fetch(`/api/scanner/preload-monitoring?${q}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      const map: Record<string, PreloadRow> = {};
      (j.rows || []).forEach((row: PreloadRow) => { map[row.po_number] = row; });
      setPreload(map);
      setStagingMori(j.stagingMori || {});
    } catch (err: any) { setPreloadError(err.message); }
  }, []);

  const fetchLogs = useCallback(async (w: string, d: string, r: string) => {
    notify('⏳ Memuat data staging RIT...', 'warning', true);
    setPanelOpen(true);
    try {
      const poList = allOrders
        .filter(o => whOf(o) === w && o.arrival_date === d && ritOf(o) === r)
        .map(o => o.po_number);
      setPoList(Array.from(new Set(poList)).sort());
      setPreload({});
      setPreloadError(null);
      loadPreload(r, poList);
      const q = new URLSearchParams({ rit: r });
      Array.from(new Set(poList)).forEach(po => q.append('po', po));
      const { logs: data } = await api<{ logs: any[] }>(`/api/scanner/loading?${q}`);
      setLogs(data);
      setTimeout(() => inputRef.current?.focus(), 0);
    } catch (err: any) { notify(`❌ Error loading data: ${err.message}`, 'error'); }
  }, [allOrders, notify, loadPreload]);

  const resetPreload = () => { setPoList([]); setPreload({}); setStagingMori({}); setPreloadError(null); };
  const onWh = (v: string) => { setWh(v); setWeek(''); setDate(''); setRit(''); setLogs([]); setPanelOpen(false); resetPreload(); };
  const onWeek = (v: string) => { setWeek(v); setDate(''); setRit(''); setLogs([]); setPanelOpen(false); resetPreload(); };
  const onDate = (v: string) => { setDate(v); setRit(''); setLogs([]); setPanelOpen(false); resetPreload(); };
  const onRit = (v: string) => {
    setRit(v);
    if (!v) { setPanelOpen(false); setLogs([]); resetPreload(); return; }
    fetchLogs(wh, date, v);
  };

  const total = logs.length;
  const loaded = logs.filter(b => b.is_loaded).length;
  const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
  const canDispatch = total > 0 && loaded >= total;
  const boxesOf = (po: string) => logs.filter(b => b.po_number === po).length;
  const preloadDone = poList.filter(po => monitorProgress(preload[po]).complete).length;
  const beetleTotal = poList.reduce((n, po) => n + (Number(preload[po]?.beetle_found) || 0), 0);

  const saveLoaded = async (box: LoadLog) => {
    try {
      // loaded_by = user yang login (diisi server)
      await api('/api/scanner/loading', { method: 'POST', json: { action: 'load', id: box.id } });
      setLogs(prev => prev.map(b => (b.id === box.id ? { ...b, is_loaded: true } : b)));
      if (!preloadError && !monitorProgress(preload[box.po_number]).complete) {
        notify(`✅ VALID! Box Masuk Truk. ⚠️ Monitoring sebelum loading PO ${box.po_number} belum lengkap.`, 'warning');
      } else notify('✅ VALID! Box Masuk Truk.', 'success');
    } catch (err: any) {
      notify(`❌ Box ...${box.serial_number.slice(-8)} BELUM tersimpan, scan ulang: ${err.message}`, 'error');
    } finally { pendingRef.current.delete(box.id); }
  };

  const handleScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = e.currentTarget.value.trim();
    e.currentTarget.value = '';
    if (!raw) return;

    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) return notify(`❌ ${parsed.message}`, 'error');

    const box = logs.find(b => b.serial_number === parsed.serialNumber);
    if (!box) return notify(`❌ SALAH BARANG! Box ${parsed.serialNumber} BUKAN milik RIT ini / Belum di-Picking!`, 'error');
    if (box.is_loaded || pendingRef.current.has(box.id)) return notify('⚠️ DUPLIKAT! Box ini SUDAH tervalidasi masuk truk.', 'warning');

    pendingRef.current.add(box.id);
    queueRef.current = queueRef.current.then(() => saveLoaded(box));
  };

  const selectCls = 'w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold bg-white disabled:opacity-50';

  return (
    <div className="bg-white p-4 rounded-lg shadow-sm border-t-4 border-orange-500">
      <h2 className="font-bold text-orange-600 mb-4">🚚 Validasi Muat Barang (Outbound)</h2>

      <div className="mb-3">
        <label className="block text-xs font-bold text-gray-500 mb-1">0. Warehouse (WHID):</label>
        <select value={wh} onChange={e => onWh(e.target.value)} className={selectCls}>
          <option value="">-- Pilih WHID --</option>
          {whList.map(w => <option key={w} value={w}>{w}</option>)}
        </select>
      </div>

      <div className="mb-3">
        <label className="block text-xs font-bold text-gray-500 mb-1">1. Week Kedatangan:</label>
        <select value={week} onChange={e => onWeek(e.target.value)} disabled={!wh} className={selectCls}>
          <option value="">- Pilih Week -</option>
          {weeks.map(w => <option key={w} value={w}>{w}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1">2. Tanggal Kedatangan:</label>
          <select value={date} onChange={e => onDate(e.target.value)} disabled={!week} className={selectCls}>
            <option value="">- Date -</option>
            {dates.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1">3. Pilih RIT / Jam:</label>
          <select value={rit} onChange={e => onRit(e.target.value)} disabled={!date} className={selectCls}>
            <option value="">- RIT -</option>
            {rits.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
      </div>

      {panelOpen && (
        <div className="mt-3">
          <div className="bg-blue-50 border border-dashed border-orange-500 rounded-lg p-3 mb-3 text-sm">
            <div className="flex justify-between mb-1"><span>Total Box di Staging:</span><strong>{total} Box</strong></div>
            <div className="flex justify-between mb-2"><span>Tervalidasi Masuk Truk:</span><strong className="text-green-600">{loaded} Box</strong></div>
            <div className="bg-gray-200 rounded-md h-3.5 overflow-hidden">
              <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: pct >= 100 ? '#38a169' : '#dd6b20' }} />
            </div>
          </div>

          {/* MONITORING KAIN MORI SEBELUM LOADING (per PO) */}
          <div className="border border-gray-200 rounded-lg p-3 mb-3">
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-sm text-gray-800">🧺 Monitoring Sebelum Loading (per PO)</span>
              <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md ${
                poList.length > 0 && preloadDone === poList.length ? 'bg-green-100 text-green-900' : 'bg-orange-100 text-orange-900'}`}>
                {preloadDone}/{poList.length} PO
              </span>
            </div>
            <p className="text-[11px] text-gray-500 mb-2">Cek serrico, temuan beetle &amp; kain mori tiap PO sebelum box dimuat. Foto masuk report evidence PO &amp; armada.</p>
            {preloadError && <p className="text-xs text-red-600 mb-2">⚠️ Gagal memuat data monitoring: {preloadError}</p>}
            {beetleTotal > 0 && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-md p-2 mb-2">🐞 Ada {beetleTotal} temuan beetle di RIT ini.</p>}
            <ul className="divide-y divide-gray-100">
              {poList.map(po => {
                const row = preload[po];
                const st = monitorProgress(row);
                const beetle = Number(row?.beetle_found) || 0;
                return (
                  <li key={po}>
                    <button onClick={() => setPreloadPo(po)} className="w-full min-h-12 flex items-center justify-between gap-2 py-2 text-left">
                      <span className="min-w-0">
                        <span className="block font-bold text-sm">PO {po}</span>
                        <span className="block text-[11px] text-gray-500">
                          {boxesOf(po)} box · serrico {st.serrico ? '✅' : '⬜'} · kain mori {stagingMori[po] || '-'} {st.mori ? '✅' : '⬜'}
                          {row ? <> · beetle <strong className={beetle > 0 ? 'text-red-600' : ''}>{beetle}</strong></> : null}
                        </span>
                      </span>
                      <span className={`flex-none text-[10px] font-extrabold px-2 py-1 rounded-md ${
                        st.complete ? 'bg-green-100 text-green-900' : row ? 'bg-orange-100 text-orange-900' : 'bg-gray-200 text-gray-600'}`}>
                        {st.complete ? 'LENGKAP' : row ? `SEBAGIAN ${st.photos}/3` : 'ISI'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="bg-orange-50 border-2 border-orange-500 rounded-lg p-3 mb-3 sticky top-0 z-40">
            <label className="block text-xs font-bold text-orange-600 mb-1">SCAN BOX MASUK TRUK (VALIDASI):</label>
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onKeyDown={handleScan}
              placeholder="Scan Serial Number..."
              className="w-full min-h-14 border-2 border-orange-500 rounded-lg text-center font-mono font-bold text-xl tracking-wider focus:outline-none focus:ring-4 focus:ring-orange-200"
            />
          </div>

          <button
            onClick={() => setShowDispatch(true)}
            className="w-full min-h-12 rounded-lg bg-green-700 text-white font-bold text-sm"
          >
            📸 FOTO SERRICO &amp; DISPATCH (BEFORE / AFTER)
          </button>
          {!canDispatch && (
            <p className={`mt-1.5 text-xs text-center ${isAdmin ? 'text-orange-700 font-semibold' : 'text-gray-500'}`}>
              {isAdmin
                ? `🔓 Bypass Admin: foto AFTER bisa diupload walau scan loading baru ${loaded}/${total} box.`
                : 'Foto BEFORE bisa disimpan sekarang. Foto AFTER aktif setelah semua box tervalidasi masuk truk.'}
            </p>
          )}

          <div className="mt-3 pt-3 border-t border-dashed border-gray-300">
            <label className="block text-xs font-bold text-gray-500 mb-1">Report evidence armada (untuk grup WhatsApp):</label>
            <GenerateReportButton
              target={{ scope: 'dispatch', wh_id: wh, arrival_date: date, arrival_time: rit }}
              refreshKey={dispatchTick}
              label="📤 Buat Laporan Armada"
              notify={(m, t) => notify(m, t, true)}
            />
          </div>
        </div>
      )}

      {preloadPo && (
        <PreloadMonitoringModal
          po={preloadPo} rit={rit} whId={wh} totalBox={boxesOf(preloadPo)}
          existing={preload[preloadPo] || null}
          stagingMori={stagingMori[preloadPo] || null}
          checkerName={checkerName} notify={notify}
          onClose={() => setPreloadPo(null)}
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
          onClose={() => { setShowDispatch(false); setDispatchTick(t => t + 1); }}
          onDone={() => { setShowDispatch(false); onDone(); }}
        />
      )}
    </div>
  );
}