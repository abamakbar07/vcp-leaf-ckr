/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { MutableRefObject, ReactNode, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, apiScan } from '@/lib/apiClient';
import { isTextField, useStrayScan } from '@/components/scan/scanKeys';
import { parseHMSBarcode, getISOWeek } from '@/lib/utils';
import PickingLogsModal from './PickingLogsModal';
import { ensureIb, unsentReason, type ScanCtx, type ScanOutcome, type SettledOutcome } from './useScanQueue';
import { DEFAULT_FUM_LIMIT, IbCache, checkFumigation, fmtDate, ibStaleness, loadFumigationLimit, type FumCheck, type SnapshotMeta } from '@/lib/inventory';
import { AskOperator, LoadState, Notify, Order } from './types';

type PickingCtx = Extract<ScanCtx, { tab: 'picking' }>;
const LOAD_TIMEOUT_MS = 15000;

interface Props {
  active: boolean;
  allOrders: Order[];
  whList: string[];
  skuRef: MutableRefObject<Map<string, number>>;
  typeMap: Map<string, string>;
  notify: Notify;
  ask: AskOperator;
  /** Popup konfirmasi sedang terbuka */
  dialogOpen: boolean;
  submit: (raw: string, label: string, ctx: ScanCtx, send: () => Promise<SettledOutcome>) => Promise<ScanOutcome>;
  /** Diisi tab ini: pengirim 1 box picking, dipakai juga untuk kirim ulang dari tab lain */
  sendRef: MutableRefObject<((raw: string, ctx: PickingCtx, resend: boolean) => Promise<SettledOutcome>) | null>;
  backlog: ReactNode;
}

interface SavedPick { lot: string; net: number; ok: boolean }

const whOf = (o: Order) => o.wh_id || 'WH01';
type RowStatus = 'OPEN' | 'PARTIAL' | 'DONE' | 'OVER' | 'DI LUAR ORDER';

function PickingTab({ active, allOrders, whList, skuRef, typeMap, notify, ask, dialogOpen, submit, sendRef, backlog }: Props) {
  const [wh, setWh] = useState('');
  const [week, setWeek] = useState('');
  const [date, setDate] = useState('');
  const [targets, setTargets] = useState<Map<string, number>>(new Map());   // lot -> target CT
  const [pickedKg, setPickedKg] = useState<Map<string, number>>(new Map()); // lot -> total kg
  const [boxes, setBoxes] = useState<Map<string, number>>(new Map());       // lot -> jumlah box
  const [load, setLoad] = useState<LoadState>('idle');
  const loaded = load === 'ready';
  const [keyboardOn, setKeyboardOn] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [mode, setMode] = useState<'scan' | 'manual'>('scan');
  const [sortBy, setSortBy] = useState<'lot' | 'type'>('lot'); // urutan tabel: LOT A-Z, atau per Material Type lalu LOT
  const [manual, setManual] = useState<Map<string, number>>(new Map());   // lot -> CT yang diisi manual
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [okKg, setOkKg] = useState<Map<string, number>>(new Map());        // lot -> kg hasil scan dengan fumigasi OK
  const [ibMeta, setIbMeta] = useState<SnapshotMeta | null>(null);
  const [ibTick, setIbTick] = useState(0);
  const [fumLimit, setFumLimit] = useState(DEFAULT_FUM_LIMIT);

  const ibRef = useRef(new IbCache());
  const fumLimitRef = useRef(DEFAULT_FUM_LIMIT);
  const okKgRef = useRef(okKg);
  const manualRef = useRef(manual);
  const inputRef = useRef<HTMLInputElement>(null);
  const targetsRef = useRef(targets);
  const pickedRef = useRef(pickedKg);
  // Pilihan di layar (WH + tanggal) dan pilihan yang datanya sudah tampil. Scan hanya diterima kalau keduanya sama.
  const keyRef = useRef('');
  const loadedKeyRef = useRef('');
  // Total per LOT = daftar SN dari server + SN yang baru tersimpan dari halaman ini (digabung per SN, jadi tidak pernah dobel / hilang)
  const serverPicks = useRef<Map<string, SavedPick>>(new Map());
  const recentPicks = useRef<Map<string, SavedPick & { at: number }>>(new Map());
  const clockRef = useRef(0);
  const loadSeqRef = useRef(0);

  const applyTargets = (m: Map<string, number>) => { targetsRef.current = m; setTargets(m); };
  const applyPicked = (kg: Map<string, number>, bx: Map<string, number>) => { pickedRef.current = kg; setPickedKg(kg); setBoxes(bx); };
  const applyOk = (m: Map<string, number>) => { okKgRef.current = m; setOkKg(m); };
  const applyManual = (m: Map<string, number>) => { manualRef.current = m; setManual(m); };
  const stdOf = (lot: string) => skuRef.current.get(lot) || 200;

  const showPicks = useCallback(() => {
    const kg = new Map<string, number>(), bx = new Map<string, number>(), ok = new Map<string, number>();
    new Map<string, SavedPick>([...recentPicks.current, ...serverPicks.current]).forEach(p => {
      kg.set(p.lot, (kg.get(p.lot) || 0) + p.net);
      bx.set(p.lot, (bx.get(p.lot) || 0) + 1);
      if (p.ok) ok.set(p.lot, (ok.get(p.lot) || 0) + p.net);
    });
    applyOk(ok);
    applyPicked(kg, bx);
  }, []);

  useEffect(() => {
    loadFumigationLimit().then(n => { fumLimitRef.current = n; setFumLimit(n); });
    ibRef.current.loadMeta().then(m => setIbMeta(m));
  }, []);

  const focusScan = () => setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  useEffect(() => { if (active) focusScan(); }, [active]);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !dialogOpen && active) focusScan();
    wasOpen.current = dialogOpen;
    // Popup muncul di tengah scan: sisa ketikan di kolom dibuang supaya tidak menempel ke barcode berikutnya
    if (dialogOpen && inputRef.current?.value) {
      inputRef.current.value = '';
      notify('❌ Scan TIDAK diproses. Selesaikan konfirmasi dulu, lalu scan ulang box ini.', 'error');
    }
  }, [dialogOpen, active, notify]);

  // --- dropdown turunan ---
  const byWH = allOrders.filter(o => whOf(o) === wh);
  const weeks = Array.from(new Set(byWH.map(o => getISOWeek(o.arrival_date))));
  const dates = Array.from(new Set(byWH.filter(o => getISOWeek(o.arrival_date) === week).map(o => o.arrival_date)));

  // --- load target (semua PO di tanggal + WH ini) & hasil picking ---
  const loadData = useCallback(async (w: string, d: string) => {
    if (!w || !d) return;
    const key = `${w}|${d}`;
    const seq = ++loadSeqRef.current;
    const startedAt = ++clockRef.current;
    const stale = () => keyRef.current !== key || seq !== loadSeqRef.current; // sudah pindah tanggal / ada permintaan yang lebih baru
    try {
      // Server: item semua PO (WH + tanggal) yang sudah difilter per PO+RIT, hasil scan picking & picking manual
      const { items, logs, manual } = await api<{ items: any[]; logs: any[]; manual: { lot_code: string; qty_ct: number }[] }>(
        `/api/scanner/picking?${new URLSearchParams({ wh: w, date: d })}`, { timeoutMs: LOAD_TIMEOUT_MS });
      if (stale()) return;

      const t = new Map<string, number>();
      items.forEach(i => {
        t.set(i.lot_code, +((t.get(i.lot_code) || 0) + Number(i.qty_usage_ct)).toFixed(2));
      });

      // Picking manual (tabel opsional; kalau belum ada server mengembalikan [])
      const man = new Map<string, number>();
      manual.forEach(r => man.set(r.lot_code, Number(r.qty_ct)));

      // Inventory Balance untuk LOT di order ini + LOT yang sudah ter-scan
      const ibOk = await ensureIb(ibRef.current, Array.from(new Set([...t.keys(), ...logs.map(l => l.lot_code)])));
      if (stale()) return;
      if (ibOk) setIbTick(x => x + 1);

      serverPicks.current = new Map(logs.map(l => [l.serial_number, { lot: l.lot_code, net: Number(l.net_weight_kg), ok: l.fum_status === 'OK' }]));
      // Yang tersimpan sebelum permintaan ini dikirim sudah tercakup di jawaban server (atau sudah dihapus dari Log)
      recentPicks.current.forEach((p, sn) => { if (p.at <= startedAt) recentPicks.current.delete(sn); });
      showPicks();
      applyManual(man);
      setDrafts({});
      applyTargets(t);
      loadedKeyRef.current = key;
      setLoad('ready');
    } catch (err: any) {
      if (stale()) return;
      notify(`❌ Gagal load data picking: ${err.message}`, 'error');
      if (loadedKeyRef.current !== key) setLoad('error');
    }
  }, [notify, showPicks]);

  const resetData = (w = '', d = '') => {
    keyRef.current = w && d ? `${w}|${d}` : ''; loadedKeyRef.current = '';
    serverPicks.current = new Map(); recentPicks.current = new Map();
    applyTargets(new Map()); showPicks(); applyManual(new Map()); setDrafts({}); setLoad(keyRef.current ? 'loading' : 'idle');
  };
  const onWh = (v: string) => { setWh(v); setWeek(''); setDate(''); resetData(); };
  const onWeek = (v: string) => { setWeek(v); setDate(''); resetData(); };
  const onDate = (v: string) => { setDate(v); resetData(wh, v); if (v) loadData(wh, v); focusScan(); };

  // --- tabel per LOT (picked = hasil scan + isian manual) ---
  const rows = useMemo(() => {
    const lots = Array.from(new Set([...targets.keys(), ...pickedKg.keys(), ...manual.keys()]));
    const list = lots.map(lot => {
      const target = targets.get(lot);
      const std = skuRef.current.get(lot) || 200;
      const scanCt = +((pickedKg.get(lot) || 0) / std).toFixed(2);
      const manualCt = +(manual.get(lot) || 0).toFixed(2);
      const picked = +(scanCt + manualCt).toFixed(2);
      let status: RowStatus;
      if (target === undefined) status = 'DI LUAR ORDER';
      else if (picked > target + 0.05) status = 'OVER';
      else if (picked >= target - 0.05) status = 'DONE';
      else if (picked > 0) status = 'PARTIAL';
      else status = 'OPEN';
      return { lot, type: typeMap.get(lot) || '', target: target ?? 0, picked, scanCt, manualCt, boxes: boxes.get(lot) || 0, status, inOrder: target !== undefined };
    });
    const typeKey = (t: string) => (t === '' ? '\uffff' : t); // LOT tanpa type di paling bawah
    return list.sort((a, b) =>
      Number(b.inOrder) - Number(a.inOrder) ||
      (sortBy === 'type' ? typeKey(a.type).localeCompare(typeKey(b.type)) : 0) ||
      a.lot.localeCompare(b.lot));
  }, [targets, pickedKg, boxes, manual, skuRef, typeMap, sortBy]);

  // Stok IB per LOT: loop semua baris IB tiap LOT, jadi dihitung sekali per perubahan data, bukan tiap render.
  // ibRef berubah bersama ibTick (load), jadi memo ini tidak basi.
  const ibByLot = useMemo(() => {
    const m = new Map<string, { st: ReturnType<IbCache['stock']> | null }>();
    rows.forEach(r => {
      const st = ibMeta && date ? ibRef.current.stock(r.lot, date, fumLimit) : null;
      m.set(r.lot, { st });
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, ibMeta, date, fumLimit, ibTick]);

  const totalTarget = rows.reduce((s, r) => s + r.target, 0);
  const fulfilled = rows.filter(r => r.inOrder).reduce((s, r) => s + Math.min(r.picked, r.target), 0);
  const extraCT = rows.filter(r => !r.inOrder || r.picked > r.target).reduce((s, r) => s + (r.inOrder ? r.picked - r.target : r.picked), 0);
  const totalBoxes = rows.reduce((s, r) => s + r.boxes, 0);
  const totalManual = rows.reduce((s, r) => s + r.manualCt, 0);
  const pct = totalTarget > 0 ? Math.round((fulfilled / totalTarget) * 100) : 0;

  // --- kirim 1 scan picking ke WH + tanggal yang dibawa scan (ctx), bukan yang sedang tampil ---
  // Tidak ada yang memblokir kecuali SN dobel; umur fumigasi > batas memunculkan popup konfirmasi.
  // Melempar error = box belum tersimpan (masuk daftar kirim ulang).
  const sendPicking = useCallback(async (raw: string, ctx: PickingCtx, resend: boolean): Promise<SettledOutcome> => {
    const { wh: w, date: d } = ctx;
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) { notify(`❌ ${parsed.message}`, 'error'); return 'rejected'; }
    const lot = parsed.lotCode, box = `Box ${parsed.caseNo}`;
    if (resend && !ibRef.current.metaLoaded) throw new Error('Data fumigasi masih dimuat. Tekan Kirim ulang sebentar lagi.');

    // Umur fumigasi sampai tanggal order/pengiriman (d)
    let fum: FumCheck | null = null;
    if (ibRef.current.meta) {
      await ensureIb(ibRef.current, [lot]);
      fum = checkFumigation(ibRef.current.lookup(parsed.serialNumber), d, fumLimitRef.current);
    }
    if (fum?.status === 'EXPIRED') {
      notify('⚠️ Fumigasi melebihi batas!', 'warning');
      const ok = await ask({
        title: `⚠️ FUMIGASI > ${fumLimitRef.current} HARI`,
        message: `${box} · tgl ${fmtDate(d)}\nSN [${parsed.serialNumber}]\n${fum.message}\n\nTetap catat sebagai picked?`,
        confirmLabel: 'TETAP SIMPAN',
      });
      if (!ok) { notify(`${box} dibatalkan, TIDAK disimpan.`, 'warning'); return 'rejected'; }
    }

    // scanned_by = user yang login (server); sqlMissing = kolom fumigasi belum ada, scan tetap tersimpan
    let res: { duplicate: boolean; sqlMissing: boolean }, retried: boolean;
    try {
      ({ data: res, retried } = await apiScan<{ duplicate: boolean; sqlMissing: boolean }>('/api/scanner/picking', {
        method: 'POST',
        json: {
          wh: w, date: d,
          scan: {
            serial_number: parsed.serialNumber, lot_code: lot, pmi_run_no: parsed.pmiRunNo, case_number: parsed.caseNo,
            gross_weight_kg: parsed.grossWeight, net_weight_kg: parsed.netWeight, moisture: parsed.moisture, grade_code: parsed.gradeCode,
          },
          fum: { fumigation_date: fum?.fumDate ?? null, aging_days: fum?.ageDays ?? null, fum_status: fum?.status ?? null },
        },
      }));
    } catch (e) {
      if (unsentReason(e) !== null) throw e;
      notify(`❌ ${box}: ${(e as ApiError).message}`, 'error');
      return 'rejected';
    }
    // Duplikat setelah kirim ulang = kiriman sebelumnya ternyata sampai, hanya jawabannya yang hilang
    if (res.duplicate && !retried && !resend) {
      notify(`⚠️ ${box}: SN sudah pernah di-scan picking pada tanggal ini (tidak dihitung dobel).`, 'warning');
      return 'already';
    }

    if (keyRef.current !== `${w}|${d}`) { // operator sudah pindah tanggal: angka di layar bukan milik box ini
      notify(`✅ [${lot}] OK (tgl ${fmtDate(d)})`, 'success');
      return 'saved';
    }
    recentPicks.current.set(parsed.serialNumber, { lot, net: parsed.netWeight, ok: fum?.status === 'OK', at: ++clockRef.current });
    showPicks();
    const target = targetsRef.current.get(lot);
    const picked = (pickedRef.current.get(lot) || 0) / (skuRef.current.get(lot) || 200) + (manualRef.current.get(lot) || 0);

    if (res.sqlMissing) notify(`⚠️ [${lot}] tersimpan, tapi kolom fumigasi belum ada di database (jalankan SQL inventory).`, 'warning');
    else if (fum?.status === 'EXPIRED') notify(`⚠️ [${lot}] tersimpan: fumigasi > ${fumLimitRef.current} hari (${fum.ageDays} hr)`, 'warning');
    else if (fum?.status === 'UNKNOWN' || fum?.status === 'NOT_IN_IB') notify(`⚠️ [${lot}] tersimpan, ${fum.message}`, 'warning');
    else if (loadedKeyRef.current !== keyRef.current) notify(`✅ [${lot}] OK`, 'success');
    else if (target === undefined) notify(`⚠️ LOT [${lot}] DI LUAR ORDER tanggal ini (tersimpan).`, 'warning');
    else if (picked > target + 0.05) notify(`⚠️ OVER! LOT [${lot}] melebihi target (tersimpan).`, 'warning');
    else notify(`✅ [${lot}] OK`, 'success');
    return 'saved';
  }, [ask, notify, showPicks, skuRef]);
  useEffect(() => { sendRef.current = sendPicking; }, [sendRef, sendPicking]);

  // --- picking MANUAL (tanpa scan): isi qty CT per LOT ---
  const commitManual = async (lot: string, qtyRaw: number) => {
    if (!wh || !date) return;
    const q = Math.max(0, +qtyRaw.toFixed(2));
    if (isNaN(q)) return;
    const prevQ = manualRef.current.get(lot) || 0;
    if (Math.abs(q - prevQ) < 0.001) { setDrafts(p => { const n = { ...p }; delete n[lot]; return n; }); return; }

    // Umur fumigasi tidak bisa dicek per box tanpa scan; bandingkan dengan stok IB yang masih valid
    const hasIb = !!ibRef.current.meta;
    const st = hasIb ? ibRef.current.stock(lot, date, fumLimitRef.current) : null;
    const scanOkCt = (okKgRef.current.get(lot) || 0) / stdOf(lot);
    let flag: 'OK' | 'EXCEEDS_ELIGIBLE' | 'NO_IB' = st && st.total > 0 ? 'OK' : 'NO_IB';
    if (st && st.total > 0 && q > 0 && q + scanOkCt > st.eligible + 0.05) flag = 'EXCEEDS_ELIGIBLE';

    const key = `${wh}|${date}`;
    const doSave = async () => {
      try {
        await api('/api/scanner/picking/manual', {
          method: 'PUT', timeoutMs: LOAD_TIMEOUT_MS, json: { wh, date, lot, qty_ct: q, eligible_ct: st ? st.eligible : null, fum_flag: flag },
        });
      } catch (err: any) {
        return notify(`❌ Gagal simpan manual (SQL sudah dijalankan?): ${err.message}`, 'error');
      }
      if (keyRef.current !== key) return notify(`✅ [${lot}] manual ${q} CT tersimpan (tgl ${fmtDate(date)})`, 'success');
      const m = new Map(manualRef.current); if (q > 0) m.set(lot, q); else m.delete(lot);
      applyManual(m);
      setDrafts(p => { const n = { ...p }; delete n[lot]; return n; });
      if (flag === 'EXCEEDS_ELIGIBLE') notify(`⚠️ [${lot}] manual ${q} CT tersimpan, melebihi stok valid IB`, 'warning');
      else if (flag === 'NO_IB') notify(`⚠️ [${lot}] manual ${q} CT tersimpan (LOT tidak ada di IB / IB belum di-upload)`, 'warning');
      else notify(`✅ [${lot}] manual ${q} CT tersimpan`, 'success');
    };

    if (flag === 'EXCEEDS_ELIGIBLE' && st) {
      const ok = await ask({
        title: '⚠️ STOK VALID IB KURANG',
        message: `LOT ${lot}: manual ${q} CT + scan valid ${+scanOkCt.toFixed(2)} CT = ${+(q + scanOkCt).toFixed(2)} CT, tetapi stok IB yang valid (fumigasi ≤ ${fumLimitRef.current} hari s/d ${fmtDate(date)}) hanya ${st.eligible} CT.\n\nSebagian material kemungkinan berumur > ${fumLimitRef.current} hari atau tanpa tanggal fumigasi.\n\nTetap simpan?`,
        confirmLabel: 'TETAP SIMPAN',
      });
      if (!ok) return notify(`[${lot}] manual ${q} CT TIDAK disimpan.`, 'warning');
    }
    await doSave();
  };

  const onScan = (raw: string) => {
    if (!raw) return;
    if (dialogOpen) return notify('❌ Scan TIDAK diproses. Selesaikan konfirmasi dulu, lalu scan ulang box ini.', 'error');
    if (!wh || !date) return notify('⚠️ Pilih WHID dan Tanggal Order dulu!', 'warning');
    if (loadedKeyRef.current !== `${wh}|${date}`) {
      return notify('❌ Scan TIDAK diproses: data tanggal ini belum selesai dimuat. Tunggu LOT tampil, lalu scan ulang box ini.', 'error');
    }
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) return notify(`❌ ${parsed.message}`, 'error');
    const ctx: PickingCtx = { tab: 'picking', wh, date };
    submit(raw, parsed.serialNumber, ctx, () => sendPicking(raw, ctx, false));
  };

  const handleScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = e.currentTarget.value.trim();
    e.currentTarget.value = '';
    onScan(raw);
  };

  // Scan saat fokus tertinggal di tombol (Refresh, urut, dropdown) tetap diproses
  useStrayScan(active && !dialogOpen, raw => {
    if (showLogs) return notify('❌ Scan TIDAK diproses. Tutup jendela ini dulu, lalu scan ulang box ini.', 'error');
    if (mode !== 'scan') return notify('❌ Scan TIDAK diproses. Pindah ke mode Scan dulu, lalu scan ulang box ini.', 'error');
    onScan(raw);
  });

  const canFocusRef = useRef(false);
  useEffect(() => { canFocusRef.current = active && !showLogs && !dialogOpen && mode === 'scan'; });
  const handleRootClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('select,input,textarea,a,label')) return;
    setTimeout(() => { if (canFocusRef.current && !isTextField(document.activeElement)) inputRef.current?.focus({ preventScroll: true }); }, 0);
  };

  const toggleKeyboard = () => {
    setKeyboardOn(v => !v);
    setTimeout(() => { inputRef.current?.blur(); inputRef.current?.focus(); }, 0);
  };

  const selCls = 'w-full border border-gray-300 rounded-md p-2 bg-gray-50 font-semibold disabled:opacity-50';
  const lblCls = 'block text-xs font-bold mb-1 text-gray-500';
  const badge = (s: RowStatus) =>
    s === 'DONE' ? 'bg-green-100 text-green-900' :
    s === 'PARTIAL' ? 'bg-orange-100 text-orange-900' :
    s === 'OPEN' ? 'bg-gray-200 text-gray-600' : 'bg-red-100 text-red-800';

  return (
    <div onClick={handleRootClick}>
      <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-200 mb-3">
        <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
          <span className="font-bold text-base text-gray-900">Picking Summary</span>
          {loaded && (
            <div className="flex gap-2">
              <div className="flex rounded-md overflow-hidden border border-gray-300">
                <button onClick={() => { setMode('scan'); focusScan(); }} className={`px-3 min-h-10 text-xs font-bold ${mode === 'scan' ? 'bg-gray-900 text-white' : 'bg-white'}`}>📷 Scan</button>
                <button onClick={() => setMode('manual')} className={`px-3 min-h-10 text-xs font-bold ${mode === 'manual' ? 'bg-gray-900 text-white' : 'bg-white'}`}>✍️ Manual</button>
              </div>
              <button onClick={() => loadData(wh, date)} className="px-3 min-h-10 rounded-md bg-white border border-gray-300 text-xs font-bold">🔄 Refresh</button>
              <button onClick={() => setShowLogs(true)} className="px-3 min-h-10 rounded-md bg-amber-600 text-white text-xs font-bold">📋 Log</button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className={lblCls}>1. WAREHOUSE (WHID):</label>
            <select value={wh} onChange={e => onWh(e.target.value)} className={selCls}>
              <option value="">-- Pilih WHID --</option>
              {whList.map(w => <option key={w} value={w}>{w}</option>)}
            </select>
          </div>
          <div>
            <label className={lblCls}>2. WEEK:</label>
            <select value={week} onChange={e => onWeek(e.target.value)} disabled={!wh} className={selCls}>
              <option value="">- Pilih Week -</option>
              {weeks.map(w => <option key={w} value={w}>{w}</option>)}
            </select>
          </div>
          <div>
            <label className={lblCls}>3. TANGGAL ORDER:</label>
            <select value={date} onChange={e => onDate(e.target.value)} disabled={!week} className={selCls}>
              <option value="">- Pilih Tanggal -</option>
              {dates.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        </div>

        {loaded && (
          <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span><strong>Target:</strong> {totalTarget.toFixed(1)} CT</span>
              <span><strong>Terpenuhi:</strong> {fulfilled.toFixed(1)} CT ({pct}%)</span>
              <span><strong>Total scan:</strong> {totalBoxes} box</span>
              {totalManual > 0 && <span><strong>Manual:</strong> {+totalManual.toFixed(2)} CT</span>}
            </div>
            <div className="mt-1 text-[11px]" data-tick={ibTick}>
              {ibMeta
                ? <span className={ibStaleness(ibMeta.as_of_date).stale ? 'text-red-700 font-bold' : 'text-gray-500'}>📦 IB per {fmtDate(ibMeta.as_of_date)} · batas fumigasi {fumLimit} hari s/d {fmtDate(date)}{ibStaleness(ibMeta.as_of_date).stale ? ' · ⚠️ IB basi, update di Admin' : ''}</span>
                : <span className="text-gray-500">IB belum di-upload: pengecekan fumigasi nonaktif.</span>}
            </div>
            {extraCT > 0.05 && (
              <div className="mt-1 text-red-700 font-semibold">⚠️ Kelebihan / di luar order: {extraCT.toFixed(2)} CT</div>
            )}
            <div className="bg-gray-200 rounded-md h-3.5 overflow-hidden mt-2">
              <div className={`h-full transition-all ${pct >= 100 ? 'bg-green-700' : 'bg-gray-900'}`} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* INPUT SCAN */}
      <div className={`sticky top-0 z-50 bg-neutral-900 border-2 border-neutral-700 focus-within:border-amber-500 rounded-lg p-3 mb-3 shadow-lg ${mode === 'scan' || backlog ? '' : 'hidden'}`}>
        <div className={mode === 'scan' ? 'flex justify-between items-center mb-1.5' : 'hidden'}>
          <label className="text-xs font-bold text-amber-200">Scan picking (31 karakter)</label>
          <button type="button" onClick={toggleKeyboard}
            className={`min-h-8 px-2.5 text-xs font-semibold rounded-md border ${keyboardOn ? 'bg-amber-500 border-amber-500 text-gray-900' : 'border-neutral-500 text-neutral-200'}`}>
            ⌨ Keyboard
          </button>
        </div>
        <input
          ref={inputRef}
          type="text"
          onKeyDown={handleScan}
          inputMode={keyboardOn ? 'text' : 'none'}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Siap scan..."
          className={`w-full min-h-14 bg-white border-2 border-amber-500 rounded-lg text-center font-mono font-bold text-xl tracking-wider text-gray-900 focus:outline-none focus:ring-4 focus:ring-amber-300 ${mode === 'scan' ? '' : 'hidden'}`}
        />
        {backlog}
      </div>

      {/* TABEL PER LOT */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        <div className="bg-gray-100 p-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-xs text-gray-700">Progress Picking per LOT (target = total order tanggal ini)</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-600">Urut:
            <span className="inline-flex rounded-md overflow-hidden border border-gray-300">
              <button type="button" onClick={() => setSortBy('lot')} className={`px-2 min-h-8 font-bold ${sortBy === 'lot' ? 'bg-gray-900 text-white' : 'bg-white'}`}>LOT</button>
              <button type="button" onClick={() => setSortBy('type')} className={`px-2 min-h-8 font-bold ${sortBy === 'type' ? 'bg-gray-900 text-white' : 'bg-white'}`}>Type</button>
            </span>
          </span>
        </div>
        <div className="max-h-[50vh] overflow-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-gray-900 text-white sticky top-0">
              <tr><th className="p-2">LOT</th><th className="p-2">TARGET</th><th className="p-2">PICKED</th><th className="p-2">SISA</th><th className="p-2">IB VALID</th><th className="p-2">STATUS</th>{mode === 'manual' && <th className="p-2">MANUAL (CT)</th>}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={7} className="p-3 text-center text-gray-400">
                  {loaded ? 'Tidak ada order / scan pada tanggal ini' : load === 'loading' ? '⏳ Memuat data picking...' : load === 'error' ? (
                    <button type="button" onClick={() => { setLoad('loading'); loadData(wh, date); }} className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-bold text-white">
                      Gagal memuat data. Muat ulang
                    </button>
                  ) : 'Pilih WHID dan Tanggal Order'}
                </td></tr>
              )}
              {rows.map(r => {
                const sisa = +(r.target - r.picked).toFixed(2);
                const { st } = ibByLot.get(r.lot) ?? { st: null };
                const need = r.inOrder ? Math.max(0, r.target - r.scanCt) : 0;
                const draft = drafts[r.lot];
                const commit = () => { if (draft !== undefined) { const n = parseFloat(draft); if (!isNaN(n)) commitManual(r.lot, n); else setDrafts(p => { const x = { ...p }; delete x[r.lot]; return x; }); } };
                return (
                  <tr key={r.lot} className="border-b align-top">
                    <td className="p-2"><div className="font-bold">{r.lot}</div>{r.type && <div className="text-[10px] font-semibold text-gray-500 uppercase">{r.type}</div>}</td>
                    <td className="p-2">{r.inOrder ? `${r.target} CT` : '-'}</td>
                    <td className="p-2 text-blue-600 font-bold">{r.picked} CT <span className="text-gray-400 font-normal">({r.boxes} bx{r.manualCt > 0 ? ` + ${r.manualCt} man` : ''})</span></td>
                    <td className={`p-2 font-semibold ${r.inOrder && sisa < -0.05 ? 'text-red-600' : ''}`}>{r.inOrder ? `${sisa} CT` : '-'}</td>
                    <td className={`p-2 font-semibold ${st && r.inOrder && st.eligible + 0.05 < need ? 'text-red-600' : 'text-green-700'}`} title={st ? `Total ${st.total} · >${fumLimit}hr ${st.expired} · tanpa tgl ${st.noDate}` : ''}>
                      {st ? st.eligible : '-'}{st && st.total > st.eligible && <span className="block text-[10px] text-gray-400 font-normal">dari {st.total}</span>}
                    </td>
                    <td className="p-2"><span className={`inline-block px-2 py-1 rounded-md text-[11px] font-extrabold ${badge(r.status)}`}>{r.status}</span></td>
                    {mode === 'manual' && (
                      <td className="p-2 whitespace-nowrap">
                        <input type="number" inputMode="decimal" step="0.25" min="0" value={draft ?? String(r.manualCt)}
                          onChange={e => setDrafts(p => ({ ...p, [r.lot]: e.target.value }))} onBlur={commit}
                          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                          className="w-20 min-h-10 border-2 border-gray-300 rounded-md px-2 font-bold text-sm" />
                        {r.inOrder && <button onClick={() => commitManual(r.lot, need)} disabled={need <= 0.05 && r.manualCt === need} title="Isi sisa target dengan manual" className="ml-1 px-2 min-h-10 rounded-md bg-green-700 text-white text-xs font-bold disabled:opacity-40">✓ Penuh</button>}
                        {r.manualCt > 0 && <button onClick={() => commitManual(r.lot, 0)} className="ml-1 px-2 min-h-10 rounded-md border border-gray-300 bg-white text-xs font-bold">↺</button>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showLogs && (
        <PickingLogsModal
          whId={wh}
          orderDate={date}
          lots={rows.map(r => r.lot)}
          notify={notify}
          onClose={() => { setShowLogs(false); inputRef.current?.focus(); }}
          onChanged={() => loadData(wh, date)}
        />
      )}
    </div>
  );
}

// memo: tab ini tetap ter-mount (tersembunyi) saat scan di tab Monitoring; props-nya stabil, jadi tidak ikut render ulang
export default memo(PickingTab);
