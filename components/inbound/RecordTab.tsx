/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiScan } from '@/lib/apiClient';
import { writeWorkbook } from '@/lib/excel';
import { parseHMSBarcode, playAudio, triggerHaptic } from '@/lib/utils';
import type { ParsedBarcode } from '@/lib/utils';
import { buildLotRows, docLabel, r2, type AsnItem, type AsnSummary, type InboundLog } from '@/lib/inbound';
import { useStrayScan } from '@/components/scan/scanKeys';
import type { FailedScan } from '@/components/scan/ScanBacklog';
import BypassModal from '@/components/scanner/BypassModal';
import InboundLogsModal from './InboundLogsModal';
import { LOT_BADGE, ProgressBar } from './shared';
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
}

export default function RecordTab({ asn, reloadKey, skuMap, typeMap, notify, onAddSkus, onReopen, paused, waiting, onWaiting, failed, addFailed, removeFailed, retry, onRetryTaken }: Props) {
  const asnId = asn.asn_id;
  const closed = asn.status === 'CLOSED';
  const [items, setItems] = useState<AsnItem[]>([]);
  const [logs, setLogs] = useState<InboundLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false); // item + scan dokumen sudah dimuat
  const [pending, setPending] = useState<{ parsed: ValidBarcode; reasons: string[] } | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [keyboardOn, setKeyboardOn] = useState(false);
  const [flash, setFlash] = useState<ToastType | null>(null);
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

  // Suara + getar + flash + toast, sama seperti scanner order
  const fb = useCallback((msg: string, type: ToastType) => {
    playAudio(type); triggerHaptic(type);
    setFlash(type);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), type === 'error' ? 800 : 400);
    notify(msg, type);
  }, [notify]);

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
    fb(`❌ Box ${sn} BELUM tersimpan: ${reason}`, 'error');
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
      if (err.retried || old.length) fb(`✅ [${parsed.lotCode}] SN sudah tersimpan`, 'success');
      else fb(`❌ ${err.message}`, 'error');
      return load();
    }
    old.forEach(f => removeFailed(f.id));
    if (!logsRef.current.some(l => l.id === log.id)) applyLogs([...logsRef.current, log]);
    const exp = itemsRef.current.find(i => i.sku === parsed.lotCode);
    const nowCt = r2(logsRef.current.filter(l => l.lot_code === parsed.lotCode).reduce((s, l) => s + Number(l.net_weight_kg) / std(l.lot_code), 0));
    fb(`${reasons.length ? '⚠️' : '✅'} [${parsed.lotCode}] SN OK${exp ? ` (${nowCt}/${exp.expected_qty})` : ' (di luar SJ)'}`, reasons.length ? 'warning' : 'success');
  }, [asnId, failScan, fb, listed, load, removeFailed, std]);

  // --- validasi scan ---
  const processScan = useCallback(async (raw: string) => {
    const parsed = parseHMSBarcode(raw);
    if (!parsed.isValid) return fb(`❌ ${parsed.message}`, 'error');
    const sn = parsed.serialNumber;

    if (logsRef.current.some(l => l.serial_number === sn)) {
      const old = listed(sn);
      if (!old.length) return fb('❌ DUPLICATE SN! Barcode SUDAH tercatat di dokumen ini.', 'error');
      old.forEach(f => removeFailed(f.id));
      return fb(`✅ [${parsed.lotCode}] SN sudah tersimpan`, 'success');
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
        fb('⚠️ Ada ketidaksesuaian dengan surat jalan', 'warning');
      });
      answerRef.current = null;
      setPending(null);
      if (answer === 'left') return failScan(raw, sn, needConfirm);
      if (answer === 'cancel') { // ditolak operator: jangan tersisa di daftar gagal
        listed(sn).forEach(f => removeFailed(f.id));
        return notify(`Box ${sn} dibatalkan, tidak disimpan.`, 'warning');
      }
    }
    await save(raw, parsed, reasons);
  }, [asnId, failScan, fb, listed, notify, removeFailed, save, std]);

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

  return (
    <div onClick={handleRootClick}>
      {flash && <div className={`fixed inset-0 z-[9999] pointer-events-none opacity-80 ${flash === 'success' ? 'bg-green-700' : flash === 'warning' ? 'bg-amber-500' : 'bg-red-600'}`} />}

      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 mb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span><strong>SJ:</strong> {r2(totalExpected)} BOX</span>
            <span><strong>Ter-scan:</strong> {totalScanned} CT</span>
            <span><strong>SN:</strong> {logs.length}</span>
            {exceptions > 0 && <span className="text-orange-700 font-bold">⚠ {exceptions} exception</span>}
            <span className="text-gray-600">WMS: {received}/{logs.length}</span>
          </div>
          <div className="flex gap-1.5">
            <button onClick={load} disabled={loading} aria-label="Muat ulang" className="px-3 min-h-9 rounded-md border border-gray-300 bg-white text-xs font-bold disabled:opacity-50">{loading ? '⏳' : '🔄'}</button>
            <button onClick={() => setShowLogs(true)} className="px-3 min-h-9 rounded-md border border-gray-300 bg-white text-xs font-bold">📋 Log</button>
            <button onClick={exportExcel} className="px-3 min-h-9 rounded-md border border-gray-300 bg-white text-xs font-bold">📥 Excel</button>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <ProgressBar pct={pct} className="h-3 flex-1" />
          <span className={`text-sm font-extrabold tabular-nums ${pct >= 100 ? 'text-green-700' : ''}`}>{pct}%</span>
        </div>
        {noStd.length > 0 && <div className="mt-1 text-[11px] text-gray-500">LOT belum di SKU Master (dihitung 200 kg/box): {noStd.join(', ')}</div>}
        {outside.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 p-2 rounded-md bg-red-50 border border-red-200 text-xs">
            <span className="text-red-800 font-semibold">{outside.length} LOT ter-scan tapi tidak ada di SJ: {outside.join(', ')}</span>
            <button onClick={() => onAddSkus(outside)} className="px-3 min-h-9 rounded-md bg-white border border-red-300 text-red-800 font-bold">＋ Tambah ke SJ</button>
          </div>
        )}
      </div>

      {closed && (
        <div className="mb-3 p-3 rounded-lg bg-gray-100 border border-gray-300 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-gray-700">🔒 Dokumen ditutup. Buka lagi untuk scan.</span>
          <button onClick={onReopen} className="px-3 min-h-9 rounded-md bg-white border border-gray-300 text-xs font-bold">🔓 Buka lagi</button>
        </div>
      )}

      <div className={`${closed ? 'hidden' : ''} sticky top-[var(--app-header-h)] z-30 bg-neutral-900 border-2 border-neutral-700 focus-within:border-amber-500 rounded-lg p-3 mb-3 shadow-lg`}>
        <div className="flex justify-between items-center mb-1.5">
          <label className="text-xs font-bold text-amber-200">Scan SN aktual (31 karakter)</label>
          <button type="button" onClick={() => { setKeyboardOn(v => !v); setTimeout(() => { inputRef.current?.blur(); inputRef.current?.focus(); }, 0); }}
            className={`min-h-8 px-2.5 text-xs font-semibold rounded-md border ${keyboardOn ? 'bg-amber-500 border-amber-500 text-gray-900' : 'border-neutral-500 text-neutral-200'}`}>⌨ Keyboard</button>
        </div>
        <input ref={inputRef} type="text" onKeyDown={handleScan} inputMode={keyboardOn ? 'text' : 'none'} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
          placeholder={ready ? 'Siap scan...' : loading ? 'Memuat dokumen...' : 'Gagal memuat, ketuk 🔄'} className="w-full min-h-14 bg-white border-2 border-amber-500 rounded-lg text-center font-mono font-bold text-xl tracking-wider text-gray-900 focus:outline-none focus:ring-4 focus:ring-amber-300" />
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
        <div className="bg-gray-100 p-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-xs text-gray-700">Rekonsiliasi per SKU / LOT (surat jalan vs aktual)</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-600">Urut:
            <span className="inline-flex rounded-md overflow-hidden border border-gray-300">
              <button type="button" onClick={() => setSortBy('sku')} className={`px-2 min-h-8 font-bold ${sortBy === 'sku' ? 'bg-gray-900 text-white' : 'bg-white'}`}>SKU</button>
              <button type="button" onClick={() => setSortBy('type')} className={`px-2 min-h-8 font-bold ${sortBy === 'type' ? 'bg-gray-900 text-white' : 'bg-white'}`}>Type</button>
            </span>
          </span>
        </div>
        <div className="max-h-[50vh] overflow-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-gray-900 text-white sticky top-0"><tr><th className="p-2">LOT</th><th className="p-2">SJ</th><th className="p-2">SCAN</th><th className="p-2">SISA</th><th className="p-2">STATUS</th></tr></thead>
            <tbody>
              {lotRows.length === 0 && <tr><td colSpan={5} className="p-3 text-center text-gray-400">{loading ? 'Memuat...' : 'Belum ada SKU / scan'}</td></tr>}
              {lotRows.map(r => {
                const sisa = r2(r.expected - r.scannedCt);
                return (
                  <tr key={r.sku} className="border-b">
                    <td className="p-2"><div className="font-bold">{r.sku}</div>{typeMap.get(r.sku) && <div className="text-[10px] font-semibold text-gray-500 uppercase">{typeMap.get(r.sku)}</div>}<div className="text-[10px] text-gray-400">{r.description.replace(`${r.sku}-`, '')}</div></td>
                    <td className="p-2">{r.inAsn ? `${r.expected} BOX` : '-'}</td>
                    <td className="p-2 text-blue-600 font-bold">{r.scannedCt} CT <span className="text-gray-400 font-normal">({r.boxes} SN)</span>{r.exceptions > 0 && <span className="ml-1 text-orange-700">⚠{r.exceptions}</span>}</td>
                    <td className={`p-2 font-semibold ${r.inAsn && sisa < -0.05 ? 'text-red-600' : ''}`}>{r.inAsn ? sisa : '-'}</td>
                    <td className="p-2"><span className={`inline-block px-2 py-1 rounded-md text-[11px] font-extrabold ${LOT_BADGE[r.status]}`}>{r.status}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {pending && (
        <BypassModal title="⚠️ TIDAK SESUAI SURAT JALAN" confirmLabel="SIMPAN" onConfirm={() => answerPending('save')} onCancel={() => answerPending('cancel')}
          onScanIgnored={scanIgnored}
          message={`SN ${pending.parsed.serialNumber}\n${pending.reasons.map(r => `• ${r}`).join('\n')}\n\nTetap catat sebagai exception?`} />
      )}
      {showLogs && <InboundLogsModal logs={logs} onDelete={deleteLog} onClose={() => { setShowLogs(false); inputRef.current?.focus(); }} />}
    </div>
  );
}