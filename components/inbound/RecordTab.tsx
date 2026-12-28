/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, Lock, Plus, RefreshCw } from 'lucide-react';
import { api, apiScan } from '@/lib/apiClient';
import { writeWorkbook } from '@/lib/excel';
import { parseHMSBarcode, playAudio, triggerHaptic } from '@/lib/utils';
import type { ParsedBarcode } from '@/lib/utils';
import { buildLotRows, docLabel, r2, type AsnItem, type AsnSummary, type InboundLog } from '@/lib/inbound';
import { useStrayScan } from '@/components/scan/scanKeys';
import type { FailedScan } from '@/components/scan/ScanBacklog';
import BypassModal from '@/components/scanner/BypassModal';
import InboundLogsModal from './InboundLogsModal';
import ScanStage, { LotStatus, type ScanIdle } from '@/components/scanner/ScanStage';
import { mark } from '@/components/scanner/scanMark';
import type { ScanMark } from '@/components/scanner/types';
import { STATUS_BLOCK, StatusIcon, plainText } from '@/components/ui/status';
import { ACT_PRIMARY } from '@/components/ui/styles';
import { BTN_GHOST, Choice, ExceptionNote, LOT_STATUS, Note } from './shared';
import { useScanResult } from './useScanResult';
import type { ToastType } from '@/components/ui/Toast';

type ValidBarcode = Extract<ParsedBarcode, { isValid: true }>;
/** Dokumen tujuan scan, dicatat saat box di-scan */
export interface InboundScanCtx { asnId: number; label: string }

interface Props {
  asn: AsnSummary;
  /** naik setiap dokumen diedit -> muat ulang item */
  reloadKey: number;
  skuMap: Map<string, number>;
  typeMap: Map<string, string>;
  notify: (msg: string, type?: ToastType) => void;
  /** buka form edit dengan SKU tambahan (LOT di luar SJ) */
  onAddSkus: (skus: string[]) => void;
  onReopen: () => void;
  /** form / dialog lain sedang terbuka di atas tab ini */
  paused: boolean;
  /** Antrean dan daftar gagal dipegang InboundClient, supaya tetap tercatat setelah pindah tab / dokumen */
  waiting: number;
  onWaiting: (delta: 1 | -1) => void;
  failed: FailedScan<InboundScanCtx>[];
  addFailed: (f: Omit<FailedScan<InboundScanCtx>, 'id' | 'at'>) => void;
  removeFailed: (id: string) => void;
  /** scan gagal yang diminta kirim ulang */
  retry: FailedScan<InboundScanCtx> | null;
  onRetryTaken: () => void;
  /** Daftar belum tersimpan + jumlah yang sedang dikirim: tampil bersama kolom scan */
  backlog: ReactNode;
}

export default function RecordTab({ asn, reloadKey, skuMap, typeMap, notify, onAddSkus, onReopen, paused, waiting, onWaiting, failed, addFailed, removeFailed, retry, onRetryTaken, backlog }: Props) {
  const asnId = asn.asn_id;
  const closed = asn.status === 'CLOSED';
  const [items, setItems] = useState<AsnItem[]>([]);
  const [logs, setLogs] = useState<InboundLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false); // item + scan dokumen sudah dimuat
  const [pending, setPending] = useState<{ parsed: ValidBarcode; reasons: string[] } | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [flash, setFlash] = useState<ToastType | null>(null);
  const { result, overDialog, show, clear } = useScanResult();
  const [sortBy, setSortBy] = useState<'sku' | 'type'>('sku');

  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<AsnItem[]>([]);
  const logsRef = useRef<InboundLog[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadSeq = useRef(0);
  const mountedRef = useRef(true);
  /** menjawab konfirmasi yang sedang terbuka; antrean menunggu jawaban ini */
  const answerRef = useRef<((a: 'save' | 'cancel' | 'left') => void) | null>(null);
  const failedRef = useRef(failed);
  useEffect(() => { failedRef.current = failed; }, [failed]);
  // Tab ditutup saat konfirmasi terbuka: box itu masuk daftar "BELUM tersimpan"
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; answerRef.current?.('left'); }; }, []);

  const applyItems = (v: AsnItem[]) => { itemsRef.current = v; setItems(v); };
  const applyLogs = (v: InboundLog[]) => { logsRef.current = v; setLogs(v); };
  const std = useCallback((lot: string) => skuMap.get(lot) || 200, [skuMap]);

  // Suara + getar + kilat bingkai + panel hasil, sama seperti scanner order. Tab sudah ditutup: toast halaman.
  const fb = useCallback((msg: string, type: ToastType, scanMark?: ScanMark) => {
    playAudio(type); triggerHaptic(type);
    setFlash(cur => (cur === 'error' ? cur : type)); // kilat merah tidak ditimpa scan berikutnya yang berhasil
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), type === 'error' ? 800 : 400);
    if (mountedRef.current) show(msg, type, scanMark); else notify(msg, type);
  }, [notify, show]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const before = new Set(logsRef.current.map(l => l.id));
    setLoading(true);
    try {
      const [{ items: it }, { logs: lg }] = await Promise.all([
        api<{ items: AsnItem[] }>(`/api/inbound/docs/${asnId}`, { timeoutMs: 20000 }),
        api<{ logs: InboundLog[] }>(`/api/inbound/docs/${asnId}/scans`, { timeoutMs: 20000 }),
      ]);
      if (seq !== loadSeq.current) return;
      // Scan yang tersimpan / dihapus selama memuat tidak ada di jawaban ini: jangan sampai tertimpa
      const now = new Set(logsRef.current.map(l => l.id));
      const got = new Set(lg.map(l => l.id));
      applyItems(it);
      applyLogs([...lg.filter(l => !before.has(l.id) || now.has(l.id)), ...logsRef.current.filter(l => !before.has(l.id) && !got.has(l.id))]);
      setReady(true);
    } catch (err: any) { if (seq === loadSeq.current) notify(`❌ Gagal memuat dokumen: ${err.message}`, 'error'); }
    finally { if (seq === loadSeq.current) setLoading(false); }
    // reloadKey: muat ulang setelah dokumen diedit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asnId, notify, reloadKey]);

  useEffect(() => { load(); setTimeout(() => inputRef.current?.focus(), 0); }, [load]);

  // Dibuka saat scan dari kunjungan sebelumnya masih dikirim: muat ulang setelah semuanya selesai
  const drainRef = useRef(waiting > 0);
  useEffect(() => { if (waiting === 0 && drainRef.current) { drainRef.current = false; load(); } }, [waiting, load]);

  const lotRows = useMemo(() => {
    const rows = buildLotRows(items, logs, std);
    if (sortBy === 'sku') return rows;
    const key = (sku: string) => typeMap.get(sku) || '\uffff'; // tanpa type di paling bawah
    return [...rows].sort((a, b) => Number(b.inAsn) - Number(a.inAsn) || key(a.sku).localeCompare(key(b.sku)) || a.sku.localeCompare(b.sku));
  }, [items, logs, std, sortBy, typeMap]);
  const totalExpected = items.reduce((s, i) => s + Number(i.expected_qty), 0);
  const totalScanned = r2(lotRows.reduce((s, r) => s + r.scannedCt, 0));
  const fulfilled = r2(lotRows.filter(r => r.inAsn).reduce((s, r) => s + Math.min(r.scannedCt, r.expected), 0));
  const pct = totalExpected > 0 ? Math.min(100, Math.round((fulfilled / totalExpected) * 100)) : 0;
  const exceptions = logs.filter(l => l.is_exception).length;
  const received = logs.filter(l => l.wms_received_at).length;
  const noStd = Array.from(new Set(logs.map(l => l.lot_code))).filter(l => !skuMap.has(l));
  const outside = lotRows.filter(r => !r.inAsn).map(r => r.sku);

  // --- scan yang belum tersimpan ---
  const failScan = useCallback((raw: string, sn: string, reason: string) => {
    addFailed({ raw, label: sn, reason, ctx: { asnId, label: docLabel(asn) } });
    fb(`❌ Box ${sn} BELUM tersimpan: ${reason}`, 'error', mark('BELUM TERSIMPAN', raw));
  }, [addFailed, asn, asnId, fb]);
  const listed = useCallback((sn: string) => failedRef.current.filter(f => f.ctx.asnId === asnId && f.label === sn), [asnId]);

  // --- simpan scan ---
  const save = useCallback(async (raw: string, parsed: ValidBarcode, reasons: string[]) => {
    const sn = parsed.serialNumber;
    const old = listed(sn);
    // scanned_by = user yang login (server); SN dobel di dokumen ini / dokumen CLOSED ditolak server
    let log: InboundLog;
    try {
      ({ data: { log } } = await apiScan<{ log: InboundLog }>(`/api/inbound/docs/${asnId}/scans`, {
        method: 'POST',
        json: {
          reasons,
          scan: {
            serial_number: sn, lot_code: parsed.lotCode, pmi_run_no: parsed.pmiRunNo, case_number: parsed.caseNo,
            gross_weight_kg: parsed.grossWeight, net_weight_kg: parsed.netWeight, moisture: parsed.moisture, grade_code: parsed.gradeCode,
          },
        },
      }));
    } catch (err: any) {
      if (!/DUPLICATE/.test(err.message)) return failScan(raw, sn, err.message);
      // Box sudah ada di database tapi belum di daftar ini (jawaban percobaan sebelumnya hilang, atau di-scan di HP lain)
      old.forEach(f => removeFailed(f.id));
      if (err.retried || old.length) fb(`✅ [${parsed.lotCode}] SN sudah tersimpan`, 'success', mark('TERSIMPAN', raw));
      else fb(`❌ ${err.message}`, 'error', mark('SUDAH ADA', raw));
      return load();
    }
    old.forEach(f => removeFailed(f.id));
    if (!logsRef.current.some(l => l.id === log.id)) applyLogs([...logsRef.current, log]);
    const exp = itemsRef.current.find(i => i.sku === parsed.lotCode);
    const nowCt = r2(logsRef.current.filter(l => l.lot_code === parsed.lotCode).reduce((s, l) => s + Number(l.net_weight_kg) / std(l.lot_code), 0));
    fb(`${reasons.length ? '⚠️' : '✅'} [${parsed.lotCode}] SN OK${exp ? ` (${nowCt}/${exp.expected_qty})` : ' (di luar SJ)'}`, reasons.length ? 'warning' : 'success', mark('TERSIMPAN', raw));
  }, [asnId, failScan, fb, listed, load, removeFailed, std]);

  // --- validasi scan ---
  const processScan = useCallback(async (raw: string) => {
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) return fb(`❌ ${parsed.message}`, 'error', mark('DITOLAK', raw));
    const sn = parsed.serialNumber;

    if (logsRef.current.some(l => l.serial_number === sn)) {
      const old = listed(sn);
      if (!old.length) return fb('❌ DUPLICATE SN! Barcode SUDAH tercatat di dokumen ini.', 'error', mark('SUDAH ADA', raw));
      old.forEach(f => removeFailed(f.id));
      return fb(`✅ [${parsed.lotCode}] SN sudah tersimpan`, 'success', mark('TERSIMPAN', raw));
    }

    const reasons: string[] = [];
    try {
      const { data: { other } } = await apiScan<{ other: { asn_id: number; header: any } | null }>(
        `/api/inbound/serial?${new URLSearchParams({ sn, exclude: String(asnId) })}`);
      if (other) reasons.push(`SN sudah tercatat di dokumen ${other.header ? docLabel(other.header) : other.asn_id}`);
    } catch (err: any) { return failScan(raw, sn, err.message); }

    const item = itemsRef.current.find(i => i.sku === parsed.lotCode);
    if (!item) reasons.push(`LOT ${parsed.lotCode} tidak ada di surat jalan`);
    else {
      const cur = logsRef.current.filter(l => l.lot_code === parsed.lotCode).reduce((s, l) => s + Number(l.net_weight_kg) / std(l.lot_code), 0);
      const projected = cur + parsed.netWeight / std(parsed.lotCode);
      if (projected > Number(item.expected_qty) + 0.05) reasons.push(`OVER SJ: LOT ${parsed.lotCode} ${r2(projected)} dari ${item.expected_qty} BOX`);
    }

    if (reasons.length > 0) { // ada selisih: tanya operator, scan baru disimpan kalau di-bypass. Scan berikutnya di antrean menunggu.
      const needConfirm = `Perlu konfirmasi: ${reasons.join('; ')}`;
      if (!mountedRef.current) return failScan(raw, sn, needConfirm);
      const answer = await new Promise<'save' | 'cancel' | 'left'>(resolve => {
        answerRef.current = resolve;
        setPending({ parsed, reasons });
        fb('⚠️ Ada ketidaksesuaian dengan surat jalan', 'warning', mark('PERLU PERSETUJUAN', raw));
      });
      answerRef.current = null;
      setPending(null);
      if (answer === 'left') return failScan(raw, sn, needConfirm);
      if (answer === 'cancel') { // ditolak operator: jangan tersisa di daftar gagal
        listed(sn).forEach(f => removeFailed(f.id));
        return (mountedRef.current ? show : notify)(`Box ${sn} dibatalkan, tidak disimpan.`, 'warning', mark('TIDAK DISIMPAN', raw));
      }
    }
    await save(raw, parsed, reasons);
  }, [asnId, failScan, fb, listed, notify, removeFailed, save, show, std]);

  const scanIgnored = useCallback(() => fb('❌ Scan TIDAK diproses. Selesaikan konfirmasi dulu, lalu scan ulang box ini.', 'error'), [fb]);

  const submitScan = useCallback((raw: string) => {
    if (!raw) return;
    if (pending) return scanIgnored();
    if (showLogs) return fb('❌ Scan TIDAK diproses. Tutup log dulu, lalu scan ulang box ini.', 'error');
    if (closed) return fb('🔒 Dokumen sudah ditutup. Buka lagi untuk scan.', 'warning');
    if (!ready) return fb('❌ Scan TIDAK diproses. Dokumen belum selesai dimuat, scan ulang box ini.', 'error');
    onWaiting(1);
    queueRef.current = queueRef.current.then(() => processScan(raw))
      .catch((err: any) => failScan(raw, raw, err?.message || String(err)))
      .finally(() => onWaiting(-1));
  }, [closed, failScan, fb, onWaiting, pending, processScan, ready, scanIgnored, showLogs]);

  const handleScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = e.currentTarget.value.trim();
    e.currentTarget.value = '';
    submitScan(raw);
  };
  useStrayScan(!pending && !paused, submitScan);

  useEffect(() => {
    if (!retry || retry.ctx.asnId !== asnId || !(ready || closed)) return;
    onRetryTaken();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sekali per permintaan kirim ulang
    submitScan(retry.raw);
  }, [retry, asnId, ready, closed, onRetryTaken, submitScan]);

  const answerPending = (a: 'save' | 'cancel') => { answerRef.current?.(a); inputRef.current?.focus(); };

  const deleteLog = async (l: InboundLog) => {
    const msg = l.wms_received_at ? 'SN ini SUDAH ditandai receive di WMS. Tetap hapus?' : 'Yakin hapus scan SN ini?';
    if (!confirm(msg)) return;
    try { await api(`/api/inbound/scans/${l.id}`, { method: 'DELETE' }); }
    catch (err: any) { return notify(`❌ Gagal hapus: ${err.message}`, 'error'); }
    applyLogs(logsRef.current.filter(x => x.id !== l.id));
    notify('🗑️ Scan dihapus.', 'success');
  };

  const exportExcel = async () => {
    const t = (iso: string | null) => (iso ? new Date(iso).toLocaleString('id-ID') : '-');
    await writeWorkbook([
      { name: 'Dokumen', rows: [{ Container: asn.container_no || '', DN: asn.dn_no || '', Rit: asn.trip_no ?? '', Tanggal: asn.asn_date, WHID: asn.wh_id, 'Ref (legacy ASN)': asn.container_no ? '' : asn.asn_no, Status: asn.status, Catatan: asn.notes || '' }] },
      { name: 'Rekonsiliasi SKU', rows: lotRows.map(r => ({ SKU: r.sku, Type: typeMap.get(r.sku) || '', Deskripsi: r.description, 'SJ (BOX)': r.expected, 'Scan (CT)': r.scannedCt, 'Selisih (CT)': r2(r.scannedCt - r.expected), 'Jumlah SN': r.boxes, Exception: r.exceptions, 'Sudah Receive WMS (SN)': r.received, Status: r.status })) },
      { name: 'Detail SN', rows: [...logs].sort((a, b) => a.lot_code.localeCompare(b.lot_code)).map(l => ({ LOT: l.lot_code, PMRUN: l.pmi_run_no, 'CASE ID': l.case_number, 'Serial Number': l.serial_number, 'Net (kg)': l.net_weight_kg, Exception: l.is_exception ? 'YA' : '', Alasan: l.exception_reason || '', 'Scan Oleh': l.scanned_by, 'Waktu Scan': t(l.scanned_at), 'Receive WMS': l.wms_received_at ? 'SUDAH' : 'BELUM', 'Waktu Receive': t(l.wms_received_at), 'Receive Oleh': l.wms_received_by || '' })) },
    ], `Inbound_${(asn.container_no ? `${asn.container_no}_${asn.dn_no}_R${asn.trip_no ?? ''}` : asn.asn_no).replace(/[^A-Za-z0-9_-]+/g, '-')}_${asn.wh_id}.xlsx`);
  };

  const handleRootClick = (e: React.MouseEvent) => {
    if (pending || showLogs) return;
    if ((e.target as HTMLElement).closest('button,select,input,textarea,a,label')) return;
    inputRef.current?.focus();
  };

  const left = r2(totalExpected - fulfilled);
  const idle: ScanIdle = ready
    ? items.length > 0
      ? { left, unit: 'BOX lagi', note: `${fulfilled} dari ${r2(totalExpected)} BOX surat jalan`, pct }
      : { note: 'Dokumen ini belum punya SKU' }
    : { note: loading ? 'Memuat dokumen...' : 'Dokumen gagal dimuat. Tekan Muat ulang di bawah.' };

  return (
    // Selebar layar seperti tab scanner. Kolom scan menempel di bawah bar navigasi (di layar lebar bar itu ikut menempel).
    <div onClick={handleRootClick} className="-mx-3 text-body sm:-mx-4 [&>.sticky]:top-[var(--app-header-h)]">
      {flash && <div className={`pointer-events-none fixed inset-0 z-[9999] border-[14px] motion-reduce:hidden ${flash === 'success' ? 'border-ok' : flash === 'warning' ? 'border-warn' : 'border-bad'}`} />}

      {/* Saat dialog terbuka panel hasil tertutup: pesan scan tampil di atas dialog */}
      {overDialog && (
        <div data-scan-toast data-seq={overDialog.seq} role={overDialog.type === 'error' ? 'alert' : 'status'}
          className={`pointer-events-none fixed inset-x-3 top-3 z-[1100] mx-auto hidden max-w-3xl items-center gap-3 border-2 border-page px-4 py-3 text-body font-bold shadow-2xl [body:has([data-dialog])_&]:flex ${STATUS_BLOCK[overDialog.type]}`}>
          <StatusIcon tone={overDialog.type} size={32} />
          <span data-msg data-tone={overDialog.type} className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{plainText(overDialog.msg)}</span>
        </div>
      )}

      <ScanStage result={result} onClear={clear} idle={idle} showPanel showField={!closed} inputRef={inputRef} onKeyDown={handleScan} autoFocus
        placeholder={ready ? 'Siap scan...' : loading ? 'Memuat dokumen...' : 'Gagal memuat'} label="Scan SN aktual (31 karakter)" backlog={backlog} />

      {closed && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-soft px-3 py-4 sm:px-4">
          <span className="flex items-center gap-2 text-lead font-extrabold"><Lock size={22} aria-hidden />Dokumen ditutup. Buka lagi untuk scan.</span>
          <button type="button" onClick={onReopen} className={BTN_GHOST}>Buka lagi</button>
        </div>
      )}

      <div className="px-3 pt-3 sm:px-4">
        {!ready && !loading && <button type="button" onClick={load} className={`${ACT_PRIMARY} mb-3`}>Muat ulang dokumen</button>}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
          <span>SJ: <strong>{r2(totalExpected)}</strong> BOX</span>
          <span>Ter-scan: <strong>{totalScanned}</strong> CT</span>
          <span>SN: <strong>{logs.length}</strong></span>
          <span>WMS: <strong>{received}</strong>/{logs.length}</span>
          {exceptions > 0 && <ExceptionNote>{exceptions} exception</ExceptionNote>}
        </div>
        {noStd.length > 0 && <p className="mt-1 text-note text-mute">LOT belum di SKU Master (dihitung 200 kg/box): {noStd.join(', ')}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowLogs(true)} className={`${BTN_GHOST} px-5`}>Log</button>
          <button type="button" onClick={exportExcel} className={BTN_GHOST}><Download size={18} aria-hidden />Excel</button>
          <button type="button" onClick={load} disabled={loading} aria-label="Muat ulang" className={`${BTN_GHOST} min-w-tap`}><RefreshCw size={18} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} /></button>
        </div>

        {outside.length > 0 && (
          <Note tone="warning" className="mt-3">
            {outside.length} LOT ter-scan tapi tidak ada di SJ: {outside.join(', ')}
            <div><button type="button" onClick={() => onAddSkus(outside)} className={`${BTN_GHOST} mt-2`}><Plus size={18} aria-hidden />Tambah ke SJ</button></div>
          </Note>
        )}

        <div className="mt-6 flex flex-wrap items-end justify-between gap-2 pb-2">
          <h2 className="text-lead font-extrabold">Surat jalan vs aktual</h2>
          <Choice label="Urutkan" items={[['sku', 'SKU'], ['type', 'Type']]} value={sortBy} onChange={setSortBy} />
        </div>
      </div>

      <table className="w-full text-left tabular-nums">
        <thead className="border-b-[3px] border-ink text-note text-mute">
          <tr><th className="py-1.5 pl-3 pr-2 font-semibold sm:pl-4">LOT</th><th className="px-1.5 text-right font-semibold">SJ</th><th className="px-1.5 text-right font-semibold">Scan</th><th className="px-1.5 text-right font-semibold">Sisa</th><th className="pl-2 pr-3 font-semibold sm:pr-4">Status</th></tr>
        </thead>
        <tbody>
          {lotRows.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-mute">{loading ? 'Memuat...' : 'Belum ada SKU / scan'}</td></tr>}
          {lotRows.map(r => {
            const sisa = r2(r.expected - r.scannedCt);
            const st = LOT_STATUS[r.status];
            return (
              <tr key={r.sku} className="border-b border-line align-top">
                <td className="py-2 pl-3 pr-2 sm:pl-4">
                  <strong className="block">{r.sku}</strong>
                  <span className="block text-note text-mute [overflow-wrap:anywhere]">{[typeMap.get(r.sku), r.description.replace(`${r.sku}-`, '')].filter(Boolean).join(' · ')}</span>
                </td>
                <td className="px-1.5 py-2 text-right">{r.inAsn ? r.expected : '-'}</td>
                <td className="px-1.5 py-2 text-right"><strong>{r.scannedCt}</strong><span className="block whitespace-nowrap text-note text-mute">{r.boxes} SN</span></td>
                <td className={`px-1.5 py-2 text-right font-bold ${r.inAsn && sisa < -0.05 ? 'text-bad-ink' : ''}`}>{r.inAsn ? sisa : '-'}</td>
                <td className="py-2 pl-2 pr-3 sm:pr-4">
                  <LotStatus tone={st.tone}>{st.text}</LotStatus>
                  {r.exceptions > 0 && <span className="block text-note text-warn-ink">{r.exceptions} exception</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="px-3 pt-1.5 text-note text-mute sm:px-4">SJ dalam BOX, scan dan sisa dalam CT.</p>

      {pending && (
        <BypassModal title="⚠️ TIDAK SESUAI SURAT JALAN" confirmLabel="SIMPAN" onConfirm={() => answerPending('save')} onCancel={() => answerPending('cancel')}
          onScanIgnored={scanIgnored}
          message={`SN ${pending.parsed.serialNumber}\n${pending.reasons.map(r => `• ${r}`).join('\n')}\n\nTetap catat sebagai exception?`} />
      )}
      {showLogs && <InboundLogsModal logs={logs} onDelete={deleteLog} onClose={() => { setShowLogs(false); inputRef.current?.focus(); }} />}
    </div>
  );
}