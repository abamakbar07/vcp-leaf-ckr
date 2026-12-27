'use client';
// Layar hitung satu lokasi (checker): scan SN satu per satu, lihat hasil langsung, Selesai / Batal.
// Hitung buta: daftar SN baseline tidak ditampilkan, hanya jumlahnya.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { SCAN_TIMEOUT_MS, api } from '@/lib/apiClient';
import { DCC_RESULT_CLS, DCC_RESULT_LABEL, type DccCountDetail, type DccCountItem, type DccScanResponse } from '@/lib/dcc';
import ScanBacklog, { useUnsentWarning, type FailedScan } from '@/components/scan/ScanBacklog';
import { useStrayScan } from '@/components/scan/scanKeys';
import { useScanQueue, type QueuedScan } from '@/components/scan/useScanQueue';
import { describeDccScan, postDccScan, type DccScanCtx } from './postScan';
import { ConfirmDialog, DccCard, ResultBadge, fmtDate, dropScan, fmtNum, fmtPct, type Notify } from './ui';

export function CountScreen({ initial, notify, onExit, failed, onFail, onRemoveFailed }: {
  initial: DccCountDetail; notify: Notify; onExit: (changed: boolean) => void;
  /** Scan hitungan ini yang belum tersimpan */
  failed: FailedScan<DccScanCtx>[]; onFail: (f: Omit<FailedScan<DccScanCtx>, 'id' | 'at'>) => void; onRemoveFailed: (id: string) => void;
}) {
  const [count, setCount] = useState(initial);
  const [scanned, setScanned] = useState(initial.scanned_boxes);
  const [items, setItems] = useState<DccCountItem[]>(initial.items);
  const [last, setLast] = useState<DccScanResponse | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'close' | 'void' | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const open = count.status === 'OPEN';

  useEffect(() => { if (open && !confirm) inputRef.current?.focus(); }, [open, confirm, last]);

  const send = async (s: QueuedScan<DccScanCtx>): Promise<boolean> => {
    try {
      const { res, maybeSaved } = await postDccScan(s.ctx, s.raw, !!s.failedId);
      if (s.failedId) onRemoveFailed(s.failedId);
      let r = res;
      if (maybeSaved && !items.some(i => i.serial_no === r.serial_no)) {
        // Tersimpan oleh kiriman sebelumnya yang jawabannya hilang: tampilkan hasil sebenarnya, bukan "Sudah di-scan"
        const saved = r.in_baseline ? 'MATCH' : await api<{ count: DccCountDetail }>(`/api/dcc/counts/${s.ctx.countId}`, { timeoutMs: SCAN_TIMEOUT_MS })
          .then(d => d.count.items.find(i => i.serial_no === r.serial_no)?.result).catch(() => undefined);
        if (saved) r = { ...r, result: saved };
      }
      setLast(r);
      setScanned(r.scanned);
      if (r.result !== 'DUPLIKAT') {
        setItems(prev => [{
          serial_no: r.serial_no, in_baseline: r.in_baseline, result: r.result as DccCountItem['result'], sku: r.sku, lotnum: null,
          ib_location_id: r.ib_location_id, ib_zone_group: r.ib_zone_group, dup_location_id: r.dup_location_id,
          scanned_at: new Date().toISOString(), scanned_by: null,
        }, ...prev.filter(i => i.serial_no !== r.serial_no)]);
      }
      if (r.result !== 'MATCH') navigator.vibrate?.(200);
    } catch (e) {
      setLast(null); // panel hijau box sebelumnya jangan tersisa di atas box yang gagal
      onFail({ raw: s.raw, label: s.raw, ctx: s.ctx, reason: (e as Error).message });
      navigator.vibrate?.(400);
    }
    return true;
  };
  const { waiting, push } = useScanQueue(send, s => onFail({ raw: s.raw, label: s.raw, ctx: s.ctx, reason: 'Belum sempat dikirim.' }));
  useUnsentWarning(waiting);

  const submit = (raw: string) => {
    const sn = raw.trim().toUpperCase();
    setInput('');
    if (sn) push({ raw: sn, ctx: { countId: count.id, location: count.location_id } });
  };
  useStrayScan(open && !confirm, submit);

  const askClose = () => {
    if (waiting > 0) return notify('Tunggu, scan masih dikirim.', 'warning');
    if (failed.length > 0) return notify(`${failed.length} box BELUM tersimpan. Kirim ulang atau hapus dulu.`, 'error');
    setConfirm('close');
  };

  const remove = async (sn: string) => {
    try {
      const r = await api<{ scanned: number }>(`/api/dcc/counts/${count.id}/scans?sn=${encodeURIComponent(sn)}`, { method: 'DELETE' });
      setScanned(r.scanned);
      setItems(prev => prev.filter(i => i.serial_no !== sn));
      if (last?.serial_no === sn) setLast(null);
      notify(`Scan ${sn} dihapus.`, 'success');
    } catch (e) { notify((e as Error).message, 'error'); }
  };

  const doClose = async () => {
    setBusy(true);
    try {
      const r = await api<{ count: DccCountDetail }>(`/api/dcc/counts/${count.id}/close`, { method: 'POST' });
      setCount(r.count); setItems(r.count.items); setConfirm(null);
      notify(`${count.location_id} selesai. Akurasi ${fmtPct(r.count.accuracy)}.`, 'success');
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const doVoid = async () => {
    setBusy(true);
    try {
      await api(`/api/dcc/counts/${count.id}/void`, { method: 'POST', json: { reason: voidReason } });
      failed.forEach(f => onRemoveFailed(f.id)); // hitungan ini tidak dipakai lagi
      notify('Hitungan dibatalkan.', 'warning');
      onExit(true);
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); setConfirm(null); }
  };

  const extras = items.filter(i => !i.in_baseline && i.result !== 'MATCH');
  const pct = count.baseline_boxes ? Math.min(100, (scanned / count.baseline_boxes) * 100) : 0;
  const notScanned = Math.max(0, count.baseline_boxes - items.filter(i => i.in_baseline).length);

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onExit(true)} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 text-xs font-bold text-gray-800 hover:bg-gray-100">
          <ArrowLeft size={14} aria-hidden /> Daftar lokasi
        </button>
        <span className="text-xs text-gray-500">Hitung ke-{count.attempt_no} · IB {fmtDate(count.ib_as_of_date)}</span>
      </div>

      <DccCard>
        <div className="text-[11px] font-bold text-gray-500">Lokasi</div>
        <div className="break-all text-xl font-extrabold text-gray-900">{count.location_id}</div>
        <div className="mt-2 text-center text-[11px] text-gray-500">ter-scan / baseline</div>
        <div className="text-center text-4xl font-extrabold tabular-nums text-gray-900">{fmtNum(scanned)} <span className="text-xl text-gray-400">/ {fmtNum(count.baseline_boxes)}</span></div>
        <div className="my-2 h-2 overflow-hidden rounded bg-gray-200"><div className="h-full bg-blue-600" style={{ width: `${pct}%` }} /></div>

        {open ? (
          <>
            <ScanBacklog waiting={waiting} failed={failed} onRetry={f => push({ raw: f.raw, ctx: f.ctx, failedId: f.id })} onRemove={onRemoveFailed} describe={describeDccScan} />
            {last && (
              <div className={`mt-2 rounded-lg p-3 text-sm ${DCC_RESULT_CLS[last.result]}`} role="status" aria-live="polite">
                <div className="font-extrabold">{DCC_RESULT_LABEL[last.result]}</div>
                <div className="break-all font-mono text-xs">{last.serial_no}</div>
                {(last.result === 'BEDA_LOKASI' || last.result === 'BEDA_WH') && <div className="text-xs">Menurut IB: {last.ib_location_id}</div>}
                {last.result === 'TAK_DIKENAL' && <div className="text-xs">Tidak ada di IB aktif</div>}
                {last.dup_location_id && <div className="text-xs font-bold">Juga ter-scan di {last.dup_location_id}</div>}
              </div>
            )}
            <form className="mt-3" onSubmit={e => { e.preventDefault(); submit(input); }}>
              <label htmlFor="dcc-sn" className="mb-1 block text-xs font-bold text-gray-500">Scan serial number</label>
              <input id="dcc-sn" ref={inputRef} value={input} onChange={e => setInput(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                placeholder="Scan SN berikutnya..." className="min-h-12 w-full rounded-lg border-2 border-gray-300 bg-white px-3 font-mono text-base font-semibold focus:border-blue-600 focus:outline-none" />
            </form>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => (waiting > 0 ? notify('Tunggu, scan masih dikirim.', 'warning') : setConfirm('void'))} className="min-h-12 rounded-lg border border-gray-300 bg-white text-sm font-bold text-gray-800 hover:bg-gray-100">Batal</button>
              <button type="button" disabled={busy} onClick={askClose} className="min-h-12 rounded-lg bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">Selesai</button>
            </div>
          </>
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            {[['Akurasi', fmtPct(count.accuracy)], ['Match', count.n_match], ['Tidak ditemukan', count.n_tidak_ditemukan], ['Beda lokasi', count.n_beda_lokasi], ['Beda warehouse', count.n_beda_wh], ['Tak dikenal', count.n_tak_dikenal]].map(([k, v]) => (
              <div key={String(k)} className="rounded-lg border border-gray-200 p-2"><div className="text-gray-500">{k}</div><div className="text-lg font-extrabold tabular-nums">{typeof v === 'number' ? fmtNum(v) : v}</div></div>
            ))}
          </div>
        )}
      </DccCard>

      {open && extras.length > 0 && (
        <DccCard title={`Di luar baseline (${extras.length})`}>
          <ItemList items={extras} onRemove={remove} />
        </DccCard>
      )}
      {open && items.length > 0 && (
        <DccCard title={`Scan terakhir (${items.length})`}>
          <ItemList items={items.slice(0, 30)} onRemove={remove} />
        </DccCard>
      )}
      {!open && (
        <DccCard title={items.length ? `Selisih (${items.length})` : 'Tidak ada selisih'}>
          {items.length > 0 && <ItemList items={items} />}
          <button type="button" onClick={() => onExit(true)} className="mt-3 min-h-11 w-full rounded-lg bg-blue-600 text-sm font-bold text-white hover:bg-blue-700">Lokasi berikutnya</button>
        </DccCard>
      )}

      <ConfirmDialog open={confirm === 'close'} title={`Selesaikan ${count.location_id}?`} confirmLabel="Ya, selesai" busy={busy}
        body={notScanned > 0 ? <><b>{fmtNum(notScanned)} SN</b> baseline belum ter-scan dan akan dicatat <b>Tidak ditemukan</b>.</> : 'Semua SN baseline sudah ter-scan.'}
        onConfirm={doClose} onClose={() => setConfirm(null)} />
      <ConfirmDialog open={confirm === 'void'} title="Batalkan hitungan ini?" confirmLabel="Ya, batalkan" danger busy={busy}
        body="Scan di hitungan ini tidak dipakai. Status lokasi kembali seperti sebelum mulai." onConfirm={doVoid} onClose={() => setConfirm(null)}
        onScanInField={scan => setVoidReason(dropScan(scan))}>
        <input value={voidReason} onChange={e => setVoidReason(e.target.value)} maxLength={200} placeholder="Alasan (opsional)" aria-label="Alasan batal"
          className="mt-3 min-h-10 w-full rounded-md border border-gray-300 bg-white px-2.5 text-base" />
      </ConfirmDialog>
    </div>
  );
}

function ItemList({ items, onRemove }: { items: DccCountItem[]; onRemove?: (sn: string) => void }) {
  return (
    <ul className="divide-y divide-gray-100 text-xs">
      {items.map(i => (
        <li key={i.serial_no} className="flex items-center gap-2 py-1.5">
          <div className="min-w-0 flex-1">
            <div className="break-all font-mono">{i.serial_no}</div>
            <div className="text-[11px] text-gray-500">{[i.sku, i.ib_location_id && !i.in_baseline ? `IB: ${i.ib_location_id}` : '', i.dup_location_id ? `juga di ${i.dup_location_id}` : ''].filter(Boolean).join(' · ')}</div>
          </div>
          <ResultBadge result={i.result} />
          {onRemove && (
            <button type="button" onClick={() => onRemove(i.serial_no)} aria-label={`Hapus scan ${i.serial_no}`} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600">
              <Trash2 size={15} aria-hidden />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
