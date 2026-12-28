/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client'; // Wajib untuk interaksi klien dan hooks di App Router

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ApiError, api, apiScan } from '@/lib/apiClient';
import { loadSkuMaps } from '@/lib/sku';
import { fetchOrders, findOrdersByPo } from '@/lib/orders';
import { parseHMSBarcode, playAudio, triggerHaptic, getISOWeek } from '@/lib/utils';
import BypassModal from '@/components/scanner/BypassModal';
import ScanBacklog, { type FailedScan } from '@/components/scan/ScanBacklog';
import { isTextField, useStrayScan } from '@/components/scan/scanKeys';
import { describeScan, ensureIb, unsentReason, useScanQueue, type ScanCtx, type ScanOutcome, type SettledOutcome } from '@/components/scanner/useScanQueue';
import LogsModal from '@/components/scanner/LogsModal';
import MonitoringModal from '@/components/scanner/MonitoringModal';
import SfpWeighingModal from '@/components/scanner/SfpWeighingModal';
import { isSfpWh } from '@/config/sfpWeighing';
import LoadingTab from '@/components/scanner/LoadingTab';
import { canAccessModule } from '@/lib/auth/rbac';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { BTN_SECONDARY, FIELD_LG } from '@/components/ui/styles';
import { STATUS_BLOCK, StatusIcon, plainText } from '@/components/ui/status';
import ScanStage, { LotStatus, PickField, PickSummary, ProgressBar, type ScanIdle } from '@/components/scanner/ScanStage';
import { mark, shortDate, shortTime } from '@/components/scanner/scanMark';
import PickingTab from '@/components/scanner/PickingTab';
import StatusConfirmModal from '@/components/scanner/StatusConfirmModal';
import { DEFAULT_FUM_LIMIT, IbCache, checkFumigation, fmtDate, ibStaleness, loadFumigationLimit, type FumCheck, type LotStock, type SnapshotMeta } from '@/lib/inventory';
import type { AskOperator, FeedbackType, LoadState, Notify, Order, OrderItem, PoStatus, ScanNote, ScanResult } from '@/components/scanner/types';

type MonitoringCtx = Extract<ScanCtx, { tab: 'monitoring' }>;
type LoadingCtx = Extract<ScanCtx, { tab: 'loading' }>;
type SnUsage = { po_number: string; arrival_time: string };

const SCANNER_ORDER_WINDOW_DAYS = 45;
/** Batas waktu memuat detail PO: lewat dari ini operator diberi tombol muat ulang */
const LOAD_TIMEOUT_MS = 15000;
/** Alasan box ditolak tetap terlihat minimal selama ini, walau scan berikutnya sudah berhasil */
const ERROR_HOLD_MS = 2500;
/** Hasil lama disingkirkan kalau jawaban scan baru belum datang selama ini */
const STALE_RESULT_MS = 600;
/** Jeda antar popup konfirmasi, supaya ketukan ganda tidak ikut menyetujui popup berikutnya */
const ASK_GAP_MS = 300;
const whOf = (o: Order) => o.wh_id || 'WH01';
const ritOf = (o: Order) => o.arrival_time || '-';

export default function ScannerApp() {
  // --- STATES UTAMA ---
  type Tab = 'picking' | 'monitoring' | 'loading';
  const [activeTab, setActiveTab] = useState<Tab>('picking');
  const [checkerName, setCheckerName] = useState('');
  // Admin/Administrator boleh upload foto AFTER dispatch walau scan loading belum 100% (bypass)
  const [isAdmin, setIsAdmin] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const [feedback, setFeedback] = useState<{ msg: string; type: FeedbackType; silent: boolean; seq: number } | null>(null); // toast
  const [result, setResult] = useState<ScanResult | null>(null); // panel hasil scan terakhir
  const [flash, setFlash] = useState<FeedbackType | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);
  const recentErrors = useRef<{ note: ScanNote; at: number }[]>([]);
  const staleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ackRef = useRef(0); // terakhir kali operator mengetuk layar / men-scan
  useEffect(() => {
    const ack = (e: Event) => {
      const tap = e.type === 'pointerdown';
      const enter = (e as KeyboardEvent).key === 'Enter';
      if (tap || enter) ackRef.current = Date.now();
      if (enter) {
        // Jawaban box baru belum datang: hasil box sebelumnya jangan sampai terbaca sebagai hasil box ini
        const seq = seqRef.current, held = recentErrors.current.reduce((ms, r) => Math.max(ms, r.at + ERROR_HOLD_MS - Date.now()), 0);
        clearTimeout(staleTimer.current);
        staleTimer.current = setTimeout(() => setResult(r => (seqRef.current === seq ? null : r)), Math.max(STALE_RESULT_MS, held));
      }
      if (tap) setFeedback(f => (f && !f.silent ? null : f)); // pesan lama tidak ikut menutupi dialog yang baru dibuka
    };
    window.addEventListener('pointerdown', ack, true);
    window.addEventListener('keydown', ack, true);
    return () => { clearTimeout(staleTimer.current); window.removeEventListener('pointerdown', ack, true); window.removeEventListener('keydown', ack, true); };
  }, []);
  const clearResult = useCallback(() => { recentErrors.current = []; setResult(null); }, []);

  // --- STATES DROPDOWN & DATA ---
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [whList, setWhList] = useState<string[]>([]);
  const [activeWH, setActiveWH] = useState('');
  const [activeWeek, setActiveWeek] = useState('');
  const [activeDate, setActiveDate] = useState('');
  const [activeRit, setActiveRit] = useState('');
  const [activePO, setActivePO] = useState('');

  const [poItems, setPoItems] = useState<OrderItem[]>([]);
  const poItemsRef = useRef<OrderItem[]>([]); // dibaca saat scan (hindari state basi)
  const skuRef = useRef<Map<string, number>>(new Map());
  const [typeMap, setTypeMap] = useState<Map<string, string>>(new Map()); // lot -> material type
  const ibRef = useRef(new IbCache()); // Inventory Balance per LOT (cek umur fumigasi dari memori, tanpa query per scan)
  const ibKeyRef = useRef('');
  const [ibMeta, setIbMeta] = useState<SnapshotMeta | null>(null);
  const [ibTick, setIbTick] = useState(0);
  const [ibStocks, setIbStocks] = useState<Record<string, LotStock>>({});
  const [fumLimit, setFumLimit] = useState(DEFAULT_FUM_LIMIT);
  const fumLimitRef = useRef(DEFAULT_FUM_LIMIT);

  // --- STATES UI ---
  const [isManual, setIsManual] = useState(false);
  const [manualPo, setManualPo] = useState('');
  const [editPick, setEditPick] = useState(false); // kolom pilihan dibuka lagi setelah PO terpilih
  const [showLogs, setShowLogs] = useState(false);
  const [showMon, setShowMon] = useState(false);
  const [showWeigh, setShowWeigh] = useState(false); // modal penimbangan box (opsional, order WH SFP)
  // Checklist "Perlu timbang" per PO + RIT: tercentang otomatis kalau sudah ada box ditimbang; order SFP non-produksi
  // tidak dicentang (tanpa penimbangan). weighTick naik setelah modal ditutup -> jumlah box dihitung ulang.
  const [weigh, setWeigh] = useState<{ key: string; count: number; wanted: boolean } | null>(null);
  const [weighTick, setWeighTick] = useState(0);
  const [monTick, setMonTick] = useState(0); // naik setelah modal foto ditutup -> status Generate Report dicek ulang
  const [poStatus, setPoStatus] = useState<PoStatus | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<{ field: 'grouping' | 'qc'; next: boolean } | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  // Popup persetujuan (fumigasi, SN di PO lain, stok IB). Satu per satu: pertanyaan berikutnya menunggu yang ini dijawab,
  // dan antrean scan ikut berhenti selama menunggu jawaban.
  const [question, setQuestion] = useState<(Parameters<AskOperator>[0] & { answer: (ok: boolean) => void }) | null>(null);
  const askChain = useRef<Promise<void>>(Promise.resolve());
  const ask: AskOperator = useCallback(q => {
    const answered = askChain.current.then(() => new Promise<boolean>(answer => setQuestion({ ...q, answer })));
    askChain.current = answered.then(() => new Promise<void>(done => setTimeout(done, ASK_GAP_MS)));
    return answered;
  }, []);

  // --- FEEDBACK: suara + getar + kilat bingkai + panel hasil (tetap tampil) + toast (saat dialog terbuka) ---
  const notify: Notify = useCallback((msg, type, silent = false, scanMark) => {
    if (!silent) {
      playAudio(type);
      triggerHaptic(type);
      setFlash(cur => (cur === 'error' ? cur : type)); // kilat merah tidak ditimpa scan berikutnya yang berhasil
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(null), type === 'error' ? 800 : 400);
    }
    const now = Date.now(), seq = ++seqRef.current, note: ScanNote = { msg, type, mark: scanMark };
    // Box ditolak tetap di panel sampai operator men-scan lagi / mengetuk, juga kalau jawaban box yang sudah antre datang duluan
    recentErrors.current = recentErrors.current.filter(e => (now - e.at < ERROR_HOLD_MS || ackRef.current <= e.at) && e.note.msg !== msg).slice(-4);
    const errors = silent ? [] : recentErrors.current.map(e => e.note);
    if (!silent) {
      const held = [...errors].reverse();
      setResult({ seq, items: type === 'error' ? [note, ...held] : [...held, note] });
    }
    setFeedback({ msg: [...errors.map(e => e.msg), msg].join('\n'), type: errors.length ? 'error' : type, silent, seq });
    if (type === 'error' && !silent) recentErrors.current.push({ note, at: now });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setFeedback(null), 4500);
  }, []);

  const applyItems = useCallback((items: OrderItem[]) => {
    poItemsRef.current = items;
    setPoItems(items);
  }, []);

  // --- EFFECT AWAL: nama checker, SKU master, orders ---
  useEffect(() => {
    // Nama PIC/checker otomatis dari user yang login (tidak diketik manual lagi)
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(r => r.json()).then(d => {
        setCheckerName(d.user?.full_name || d.user?.user_id || '');
        setIsAdmin(!!d.user?.role && canAccessModule(d.user.role, 'admin'));
      })
      .catch(() => setCheckerName(''));
    loadFumigationLimit().then(n => { fumLimitRef.current = n; setFumLimit(n); });
    ibRef.current.loadMeta().then(m => setIbMeta(m));
    const lastTab = localStorage.getItem('scanner_last_tab');
    if (lastTab === 'picking' || lastTab === 'monitoring' || lastTab === 'loading') setActiveTab(lastTab);

    async function initData() {
      try {
        const { weights, types } = await loadSkuMaps();
        skuRef.current = weights;
        setTypeMap(types);
      } catch (skuError) { console.error('Error loading SKU Master:', skuError); }
      try {
        // Hanya order dalam rentang kerja (45 hari terakhir + mendatang); PO lama dicari langsung saat input manual
        const orderData = await fetchOrders(SCANNER_ORDER_WINDOW_DAYS, true) as Order[];
        setAllOrders(orderData);
        setWhList(Array.from(new Set(orderData.map(d => d.wh_id || 'WH01'))));
      } catch (error) {
        console.error('Error loading Orders:', error);
        const message = error instanceof Error ? error.message : String(error);
        notify(`Gagal load PO: ${message}`, 'error');
      }
    }
    initData();
    inputRef.current?.focus();
  }, [notify]);

  const changeTab = (t: Tab) => {
    clearResult();
    setActiveTab(t);
    localStorage.setItem('scanner_last_tab', t);
    if (t === 'monitoring') setTimeout(() => inputRef.current?.focus(), 0);
  };

  const focusScan = useCallback(() => inputRef.current?.focus({ preventScroll: true }), []);

  // --- LOAD DETAIL PO (parameter eksplisit supaya tidak bergantung state yang belum ter-update) ---
  // poKeyRef = PO + RIT yang dipilih, loadedKeyRef = PO + RIT yang datanya sedang tampil. Scan hanya diterima kalau sama.
  const poKeyRef = useRef('');
  const loadedKeyRef = useRef('');
  const [poLoad, setPoLoad] = useState<LoadState>('idle');
  const loadSeqRef = useRef(0);
  const appliedSeqRef = useRef(0);
  const loadPODetails = useCallback(async (po: string, rit: string, whHint?: string, background = false) => {
    if (!po || !rit) return;
    const key = `${po}|${rit}`;
    const seq = ++loadSeqRef.current;
    // Jawaban yang terlambat dibuang: operator sudah pindah PO, atau data yang lebih baru sudah tampil
    const stale = () => poKeyRef.current !== key || seq < appliedSeqRef.current;
    try {
      // Item PO, hasil scan per LOT dan status Grouping/QC dalam 1 panggilan (status null kalau tabelnya belum ada)
      const hdr = allOrders.find(o => o.po_number === po && ritOf(o) === rit);
      const q = new URLSearchParams({ po, rit, wh: hdr ? whOf(hdr) : (whHint || 'WH01') });
      const { items, logs, status: st } = await api<{ items: any[]; logs: { lot_code: string; net_weight_kg: number }[]; status: PoStatus | null }>(
        `/api/scanner/po?${q}`, { timeoutMs: LOAD_TIMEOUT_MS });
      if (stale()) return;

      const processed = (items || []).map((item: any) => {
        const totalWeight = (logs || [])
          .filter(l => l.lot_code === item.lot_code)
          .reduce((sum, l) => sum + Number(l.net_weight_kg), 0);
        const std = skuRef.current.get(item.lot_code) || 200.0;
        return { ...item, scanned_ct: parseFloat((totalWeight / std).toFixed(2)) } as OrderItem;
      });

      // Inventory Balance untuk LOT di PO ini (sekali per PO + RIT; gagal = scan tetap jalan tanpa cek fumigasi)
      if (ibKeyRef.current !== key) {
        const ok = await ensureIb(ibRef.current, processed.map(i => i.lot_code));
        if (stale()) return;
        if (ok) { ibKeyRef.current = key; setIbTick(t => t + 1); }
      }

      appliedSeqRef.current = seq;
      applyItems(processed);
      setPoStatus(st || null);
      loadedKeyRef.current = key;
      setPoLoad('ready');
    } catch (err: any) {
      if (background) return console.error('Refresh PO:', err);
      if (poKeyRef.current !== key) return;
      notify(`❌ Gagal memuat PO ${po}: ${err.message}`, 'error');
      if (loadedKeyRef.current !== key) setPoLoad('error');
    }
  }, [allOrders, applyItems, notify]);

  // Antrean refresh PO latar belakang: maksimal 1 berjalan + 1 menunggu (selalu untuk PO terakhir yang diminta)
  const refreshRef = useRef<{ running: boolean; next: [string, string] | null }>({ running: false, next: null });
  const refreshPOInBackground = useCallback(async (po: string, rit: string) => {
    const r = refreshRef.current;
    r.next = [po, rit];
    if (r.running) return;
    r.running = true;
    try {
      while (r.next) {
        const [p, t]: [string, string] = r.next;
        r.next = null;
        if (poKeyRef.current === `${p}|${t}`) await loadPODetails(p, t, undefined, true);
      }
    } finally { r.running = false; }
  }, [loadPODetails]);

  // --- HANDLER DROPDOWN (reset berjenjang, tabel LOT ikut dikosongkan) ---
  const clearPO = (key: string, state: LoadState) => {
    poKeyRef.current = key; loadedKeyRef.current = ''; ibKeyRef.current = '';
    applyItems([]); setPoStatus(null); setPoLoad(state); clearResult();
  };
  const resetPO = () => { setActivePO(''); clearPO('', 'idle'); };
  // Data PO sebelumnya dikosongkan dulu: selama memuat (atau kalau gagal) tidak ada LOT PO lain di layar
  const openPO = async (po: string, rit: string, whHint?: string) => {
    if (!po || !rit) return resetPO();
    setActivePO(po);
    setEditPick(false);
    clearPO(`${po}|${rit}`, 'loading');
    await loadPODetails(po, rit, whHint);
    if (poKeyRef.current === `${po}|${rit}`) focusScan();
  };
  const onWH = (v: string) => { setActiveWH(v); setActiveWeek(''); setActiveDate(''); setActiveRit(''); resetPO(); };
  const onWeek = (v: string) => { setActiveWeek(v); setActiveDate(''); setActiveRit(''); resetPO(); };
  const onDate = (v: string) => { setActiveDate(v); setActiveRit(''); resetPO(); };
  const onRit = (v: string) => { setActiveRit(v); resetPO(); };
  const onPO = (v: string) => openPO(v, activeRit);

  // --- INPUT MANUAL PO: auto-detect WHID, tanggal, RIT dari master ---
  const onManualEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const val = manualPo.trim();
    if (!val) return;
    let matched = allOrders.find(o => o.po_number === val);
    if (!matched) {
      // Di luar rentang yang dimuat di awal: cari langsung ke database
      try {
        const found = (await findOrdersByPo(val)) as Order[];
        if (found.length > 0) {
          matched = found[0];
          setAllOrders(prev => {
            const seen = new Set(prev.map(o => `${o.po_number}|${o.arrival_time}`));
            return [...prev, ...found.filter(o => !seen.has(`${o.po_number}|${o.arrival_time}`))];
          });
          setWhList(prev => Array.from(new Set([...prev, ...found.map(o => o.wh_id || 'WH01')])));
        }
      } catch (err) { console.error('Cari PO:', err); }
    }
    if (!matched) {
      return notify(`❌ PO [${val}] tidak ditemukan di Master Data! Pastikan Admin sudah import Order.`, 'error');
    }
    setActiveWH(whOf(matched));
    setActiveWeek(getISOWeek(matched.arrival_date));
    setActiveDate(matched.arrival_date);
    setActiveRit(ritOf(matched));
    notify(`🔍 PO Ditemukan! (RIT: ${ritOf(matched)} | Tgl: ${matched.arrival_date})`, 'success');
    await openPO(matched.po_number, ritOf(matched), whOf(matched));
  };

  // --- SCAN MONITORING ---
  const { submit, failed, remove: removeFailed, waiting } = useScanQueue(notify);

  // Kirim 1 box ke PO + RIT yang dibawa scan (ctx), bukan yang sedang tampil. Server cek PO / LOT / duplikat / target lalu simpan.
  // Kalau perlu konfirmasi operator (SN sudah di-scan di PO lain / fumigasi > batas), server TIDAK menyimpan dan menjawab saved=false.
  // Melempar error = box belum tersimpan (masuk daftar kirim ulang).
  const sendMonitoring = useCallback(async (raw: string, ctx: MonitoringCtx, opt: { quietDuplicate?: boolean; resend?: boolean } = {}): Promise<SettledOutcome> => {
    const { po, rit } = ctx;
    const key = `${po}|${rit}`;
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) { notify(`❌ ${parsed.message}`, 'error', false, mark('DITOLAK', raw)); return 'rejected'; }
    const lot = parsed.lotCode, box = `Box ${parsed.caseNo}`;
    const reject = (msg: string) => { notify(`❌ ${box}: ${msg}`, 'error', false, mark('DITOLAK', raw)); return 'rejected' as const; };
    const saved = mark('TERSIMPAN', raw);
    if (opt.resend && !ibRef.current.metaLoaded) throw new Error('Data fumigasi masih dimuat. Tekan Kirim ulang sebentar lagi.');

    const sku = skuRef.current;
    if (sku.size > 0 && !sku.has(lot)) return reject(`LOT [${lot}] BELUM TERDAFTAR di SKU Master! Contact Admin.`);
    // Target per LOT dicek server (total terbaru dari semua HP)
    if (loadedKeyRef.current === key && !poItemsRef.current.some(i => i.lot_code === lot)) return reject(`LOT ${lot} TIDAK ADA dalam PO ${po}!`);

    // Aturan fumigasi: umur fumigasi sampai tanggal pengiriman (arrival_date PO) tidak boleh melebihi batas.
    // IB per LOT PO ini sudah di-cache saat PO dibuka, jadi biasanya tanpa request.
    let fum: FumCheck | null = null;
    if (ibRef.current.meta) {
      await ensureIb(ibRef.current, [lot]);
      if (ctx.date) fum = checkFumigation(ibRef.current.lookup(parsed.serialNumber), ctx.date, fumLimitRef.current);
    }
    const expired = fum?.status === 'EXPIRED';

    const post = (confirmed: boolean) => apiScan<{ saved: boolean; usage: SnUsage[]; sqlMissing: boolean; lotNetKg?: number }>('/api/scanner/scans', {
      method: 'POST',
      json: {
        po, rit, confirmed, hold: expired,
        scan: {
          serial_number: parsed.serialNumber, lot_code: lot, pmi_run_no: parsed.pmiRunNo, case_number: parsed.caseNo,
          gross_weight_kg: parsed.grossWeight, net_weight_kg: parsed.netWeight, moisture: parsed.moisture, grade_code: parsed.gradeCode,
        },
        fum: { fumigation_date: fum?.fumDate ?? null, aging_days: fum?.ageDays ?? null, fum_status: fum?.status ?? null },
      },
    });
    const other = poKeyRef.current === key ? '' : ` (PO ${po})`; // operator sudah pindah: sebutkan tujuan box ini

    let res;
    try {
      res = (await post(false)).data;
      if (!res.saved) {
        const reasons: string[] = [];
        const used = res.usage[0];
        if (used) reasons.push(`SUDAH DI-SCAN di PO [${used.po_number}] Jam [${used.arrival_time}].`);
        if (expired) reasons.push(`FUMIGASI MELEBIHI BATAS ${fumLimitRef.current} HARI\n${fum!.message}`);
        notify(expired ? '⚠️ Fumigasi melebihi batas!' : '⚠️ SN sudah pernah di-scan di PO lain', 'warning', false, mark('PERLU PERSETUJUAN', raw));
        const ok = await ask({
          title: expired ? `⚠️ FUMIGASI > ${fumLimitRef.current} HARI` : undefined,
          message: `${box} · PO ${po}\nSN [${parsed.serialNumber}]\n\n${reasons.join('\n\n')}\n\nTetap masukkan?`,
        });
        if (!ok) { notify(`${box} dibatalkan, TIDAK disimpan.`, 'warning', false, mark('TIDAK DISIMPAN', raw)); return 'rejected'; }
        res = (await post(true)).data;
      }
    } catch (e) {
      if (unsentReason(e) !== null) throw e;
      if (/DUPLICATE SN/i.test((e as Error).message)) {
        // Kiriman sebelumnya ternyata sampai, hanya jawabannya yang hilang
        if (opt.resend || (e as ApiError).retried) {
          refreshPOInBackground(po, rit);
          notify(`✅ [${lot}] ${box} sudah tersimpan${other}.`, 'success', false, saved);
          return 'saved';
        }
        if (opt.quietDuplicate) return 'already';
      }
      refreshPOInBackground(po, rit); // mis. target sudah dipenuhi HP lain: angka di layar ikut diperbarui
      return reject((e as Error).message);
    }

    // Tampilan langsung diperbarui dari jawaban server; detail lain disegarkan di latar belakang (tidak menahan scan berikutnya)
    if (loadedKeyRef.current === key && typeof res.lotNetKg === 'number') {
      const ct = parseFloat((res.lotNetKg / (sku.get(lot) || 200.0)).toFixed(2));
      applyItems(poItemsRef.current.map(i => (i.lot_code === lot ? { ...i, scanned_ct: ct } : i)));
    }

    if (res.sqlMissing) notify(`⚠️ [${lot}] tersimpan${other}, tapi kolom fumigasi belum ada di database (jalankan SQL inventory).`, 'warning', false, saved);
    else if (expired) notify(`⚠️ [${lot}] tersimpan${other}: fumigasi > ${fumLimitRef.current} hari (${fum!.ageDays} hr)`, 'warning', false, saved);
    else if (fum?.status === 'UNKNOWN' || fum?.status === 'NOT_IN_IB') notify(`⚠️ [${lot}] OK${other}, tapi ${fum.message}`, 'warning', false, saved);
    else notify(`✅ [${lot}] SN OK!${other}`, 'success', false, saved);
    refreshPOInBackground(po, rit);
    return 'saved';
  }, [applyItems, ask, notify, refreshPOInBackground]);

  // Penimbangan SFP: scan SN di form timbang sekaligus jadi scan monitoring (Target Lot Progress ikut naik).
  // Lewat antrean yang sama dengan scan biasa; SN yang sudah ada di PO ini (timbang ulang) dilewati tanpa error.
  const activeCtx = (): MonitoringCtx => ({
    tab: 'monitoring', po: activePO, rit: activeRit,
    date: allOrders.find(o => o.po_number === activePO && ritOf(o) === activeRit)?.arrival_date ?? null,
  });
  const scanFromWeighing = (raw: string): Promise<ScanOutcome> => {
    const ctx = activeCtx();
    return submit(raw, raw, ctx, () => sendMonitoring(raw, ctx, { quietDuplicate: true }));
  };

  const scanIgnored = useCallback(() => {
    notify('❌ Scan TIDAK diproses. Selesaikan konfirmasi dulu, lalu scan ulang box ini.', 'error');
  }, [notify]);

  const onMonitoringScan = (raw: string) => {
    if (!raw) return;
    if (question || statusConfirm) return scanIgnored();
    if (!activePO) return notify('⚠️ Tolong PILIH PO TARGET terlebih dahulu!', 'warning');
    if (loadedKeyRef.current !== `${activePO}|${activeRit}`) {
      return notify('❌ Scan TIDAK diproses: data PO belum selesai dimuat. Tunggu LOT tampil, lalu scan ulang box ini.', 'error');
    }
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) return notify(`❌ ${parsed.message}`, 'error', false, mark('DITOLAK', raw));
    const ctx = activeCtx();
    submit(raw, parsed.serialNumber, ctx, () => sendMonitoring(raw, ctx));
  };

  // Baca nilai langsung dari input (bukan state) + antrekan scan supaya tidak balapan
  const handleScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = e.currentTarget.value.trim();
    e.currentTarget.value = '';
    onMonitoringScan(raw);
  };

  // Scan saat fokus tertinggal di tombol (Copy WA, dropdown, dll.) tetap diproses; saat jendela lain terbuka ditolak dengan pesan
  const modalOpen = showLogs || showMon || showWeigh;
  useStrayScan(activeTab === 'monitoring' && !question, raw => {
    if (modalOpen) return notify('❌ Scan TIDAK diproses. Tutup jendela ini dulu, lalu scan ulang box ini.', 'error');
    onMonitoringScan(raw);
  });

  // Popup muncul di tengah scan: sisa ketikan di kolom dibuang supaya tidak menempel ke barcode berikutnya
  useEffect(() => {
    if (!question || !inputRef.current?.value) return;
    inputRef.current.value = '';
    scanIgnored();
  }, [question, scanIgnored]);

  const answerQuestion = (ok: boolean) => {
    question?.answer(ok);
    setQuestion(null);
    if (activeTab === 'monitoring' && !modalOpen) focusScan();
  };

  // --- SCAN LOADING ---
  // Dikirim dari sini (bukan dari tab Loading) supaya tetap selesai kalau operator pindah tab. Tab yang terbuka menandai box-nya sendiri.
  const loadedListenerRef = useRef<((ctx: LoadingCtx) => boolean) | null>(null);
  const sendLoading = useCallback(async (label: string, ctx: LoadingCtx): Promise<SettledOutcome> => {
    try {
      // loaded_by = user yang login (diisi server). PO + RIT dicek server: box RIT lain ditolak
      await apiScan('/api/scanner/loading', { method: 'POST', json: { action: 'load', id: ctx.id, po: ctx.po, rit: ctx.rit } });
    } catch (e) {
      if (unsentReason(e) !== null) throw e;
      notify(`❌ Box ${label}: ${(e as Error).message}`, 'error', false, mark('DITOLAK', label));
      return 'rejected';
    }
    if (!loadedListenerRef.current?.(ctx)) notify(`✅ VALID! Box masuk truk (PO ${ctx.po} · RIT ${ctx.rit}).`, 'success', false, mark('MASUK TRUK', label));
    return 'saved';
  }, [notify]);
  const submitLoading = useCallback((raw: string, label: string, ctx: LoadingCtx) => {
    submit(raw, label, ctx, () => sendLoading(label, ctx));
  }, [submit, sendLoading]);

  // --- BELUM TERSIMPAN: kirim ulang ke tujuan aslinya, dari tab mana pun ---
  const sendPickingRef = useRef<((raw: string, ctx: Extract<ScanCtx, { tab: 'picking' }>, resend: boolean) => Promise<SettledOutcome>) | null>(null);
  const retryFailed = useCallback((f: FailedScan<ScanCtx>) => {
    const { ctx, raw, label } = f;
    submit(raw, label, ctx, async () => {
      if (ctx.tab === 'monitoring') return sendMonitoring(raw, ctx, { resend: true });
      if (ctx.tab === 'loading') return sendLoading(label, ctx);
      if (!sendPickingRef.current) throw new Error('Halaman belum siap. Tekan Kirim ulang sebentar lagi.');
      return sendPickingRef.current(raw, ctx, true);
    });
  }, [submit, sendMonitoring, sendLoading]);
  // Tampil bersama kolom scan di tiap tab, jadi tetap terlihat saat halaman digulir
  const backlog = useMemo(() => (waiting > 0 || failed.length > 0) && (
    <div className="mt-2 -mb-3 max-h-[35svh] overflow-auto">
      <ScanBacklog waiting={waiting} failed={failed} onRetry={retryFailed} onRemove={removeFailed} describe={describeScan} />
    </div>
  ), [waiting, failed, retryFailed, removeFailed]);

  // --- STATUS GROUPING & QC (popup konfirmasi -> timestamp tercatat) ---
  const requestStatus = (field: 'grouping' | 'qc') => {
    const cur = field === 'grouping' ? !!poStatus?.grouping_done : !!poStatus?.qc_done;
    if (field === 'qc' && !cur && !poStatus?.grouping_done) return notify('⚠️ Selesaikan GROUPING dulu sebelum QC.', 'warning');
    if (field === 'grouping' && cur && poStatus?.qc_done) return notify('⚠️ QC sudah dicentang. Batalkan QC dulu.', 'warning');
    (document.activeElement as HTMLElement | null)?.blur();
    setStatusConfirm({ field, next: !cur });
  };

  const confirmStatus = async () => {
    if (!statusConfirm || !activePO) return;
    const { field, next } = statusConfirm;
    const label = field === 'grouping' ? 'GROUPING' : 'QC';
    const hdr = allOrders.find(o => o.po_number === activePO && ritOf(o) === activeRit);
    setStatusBusy(true);
    try {
      await api('/api/scanner/po-status', {
        method: 'PUT',
        json: { po: activePO, rit: activeRit, wh: hdr ? whOf(hdr) : (activeWH || 'WH01'), field, next },
      });
      notify(next ? `✅ ${label} tercatat` : `↩️ ${label} dibatalkan`, 'success');
      setStatusConfirm(null);
      await loadPODetails(activePO, activeRit);
    } catch (err: any) {
      notify(`❌ Gagal simpan status: ${err.message}`, 'error');
    } finally { setStatusBusy(false); }
  };

  const fmtTime = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  // --- COPY WA ---
  const copyWA = () => {
    if (!activePO || poItems.length === 0) return;
    const totalTarget = poItems.reduce((s, i) => s + Number(i.qty_usage_ct), 0);
    const totalScanned = poItems.reduce((s, i) => s + Number(i.scanned_ct || 0), 0);
    const pct = totalTarget > 0 ? Math.round((totalScanned / totalTarget) * 100) : 0;
    const lotBreakdown = poItems
      .map(i => `  ${(i.scanned_ct || 0) >= i.qty_usage_ct ? '✅' : (i.scanned_ct || 0) > 0 ? '⚠️' : '⬜'} *${i.lot_code}*: ${i.scanned_ct || 0}/${i.qty_usage_ct} CT`)
      .join('\n');
    const msg = `${totalScanned >= totalTarget ? '✅ *PO FULFILLED*' : '⏳ *PO IN-PROGRESS*'}
🏢 *WHID:* ${activeWH || 'WH01'}
📅 *TGL:* ${activeDate || '-'} | 🕒 *RIT/JAM:* ${activeRit || '-'}
📌 *PO NUMBER:* ${activePO}
📦 *BLEND:* ${poHeader?.blend_code || poItems[0].blend_code || '-'}
👤 *PIC:* ${checkerName.trim() || 'Operator Gudang'}
🔗 *GROUPING:* ${poStatus?.grouping_done ? '✅' : '⬜'} | *QC:* ${poStatus?.qc_done ? '✅' : '⬜'}

📊 *PROGRESS OVERALL:* ${totalScanned.toFixed(1)} / ${totalTarget} CT (${pct}%)
*BREAKDOWN LOT:*
${lotBreakdown}
_Reported via VCP-OP RF Scanner App_`;
    navigator.clipboard.writeText(msg).then(() => notify('📋 Laporan WA di-copy!', 'success'));
  };

  // --- DROPDOWN TURUNAN (fallback WH01 dan '-' sama seperti versi statis) ---
  // Dihitung ulang hanya kalau order / pilihan berubah (bukan di setiap render toast / flash saat scan)
  const byWH = useMemo(() => allOrders.filter(o => whOf(o) === activeWH), [allOrders, activeWH]);
  const filteredWeeks = useMemo(() => Array.from(new Set(byWH.map(o => getISOWeek(o.arrival_date)))), [byWH]);
  const filteredDates = useMemo(() => Array.from(new Set(byWH.filter(o => getISOWeek(o.arrival_date) === activeWeek).map(o => o.arrival_date))), [byWH, activeWeek]);
  const filteredRits = useMemo(() => Array.from(new Set(byWH.filter(o => o.arrival_date === activeDate).map(ritOf))), [byWH, activeDate]);
  const filteredPOs = useMemo(() => byWH.filter(o => o.arrival_date === activeDate && ritOf(o) === activeRit), [byWH, activeDate, activeRit]);

  const poHeader = allOrders.find(o => o.po_number === activePO && ritOf(o) === activeRit);
  const ibArrivalDate = poHeader?.arrival_date;

  // --- PENIMBANGAN SFP (opsional) ---
  const poIsSfp = isSfpWh(poHeader?.wh_id);
  const weighKey = activePO && activeRit ? `${activePO}|${activeRit}` : '';
  useEffect(() => {
    if (!poIsSfp || !weighKey) return;
    let alive = true;
    const [po, rit] = weighKey.split('|');
    api<{ rows: unknown[] }>(`/api/scanner/sfp-weighing?${new URLSearchParams({ po, rit })}`)
      .then(r => r.rows.length, () => null)
      .then(count => {
        if (!alive) return;
        setWeigh(cur => ({ key: weighKey, count: count ?? 0, wanted: (cur?.key === weighKey && cur.wanted) || (count ?? 0) > 0 }));
      });
    return () => { alive = false; };
  }, [poIsSfp, weighKey, weighTick]);
  const weighState = weigh?.key === weighKey ? weigh : null;
  const weighWanted = !!weighState?.wanted;
  const weighCount = weighState ? weighState.count : null;
  const toggleWeigh = () => {
    if (!weighKey) return;
    if (weighWanted) {
      if ((weighCount ?? 0) > 0) return notify('⚠️ Sudah ada box ditimbang di PO ini, checklist tidak bisa dilepas.', 'warning');
      setWeigh({ key: weighKey, count: 0, wanted: false });
      return;
    }
    setWeigh(cur => ({ key: weighKey, count: cur?.key === weighKey ? cur.count : 0, wanted: true }));
    setShowWeigh(true);
  };
  useEffect(() => {
    if (!ibArrivalDate) { setIbStocks({}); return; }
    const stocks: Record<string, LotStock> = {};
    poItems.forEach(item => {
      stocks[item.lot_code] = ibRef.current.stock(item.lot_code, ibArrivalDate, fumLimit);
    });
    setIbStocks(stocks);
  }, [poItems, ibArrivalDate, fumLimit, ibTick]);
  const totalTargetCT = poItems.reduce((s, i) => s + Number(i.qty_usage_ct), 0);
  const totalScannedCT = poItems.reduce((s, i) => s + Number(i.scanned_ct || 0), 0);
  const pct = totalTargetCT > 0 ? Math.min(100, Math.round((totalScannedCT / totalTargetCT) * 100)) : 0;

  // Klik di area kosong atau tombol -> fokus kembali ke input scan (kecuali sedang di modal / tab lain)
  const canFocusScan = activeTab === 'monitoring' && !question && !statusConfirm && !modalOpen;
  const canFocusRef = useRef(canFocusScan);
  useEffect(() => { canFocusRef.current = canFocusScan; });
  const handleRootClick = (e: React.MouseEvent) => {
    if (!canFocusScan || (e.target as HTMLElement).closest('select,input,textarea,a,label')) return;
    setTimeout(() => { if (canFocusRef.current && !isTextField(document.activeElement)) focusScan(); }, 0);
  };

  // --- TAMPILAN ---
  const pickOpen = !activePO || editPick;
  const leftCT = +Math.max(0, totalTargetCT - totalScannedCT).toFixed(1);
  const idle: ScanIdle = poItems.length > 0
    ? { left: leftCT, unit: 'CT lagi', note: `${+totalScannedCT.toFixed(1)} dari ${totalTargetCT} CT`, pct }
    : { note: poLoad === 'loading' ? 'Memuat LOT PO ini...' : poLoad === 'error' ? 'PO gagal dimuat. Tekan Muat ulang di bawah.' : 'Tidak ada LOT di PO ini' };
  // LOT yang belum selesai lebih dulu: itu yang masih dicari checker
  const lotDone = (i: OrderItem) => (i.scanned_ct || 0) >= i.qty_usage_ct;
  const lotRows = [...poItems].sort((a, b) => Number(lotDone(a)) - Number(lotDone(b)));

  return (
    // Navigasi (bar RF ringkas + drawer menu) dari root layout: lib/navigation.ts -> mode "compact"
    <div onClick={handleRootClick} className="w-full max-w-3xl mx-auto pb-8 text-body text-ink">

      {/* KILAT BINGKAI: terlihat di sudut mata tanpa menutup hasil scan */}
      {flash && (
        <div className={`fixed inset-0 z-[9999] pointer-events-none border-[14px] motion-reduce:hidden ${
          flash === 'success' ? 'border-ok' : flash === 'warning' ? 'border-warn' : 'border-bad'}`} />
      )}

      {/* TOAST: pesan ringan di bawah layar. Saat dialog terbuka semua pesan tampil di atasnya (panel hasil sedang tertutup). */}
      {feedback && (
        <div data-scan-toast data-seq={feedback.seq} role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`${feedback.silent ? 'flex' : 'hidden'} fixed inset-x-3 bottom-4 z-[1100] pointer-events-none mx-auto max-w-3xl items-center gap-3 border-2 border-page px-4 py-3 text-body font-bold shadow-2xl [body:has([data-dialog])_&]:bottom-auto [body:has([data-dialog])_&]:top-3 [body:has([data-dialog])_&]:flex ${STATUS_BLOCK[feedback.type]}`}>
          <StatusIcon tone={feedback.type} size={32} />
          <span data-msg data-tone={feedback.type} className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{plainText(feedback.msg)}</span>
        </div>
      )}

      {/* TABS NAVIGATION (Dashboard, Stok IB & Admin di menu drawer bar atas, sesuai role) */}
      <SegmentedTabs size="lg" ariaLabel="Tahap scanner" value={activeTab} onChange={changeTab}
        items={[
          { key: 'picking', label: '1. Picking' },
          { key: 'monitoring', label: '2. Monitoring' },
          { key: 'loading', label: '3. Loading' },
        ]} />

      {/* --- TAB: PICKING (summary per tanggal order, dibiarkan mounted supaya state tidak hilang) --- */}
      <div className={activeTab === 'picking' ? '' : 'hidden'}>
        <PickingTab
          active={activeTab === 'picking'}
          allOrders={allOrders}
          whList={whList}
          skuRef={skuRef}
          typeMap={typeMap}
          notify={notify}
          ask={ask}
          dialogOpen={!!question}
          submit={submit}
          sendRef={sendPickingRef}
          backlog={backlog}
          result={activeTab === 'picking' ? result : null}
          onClearResult={clearResult}
        />
      </div>

      {/* --- TAB: MONITORING (scan per PO, sebelumnya 'Picking & Staging') --- */}
      {activeTab === 'monitoring' && (
        <>
          {activePO && (
            <PickSummary main={`PO ${activePO}`} rest={`${activeWH} · ${shortDate(activeDate)} · ${shortTime(activeRit)}`}
              open={editPick} onToggle={() => setEditPick(v => !v)} />
          )}
          {pickOpen && (
            <div className="grid grid-cols-2 gap-3 border-b border-line p-3">
              <PickField label="Gudang" value={activeWH} onChange={onWH} empty="Pilih gudang" options={whList.map(w => ({ value: w, label: w }))} />
              <PickField label="Minggu" value={activeWeek} onChange={onWeek} disabled={!activeWH} empty="Pilih minggu" options={filteredWeeks.map(w => ({ value: w, label: w }))} />
              <PickField label="Tanggal tiba" value={activeDate} onChange={onDate} disabled={!activeWeek} empty="Pilih tanggal" options={filteredDates.map(d => ({ value: d, label: d }))} />
              <PickField label="RIT / jam" value={activeRit} onChange={onRit} disabled={!activeDate} empty="Pilih RIT" options={filteredRits.map(t => ({ value: t, label: t }))} />
              {!isManual ? (
                <PickField className="col-span-2" label="PO" value={activePO} onChange={onPO} disabled={!activeRit} empty="Pilih PO"
                  options={filteredPOs.map(po => ({ value: po.po_number, label: `${po.po_number} (${po.blend_code || '-'})` }))} />
              ) : (
                <div className="col-span-2">
                  <label htmlFor="manual-po" className="mb-1 block text-note font-semibold text-mute">Nomor PO, lalu Enter</label>
                  <input id="manual-po" type="text" autoFocus value={manualPo} onChange={e => setManualPo(e.target.value)} onKeyDown={onManualEnter} className={FIELD_LG} />
                </div>
              )}
              <button type="button" onClick={() => setIsManual(v => !v)} className="col-span-2 -my-2 min-h-tap justify-self-start text-note font-bold underline underline-offset-4">
                {isManual ? 'Pilih dari daftar' : 'Ketik nomor PO'}
              </button>
            </div>
          )}

          <ScanStage result={result} onClear={clearResult} idle={idle} showPanel={!pickOpen} inputRef={inputRef} onKeyDown={handleScan}
            placeholder="Siap scan..." label="Scan barcode box (31 karakter)" autoFocus backlog={backlog} />

          {activePO && poItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
              <span className="flex-1 whitespace-nowrap tabular-nums"><strong className="text-title font-extrabold">{+totalScannedCT.toFixed(1)}</strong> / {totalTargetCT} CT <span className="text-mute">({pct}%)</span></span>
              <button type="button" onClick={() => setShowLogs(true)} className={BTN_SECONDARY}>Log</button>
              <button type="button" onClick={copyWA} className={BTN_SECONDARY}>Copy WA</button>
            </div>
          )}

          {/* TABEL LOT */}
          <table className="mt-2 w-full text-left tabular-nums">
            <thead className="border-b-[3px] border-ink text-note text-mute">
              <tr><th className="py-1.5 pl-3 pr-2 font-semibold">LOT</th><th className="px-2 font-semibold">Target</th><th className="px-2 font-semibold">Scan</th><th className="pl-2 pr-3 font-semibold">Status</th></tr>
            </thead>
            <tbody>
              {poItems.length === 0 && (
                <tr><td colSpan={4} className="p-4 text-center text-mute">
                  {!activePO ? 'Pilih PO untuk menampilkan LOT' : poLoad === 'loading' ? 'Memuat LOT PO ini...' : poLoad === 'error' ? (
                    <button type="button" onClick={() => openPO(activePO, activeRit, activeWH)} className="min-h-act bg-ink px-5 text-body font-bold text-page">
                      Muat ulang PO ini
                    </button>
                  ) : 'Tidak ada LOT'}
                </td></tr>
              )}
              {lotRows.map(item => {
                const sc = item.scanned_ct || 0;
                const done = lotDone(item);
                return (
                  <tr key={item.lot_code} className="border-b border-line">
                    <td className="w-[34%] py-2 pl-3 pr-2">
                      <span className="block text-body font-bold">{item.lot_code}</span>
                      <ProgressBar pct={item.qty_usage_ct > 0 ? (sc / item.qty_usage_ct) * 100 : 100} className="mt-1 !h-1.5" />
                    </td>
                    <td className="px-2">{item.qty_usage_ct} CT</td>
                    <td className="px-2 font-bold">{sc} CT</td>
                    <td className="pl-2 pr-3"><LotStatus tone={done ? 'done' : sc > 0 ? 'part' : 'open'}>{done ? 'Selesai' : sc > 0 ? 'Sebagian' : 'Belum'}</LotStatus></td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* STATUS & FOTO PO */}
          {activePO && poItems.length > 0 && (
            <section className="mt-8 px-3">
              <h2 className="border-b-[3px] border-ink pb-1.5 text-lead font-extrabold">Status PO</h2>
              {(['grouping', 'qc'] as const).map(f => {
                const done = f === 'grouping' ? poStatus?.grouping_done : poStatus?.qc_done;
                const at = f === 'grouping' ? poStatus?.grouping_at : poStatus?.qc_at;
                const by = f === 'grouping' ? poStatus?.grouping_by : poStatus?.qc_by;
                return (
                  <label key={f} className="flex min-h-act cursor-pointer items-center gap-3 border-b border-line">
                    <input type="checkbox" checked={!!done} onChange={() => requestStatus(f)} className="h-7 w-7 flex-none accent-ink" />
                    <span className="font-bold">{f === 'grouping' ? 'Grouping' : 'QC'}</span>
                    <span className="ml-auto text-right text-note text-mute">{done ? `${fmtTime(at)} · ${by}` : 'Belum'}</span>
                  </label>
                );
              })}
              {isSfpWh(poHeader?.wh_id) && (
                <>
                  <label className="flex min-h-act cursor-pointer items-center gap-3 border-b border-line">
                    <input type="checkbox" checked={weighWanted} onChange={toggleWeigh} className="h-7 w-7 flex-none accent-ink" />
                    <span className="font-bold">Perlu timbang <span className="block text-note font-normal text-mute">Order produksi SFP</span></span>
                    {weighWanted && <span className="ml-auto text-right text-note text-mute">{weighCount ?? '…'} box ditimbang</span>}
                  </label>
                  {weighWanted && <button type="button" onClick={() => setShowWeigh(true)} className={`${BTN_SECONDARY} mt-3 w-full`}>Buka penimbangan box</button>}
                </>
              )}
              {ibMeta && poHeader?.arrival_date && (
                <details className="border-b border-line" data-tick={ibTick}>
                  <summary className="flex min-h-act cursor-pointer items-center gap-3">
                    <span className="min-w-0 flex-1"><strong>Stok IB</strong> <span className="block text-note text-mute">Per {fmtDate(ibMeta.as_of_date)}, fumigasi ≤ {fumLimit} hari saat kirim</span></span>
                    {ibStaleness(ibMeta.as_of_date).stale && <LotStatus tone="bad">IB basi</LotStatus>}
                    <span className="text-note font-bold underline underline-offset-4">Lihat</span>
                  </summary>
                  <table className="mb-2 w-full text-left text-note tabular-nums">
                    <thead className="text-mute"><tr><th className="py-1.5 font-semibold">LOT</th><th className="p-1.5 font-semibold">Stok</th><th className="p-1.5 font-semibold">Valid</th><th className="p-1.5 font-semibold">&gt;{fumLimit} hr</th><th className="p-1.5 font-semibold">Tanpa tgl</th></tr></thead>
                    <tbody>
                      {lotRows.map(i => {
                        const st = ibStocks[i.lot_code];
                        const short = !!st && st.eligible + 0.05 < Number(i.qty_usage_ct) - (i.scanned_ct || 0);
                        return (
                          <tr key={i.lot_code} className="border-t border-line">
                            <td className="py-2 font-bold">{i.lot_code}</td><td className="p-1.5">{st?.total ?? '—'}</td>
                            <td className={`p-1.5 font-bold ${short ? 'text-bad-ink' : ''}`}>{st?.eligible ?? '—'}{short && ' kurang'}</td>
                            <td className="p-1.5">{st?.expired ?? '—'}</td><td className="p-1.5">{st?.noDate ?? '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </details>
              )}
              <button type="button" onClick={() => setShowMon(true)} className={`${BTN_SECONDARY} mt-4 min-h-act w-full !text-body`}>Foto monitoring staging</button>
              <GenerateReportButton
                className="mt-3"
                target={{ scope: 'order', po_number: activePO, arrival_time: activeRit }}
                refreshKey={monTick}
                notify={(m, t) => notify(m, t, true)}
              />
              <p className="mt-4 text-note text-mute">Checker: <strong className="text-ink">{checkerName || '—'}</strong></p>
            </section>
          )}
        </>
      )}

      {/* --- TAB: LOADING --- */}
      {activeTab === 'loading' && (
        <LoadingTab
          allOrders={allOrders}
          whList={whList}
          defaultWH={activeWH}
          checkerName={checkerName}
          isAdmin={isAdmin}
          notify={notify}
          dialogOpen={!!question}
          onScan={submitLoading}
          loadedListenerRef={loadedListenerRef}
          backlog={backlog}
          result={result}
          onClearResult={clearResult}
          onDone={() => changeTab('monitoring')}
        />
      )}

      {/* --- MODALS --- */}
      {statusConfirm && activePO && (
        <StatusConfirmModal
          label={statusConfirm.field === 'grouping' ? 'GROUPING' : 'QC'}
          po={activePO} rit={activeRit} next={statusConfirm.next}
          checkerName={checkerName} busy={statusBusy}
          onConfirm={confirmStatus}
          onCancel={() => { setStatusConfirm(null); inputRef.current?.focus(); }}
        />
      )}
      {/* Penimbangan SFP dirender sebelum BypassModal supaya konfirmasi bypass dari scan timbang tampil di atasnya */}
      {showWeigh && activePO && (
        <SfpWeighingModal
          po={activePO} rit={activeRit} date={poHeader?.arrival_date || activeDate} checkerName={checkerName} notify={notify} onScan={scanFromWeighing}
          onDeleted={() => refreshPOInBackground(activePO, activeRit)}
          onClose={() => { setShowWeigh(false); setWeighTick(t => t + 1); inputRef.current?.focus(); }}
        />
      )}
      {question && (
        <BypassModal title={question.title} message={question.message} confirmLabel={question.confirmLabel}
          onConfirm={() => answerQuestion(true)} onCancel={() => answerQuestion(false)} onScanIgnored={scanIgnored} />
      )}
      {showLogs && activePO && (
        <LogsModal
          po={activePO} rit={activeRit} notify={notify}
          onClose={() => { setShowLogs(false); inputRef.current?.focus(); }}
          onChanged={() => { loadPODetails(activePO, activeRit); setWeighTick(t => t + 1); }}
        />
      )}
      {showMon && activePO && (
        <MonitoringModal
          po={activePO} rit={activeRit} totalTargetCT={totalTargetCT}
          checkerName={checkerName} notify={notify}
          onClose={() => { setShowMon(false); setMonTick(t => t + 1); inputRef.current?.focus(); }}
        />
      )}
    </div>
  );
}