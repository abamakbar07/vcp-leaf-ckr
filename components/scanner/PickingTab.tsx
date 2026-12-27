/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { Fragment, MutableRefObject, ReactNode, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, apiScan } from '@/lib/apiClient';
import { isTextField, useStrayScan } from '@/components/scan/scanKeys';
import { parseHMSBarcode, getISOWeek } from '@/lib/utils';
import PickingLogsModal from './PickingLogsModal';
import { ensureIb, unsentReason, type ScanCtx, type ScanOutcome, type SettledOutcome } from './useScanQueue';
import { DEFAULT_FUM_LIMIT, IbCache, checkFumigation, fmtDate, ibStaleness, loadFumigationLimit, type FumCheck, type SnapshotMeta } from '@/lib/inventory';
import { BTN_SECONDARY } from '@/components/ui/styles';
import ScanStage, { LotStatus, PickField, PickSummary, ProgressBar, type ScanIdle } from './ScanStage';
import { mark, shortDate } from './scanMark';
import { AskOperator, LoadState, Notify, Order, ScanResult } from './types';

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
  result: ScanResult | null;
  onClearResult: () => void;
}

interface SavedPick { lot: string; net: number; ok: boolean }

const whOf = (o: Order) => o.wh_id || 'WH01';
type RowStatus = 'OPEN' | 'PARTIAL' | 'DONE' | 'OVER' | 'DI LUAR ORDER';

function PickingTab({ active, allOrders, whList, skuRef, typeMap, notify, ask, dialogOpen, submit, sendRef, backlog, result, onClearResult }: Props) {
  const [wh, setWh] = useState('');
  const [week, setWeek] = useState('');
  const [date, setDate] = useState('');
  const [targets, setTargets] = useState<Map<string, number>>(new Map());   // lot -> target CT
  const [pickedKg, setPickedKg] = useState<Map<string, number>>(new Map()); // lot -> total kg
  const [boxes, setBoxes] = useState<Map<string, number>>(new Map());       // lot -> jumlah box
  const [load, setLoad] = useState<LoadState>('idle');
  const loaded = load === 'ready';
  const [editPick, setEditPick] = useState(false); // kolom pilihan dibuka lagi setelah tanggal terpilih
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
    onClearResult();
    keyRef.current = w && d ? `${w}|${d}` : ''; loadedKeyRef.current = '';
    serverPicks.current = new Map(); recentPicks.current = new Map();
    applyTargets(new Map()); showPicks(); applyManual(new Map()); setDrafts({}); setLoad(keyRef.current ? 'loading' : 'idle');
  };
  const onWh = (v: string) => { setWh(v); setWeek(''); setDate(''); resetData(); };
  const onWeek = (v: string) => { setWeek(v); setDate(''); resetData(); };
  const onDate = (v: string) => { setDate(v); setEditPick(false); resetData(wh, v); if (v) loadData(wh, v); focusScan(); };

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
    if (!parsed.isValid) { notify(`❌ ${parsed.message}`, 'error', false, mark('DITOLAK', raw)); return 'rejected'; }
    const saved = mark('TERSIMPAN', raw);
    const lot = parsed.lotCode, box = `Box ${parsed.caseNo}`;
    if (resend && !ibRef.current.metaLoaded) throw new Error('Data fumigasi masih dimuat. Tekan Kirim ulang sebentar lagi.');

    // Umur fumigasi sampai tanggal order/pengiriman (d)
    let fum: FumCheck | null = null;
    if (ibRef.current.meta) {
      await ensureIb(ibRef.current, [lot]);
      fum = checkFumigation(ibRef.current.lookup(parsed.serialNumber), d, fumLimitRef.current);
    }
    if (fum?.status === 'EXPIRED') {
      notify('⚠️ Fumigasi melebihi batas!', 'warning', false, mark('PERLU PERSETUJUAN', raw));
      const ok = await ask({
        title: `⚠️ FUMIGASI > ${fumLimitRef.current} HARI`,
        message: `${box} · tgl ${fmtDate(d)}\nSN [${parsed.serialNumber}]\n${fum.message}\n\nTetap catat sebagai picked?`,
        confirmLabel: 'TETAP SIMPAN',
      });
      if (!ok) { notify(`${box} dibatalkan, TIDAK disimpan.`, 'warning', false, mark('TIDAK DISIMPAN', raw)); return 'rejected'; }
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
      notify(`❌ ${box}: ${(e as ApiError).message}`, 'error', false, mark('DITOLAK', raw));
      return 'rejected';
    }
    // Duplikat setelah kirim ulang = kiriman sebelumnya ternyata sampai, hanya jawabannya yang hilang
    if (res.duplicate && !retried && !resend) {
      notify(`⚠️ ${box}: SN sudah pernah di-scan picking pada tanggal ini (tidak dihitung dobel).`, 'warning', false, mark('SUDAH ADA', raw));
      return 'already';
    }

    if (keyRef.current !== `${w}|${d}`) { // operator sudah pindah tanggal: angka di layar bukan milik box ini
      notify(`✅ [${lot}] OK (tgl ${fmtDate(d)})`, 'success', false, saved);
      return 'saved';
    }
    recentPicks.current.set(parsed.serialNumber, { lot, net: parsed.netWeight, ok: fum?.status === 'OK', at: ++clockRef.current });
    showPicks();
    const target = targetsRef.current.get(lot);
    const picked = (pickedRef.current.get(lot) || 0) / (skuRef.current.get(lot) || 200) + (manualRef.current.get(lot) || 0);

    if (res.sqlMissing) notify(`⚠️ [${lot}] tersimpan, tapi kolom fumigasi belum ada di database (jalankan SQL inventory).`, 'warning', false, saved);
    else if (fum?.status === 'EXPIRED') notify(`⚠️ [${lot}] tersimpan: fumigasi > ${fumLimitRef.current} hari (${fum.ageDays} hr)`, 'warning', false, saved);
    else if (fum?.status === 'UNKNOWN' || fum?.status === 'NOT_IN_IB') notify(`⚠️ [${lot}] tersimpan, ${fum.message}`, 'warning', false, saved);
    else if (loadedKeyRef.current !== keyRef.current) notify(`✅ [${lot}] OK`, 'success', false, saved);
    else if (target === undefined) notify(`⚠️ LOT [${lot}] DI LUAR ORDER tanggal ini (tersimpan).`, 'warning', false, saved);
    else if (picked > target + 0.05) notify(`⚠️ OVER! LOT [${lot}] melebihi target (tersimpan).`, 'warning', false, saved);
    else notify(`✅ [${lot}] OK`, 'success', false, saved);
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
    if (!parsed.isValid) return notify(`❌ ${parsed.message}`, 'error', false, mark('DITOLAK', raw));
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

  // --- TAMPILAN ---
  const pickOpen = !date || editPick;
  const stale = !!ibMeta && ibStaleness(ibMeta.as_of_date).stale;
  const idle: ScanIdle = loaded && totalTarget > 0
    ? { left: +Math.max(0, totalTarget - fulfilled).toFixed(1), unit: 'CT lagi', note: `${+fulfilled.toFixed(1)} dari ${+totalTarget.toFixed(1)} CT · ${totalBoxes} box`, pct }
    : { note: load === 'loading' ? 'Memuat data picking...' : load === 'error' ? 'Data gagal dimuat. Tekan Muat ulang di bawah.' : 'Tidak ada order pada tanggal ini' };
  const STATUS: Record<RowStatus, { tone: 'done' | 'part' | 'open' | 'bad'; text: string }> = {
    DONE: { tone: 'done', text: 'Selesai' }, PARTIAL: { tone: 'part', text: 'Sebagian' }, OPEN: { tone: 'open', text: 'Belum' },
    OVER: { tone: 'bad', text: 'Lebih' }, 'DI LUAR ORDER': { tone: 'bad', text: 'Di luar order' },
  };
  const seg = (on: boolean) => `min-h-tap px-3 text-note font-bold -outline-offset-4 ${on ? 'bg-ink text-page' : 'text-ink hover:bg-soft'}`;

  return (
    <div onClick={handleRootClick}>
      {date && <PickSummary main={shortDate(date)} rest={`${wh} · semua PO tanggal ini`} open={editPick} onToggle={() => setEditPick(v => !v)} />}
      {pickOpen && (
        <div className="grid grid-cols-2 gap-3 border-b border-line p-3">
          <PickField label="Gudang" value={wh} onChange={onWh} empty="Pilih gudang" options={whList.map(w => ({ value: w, label: w }))} />
          <PickField label="Minggu" value={week} onChange={onWeek} disabled={!wh} empty="Pilih minggu" options={weeks.map(w => ({ value: w, label: w }))} />
          <PickField className="col-span-2" label="Tanggal order" value={date} onChange={onDate} disabled={!week} empty="Pilih tanggal" options={dates.map(d => ({ value: d, label: d }))} />
        </div>
      )}

      <ScanStage result={result} onClear={onClearResult} idle={idle} showPanel={!pickOpen} showField={mode === 'scan'}
        inputRef={inputRef} onKeyDown={handleScan} placeholder="Siap scan..." label="Scan barcode box picking (31 karakter)" backlog={backlog} />

      {loaded && (
        <div className="px-3 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex border border-mute" role="group" aria-label="Cara isi">
              <button type="button" aria-pressed={mode === 'scan'} onClick={() => { setMode('scan'); focusScan(); }} className={seg(mode === 'scan')}>Scan</button>
              <button type="button" aria-pressed={mode === 'manual'} onClick={() => setMode('manual')} className={seg(mode === 'manual')}>Manual</button>
            </div>
            <button type="button" onClick={() => loadData(wh, date)} className={`${BTN_SECONDARY} ml-auto`}>Refresh</button>
            <button type="button" onClick={() => setShowLogs(true)} className={BTN_SECONDARY}>Log</button>
          </div>
          <p className="mt-3 tabular-nums"><strong className="text-title font-extrabold">{+fulfilled.toFixed(1)}</strong> / {+totalTarget.toFixed(1)} CT <span className="text-mute">({pct}%) · {totalBoxes} box{totalManual > 0 ? ` · manual ${+totalManual.toFixed(2)} CT` : ''}</span></p>
          {extraCT > 0.05 && <p className="mt-1 font-bold text-bad-ink">Lebih / di luar order: {extraCT.toFixed(2)} CT</p>}
          <p className={`mt-1 text-note ${stale ? 'font-bold text-bad-ink' : 'text-mute'}`} data-tick={ibTick}>
            {ibMeta ? `Stok IB per ${fmtDate(ibMeta.as_of_date)}, fumigasi ≤ ${fumLimit} hari${stale ? '. IB basi, update di Admin' : ''}` : 'IB belum di-upload: fumigasi tidak dicek.'}
          </p>
        </div>
      )}

      {/* TABEL PER LOT */}
      <div className="mt-3 flex items-center justify-between gap-2 px-3 pb-1.5">
        <h2 className="text-lead font-extrabold">Per LOT</h2>
        <div className="flex items-center gap-2 text-note text-mute">Urut
          <span className="flex border border-mute">
            <button type="button" aria-pressed={sortBy === 'lot'} onClick={() => setSortBy('lot')} className={seg(sortBy === 'lot')}>LOT</button>
            <button type="button" aria-pressed={sortBy === 'type'} onClick={() => setSortBy('type')} className={seg(sortBy === 'type')}>Type</button>
          </span>
        </div>
      </div>
      <table className="w-full text-left tabular-nums">
        <thead className="border-b-[3px] border-ink text-note text-mute">
          <tr><th className="py-1.5 pl-3 pr-2 font-semibold">LOT</th><th className="px-2 font-semibold">Picked</th><th className="px-2 font-semibold">Sisa</th><th className="pl-2 pr-3 font-semibold">IB valid</th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={4} className="p-4 text-center text-mute">
              {loaded ? 'Tidak ada order / scan pada tanggal ini' : load === 'loading' ? 'Memuat data picking...' : load === 'error' ? (
                <button type="button" onClick={() => { setLoad('loading'); loadData(wh, date); }} className="min-h-act bg-ink px-5 text-body font-bold text-page">
                  Muat ulang data ini
                </button>
              ) : 'Pilih gudang dan tanggal order'}
            </td></tr>
          )}
          {rows.map(r => {
            const sisa = +(r.target - r.picked).toFixed(2);
            const { st } = ibByLot.get(r.lot) ?? { st: null };
            const need = r.inOrder ? Math.max(0, r.target - r.scanCt) : 0;
            const short = !!st && r.inOrder && st.eligible + 0.05 < need;
            const draft = drafts[r.lot];
            const commit = () => { if (draft !== undefined) { const n = parseFloat(draft); if (!isNaN(n)) commitManual(r.lot, n); else setDrafts(p => { const x = { ...p }; delete x[r.lot]; return x; }); } };
            return (
              <Fragment key={r.lot}>
                <tr className={`align-top ${mode === 'manual' ? '' : 'border-b border-line'}`}>
                  <td className="w-[31%] py-2 pl-3 pr-1">
                    <span className="block text-body font-bold">{r.lot}</span>
                    {r.type && <span className="block text-note text-mute">{r.type}</span>}
                    <LotStatus tone={STATUS[r.status].tone}>{STATUS[r.status].text}</LotStatus>
                  </td>
                  <td className="px-2 py-2">
                    <span className="whitespace-nowrap"><strong>{r.picked} CT</strong> <span className="text-note text-mute">({r.boxes} bx)</span></span>
                    {r.manualCt > 0 && <span className="block text-note text-mute">+ {r.manualCt} CT manual</span>}
                    {r.inOrder && <span className="block text-note text-mute">dari {r.target} CT</span>}
                    {r.inOrder && <ProgressBar pct={r.target > 0 ? (r.picked / r.target) * 100 : 100} className="mt-1 !h-1.5" />}
                  </td>
                  <td className={`whitespace-nowrap px-2 py-2 font-bold ${r.inOrder && sisa < -0.05 ? 'text-bad-ink' : ''}`}>{r.inOrder ? `${sisa} CT` : '-'}</td>
                  <td className={`py-2 pl-2 pr-3 font-bold ${short ? 'text-bad-ink' : ''}`} title={st ? `Total ${st.total} · >${fumLimit}hr ${st.expired} · tanpa tgl ${st.noDate}` : ''}>
                    {st ? st.eligible : '-'}{short && <span className="block text-note">kurang</span>}{st && st.total > st.eligible && <span className="block text-note font-normal text-mute">dari {st.total}</span>}
                  </td>
                </tr>
                {mode === 'manual' && (
                  <tr className="border-b border-line">
                    <td colSpan={4} className="px-3 pb-3">
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-2 text-note font-semibold">Manual
                          <input type="number" inputMode="decimal" step="0.25" min="0" value={draft ?? String(r.manualCt)}
                            onChange={e => setDrafts(p => ({ ...p, [r.lot]: e.target.value }))} onBlur={commit}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                            className="min-h-tap w-24 border-2 border-ink bg-page px-2 text-body font-bold text-ink" /> CT
                        </label>
                        {r.inOrder && <button type="button" onClick={() => commitManual(r.lot, need)} disabled={need <= 0.05 && r.manualCt === need} title="Isi sisa target dengan manual" className={BTN_SECONDARY}>Penuh</button>}
                        {r.manualCt > 0 && <button type="button" onClick={() => commitManual(r.lot, 0)} className={BTN_SECONDARY}>Nol</button>}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>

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
