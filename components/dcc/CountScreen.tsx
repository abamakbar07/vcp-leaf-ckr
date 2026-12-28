'use client';
// Layar hitung satu lokasi (checker): scan SN satu per satu, lihat hasil langsung, Selesai / Batal.
// Hitung buta: daftar SN baseline tidak ditampilkan, hanya jumlahnya.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { SCAN_TIMEOUT_MS, api } from '@/lib/apiClient';
import { ACT_PRIMARY, ACT_SECONDARY, FIELD_LG } from '@/components/ui/styles';
import { StatusIcon } from '@/components/ui/status';
import ScanStage, { ProgressBar, type ScanIdle } from '@/components/scanner/ScanStage';
import { boxName, mark } from '@/components/scanner/scanMark';
import type { ScanNote } from '@/components/scanner/types';
import { DCC_RESULT_LABEL, type DccCountDetail, type DccCountItem, type DccScanResponse } from '@/lib/dcc';
import ScanBacklog, { useUnsentWarning, type FailedScan } from '@/components/scan/ScanBacklog';
import { useStrayScan } from '@/components/scan/scanKeys';
import { useScanQueue, type QueuedScan } from '@/components/scan/useScanQueue';
import { describeDccScan, postDccScan, type DccScanCtx } from './postScan';
import { BackBar, ConfirmDialog, DccCard, ICON_BTN, RESULT_TONE, ResultBadge, ScanLayout, fmtDate, dropScan, fmtNum, fmtPct, type Notify } from './ui';

/** Isi panel hasil: jawaban server, atau scan yang gagal terkirim */
type Shown = DccScanResponse | { raw: string; reason: string };

export function CountScreen({ initial, notify, onExit, failed, onFail, onRemoveFailed }: {
  initial: DccCountDetail; notify: Notify; onExit: (changed: boolean) => void;
  /** Scan hitungan ini yang belum tersimpan */
  failed: FailedScan<DccScanCtx>[]; onFail: (f: Omit<FailedScan<DccScanCtx>, 'id' | 'at'>) => void; onRemoveFailed: (id: string) => void;
}) {
  const [count, setCount] = useState(initial);
  const [scanned, setScanned] = useState(initial.scanned_boxes);
  const [items, setItems] = useState<DccCountItem[]>(initial.items);
  const [last, setLast] = useState<{ v: Shown; seq: number } | null>(null);
  const show = (v: Shown) => setLast(cur => ({ v, seq: (cur?.seq ?? 0) + 1 }));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'close' | 'void' | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const open = count.status === 'OPEN';

  // Dibuka dari tengah daftar lokasi: mulai dari atas, supaya nama lokasi terlihat
  useEffect(() => { window.scrollTo(0, 0); }, []);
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
      show(r);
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
      show({ raw: s.raw, reason: (e as Error).message }); // panel hijau box sebelumnya jangan tersisa di atas box yang gagal
      onFail({ raw: s.raw, label: s.raw, ctx: s.ctx, reason: (e as Error).message });
      navigator.vibrate?.(400);
    }
    return true;
  };
  const { waiting, push } = useScanQueue(send, s => onFail({ raw: s.raw, label: s.raw, ctx: s.ctx, reason: 'Belum sempat dikirim.' }));
  useUnsentWarning(waiting);

  const submit = (raw: string) => {
    const sn = raw.trim().toUpperCase();
    if (sn) push({ raw: sn, ctx: { countId: count.id, location: count.location_id } });
  };
  useStrayScan(open && !confirm, submit);
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = e.currentTarget.value;
    e.currentTarget.value = '';
    submit(v);
  };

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
      setLast(cur => (cur && 'serial_no' in cur.v && cur.v.serial_no === sn ? null : cur));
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

  const result = useMemo(() => last && { seq: last.seq, items: [noteOf(last.v)] }, [last]);
  const idle: ScanIdle = count.baseline_boxes === 0 ? { note: 'Tidak ada box di IB untuk lokasi ini. Scan kalau ada box.' }
    : { left: notScanned, unit: 'box lagi', note: `${fmtNum(scanned)} dari ${fmtNum(count.baseline_boxes)} box ter-scan`, pct };

  const top = (
    <BackBar label="Daftar lokasi" onBack={() => onExit(true)}>
      <div className="min-w-0 flex-1 py-1">
        <h1 className="text-lead font-extrabold [overflow-wrap:anywhere]">{count.location_id}</h1>
        <p className="text-note text-mute">Hitung ke-{count.attempt_no} · IB {fmtDate(count.ib_as_of_date)}</p>
      </div>
    </BackBar>
  );

  return (
    <>
      {top}
      {open ? (
        <ScanLayout stage={
          <>
            <ScanStage result={result} onClear={() => setLast(null)} idle={idle} showPanel inputRef={inputRef} onKeyDown={onKeyDown}
              placeholder="Siap scan..." label="Scan serial number"
              backlog={<ScanBacklog waiting={waiting} failed={failed} onRetry={f => push({ raw: f.raw, ctx: f.ctx, failedId: f.id })} onRemove={onRemoveFailed} describe={describeDccScan} />} />
            <div className="px-3 pt-3 sm:px-4">
              <div className="flex items-center gap-3">
                <p className="whitespace-nowrap tabular-nums"><strong className="text-title font-extrabold">{fmtNum(scanned)}</strong> / {fmtNum(count.baseline_boxes)} box</p>
                <ProgressBar pct={pct} className="min-w-0 flex-1" />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button type="button" onClick={() => (waiting > 0 ? notify('Tunggu, scan masih dikirim.', 'warning') : setConfirm('void'))} className={ACT_SECONDARY}>Batal</button>
                <button type="button" disabled={busy} onClick={askClose} className={ACT_PRIMARY}>Selesai</button>
              </div>
            </div>
          </>
        }>
          {extras.length > 0 && (
            <DccCard title={`Di luar baseline (${extras.length})`}>
              <ItemList items={extras} onRemove={remove} />
            </DccCard>
          )}
          <DccCard title={`Scan terakhir (${items.length})`}>
            {items.length === 0 ? <p className="text-note text-mute">Belum ada scan.</p> : <ItemList items={items.slice(0, 30)} onRemove={remove} />}
          </DccCard>
        </ScanLayout>
      ) : (
        <div className="mx-auto max-w-3xl">
          <div className={`flex items-center gap-4 p-4 ${items.length ? 'bg-warn text-on-gold' : 'bg-ok text-on-status'}`}>
            <StatusIcon tone={items.length ? 'warning' : 'success'} size={64} />
            <div className="min-w-0">
              <p className="text-body font-bold">Hitungan selesai</p>
              <p className="text-[2.5rem] font-extrabold leading-none tabular-nums">{fmtPct(count.accuracy)}</p>
              <p className="mt-1 text-body font-bold">Akurasi · {items.length ? `${items.length} SN selisih` : 'tidak ada selisih'}</p>
            </div>
          </div>
          <div className="px-3 pt-4 sm:px-4">
            <button type="button" onClick={() => onExit(true)} className={ACT_PRIMARY}>Lokasi berikutnya</button>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
              {([['Ter-scan / baseline', `${fmtNum(scanned)} / ${fmtNum(count.baseline_boxes)}`], ['Match', count.n_match], ['Tidak ditemukan', count.n_tidak_ditemukan], ['Beda lokasi', count.n_beda_lokasi], ['Beda warehouse', count.n_beda_wh], ['Tak dikenal', count.n_tak_dikenal]] as const).map(([k, v]) => (
                <div key={k} className="border-t border-mute py-2"><dt className="text-note text-mute">{k}</dt><dd className="text-title font-extrabold tabular-nums">{typeof v === 'number' ? fmtNum(v) : v}</dd></div>
              ))}
            </dl>
            <DccCard className="mt-3" title={items.length ? `Selisih (${items.length})` : 'Tidak ada selisih'}>
              {items.length > 0 && <ItemList items={items} />}
            </DccCard>
          </div>
        </div>
      )}

      <ConfirmDialog open={confirm === 'close'} title={`Selesaikan ${count.location_id}?`} confirmLabel="Ya, selesai" busy={busy}
        body={notScanned > 0 ? <><b>{fmtNum(notScanned)} SN</b> baseline belum ter-scan dan akan dicatat <b>Tidak ditemukan</b>.</> : 'Semua SN baseline sudah ter-scan.'}
        onConfirm={doClose} onClose={() => setConfirm(null)} />
      <ConfirmDialog open={confirm === 'void'} title="Batalkan hitungan ini?" confirmLabel="Ya, batalkan" danger busy={busy}
        body="Scan di hitungan ini tidak dipakai. Status lokasi kembali seperti sebelum mulai." onConfirm={doVoid} onClose={() => setConfirm(null)}
        onScanInField={scan => setVoidReason(dropScan(scan))}>
        <input value={voidReason} onChange={e => setVoidReason(e.target.value)} maxLength={200} placeholder="Alasan (opsional)" aria-label="Alasan batal"
          className={`${FIELD_LG} mt-3 text-body`} />
      </ConfirmDialog>
    </>
  );
}

/** Semua hasil scan tercatat, jadi panelnya hijau / kuning; merah hanya kalau scan belum tersimpan */
function noteOf(v: Shown): ScanNote {
  const raw = 'raw' in v ? v.raw : v.serial_no;
  const lines = (...a: (string | false)[]) => [boxName(raw) !== raw && raw, ...a].filter(Boolean).join('\n');
  if ('raw' in v) return { type: 'error', mark: mark('Belum tersimpan', raw), msg: lines(v.reason) };
  return {
    type: RESULT_TONE[v.result] ?? 'warning', mark: mark(DCC_RESULT_LABEL[v.result], raw),
    msg: lines(
      (v.result === 'BEDA_LOKASI' || v.result === 'BEDA_WH') && `Menurut IB: ${v.ib_location_id}`,
      v.result === 'TAK_DIKENAL' && 'Tidak ada di IB aktif',
      !!v.dup_location_id && `Juga ter-scan di ${v.dup_location_id}`,
    ),
  };
}

function ItemList({ items, onRemove }: { items: DccCountItem[]; onRemove?: (sn: string) => void }) {
  return (
    <ul>
      {items.map(i => (
        <li key={i.serial_no} className="flex items-center gap-1 border-b border-line py-1.5">
          <div className="min-w-0 flex-1 text-note">
            <div className="font-mono font-bold [overflow-wrap:anywhere]">{i.serial_no}</div>
            <div className="flex flex-wrap items-center gap-x-3">
              <ResultBadge result={i.result} />
              <span className="text-mute">{[i.sku, i.ib_location_id && !i.in_baseline ? `IB: ${i.ib_location_id}` : '', i.dup_location_id ? `juga di ${i.dup_location_id}` : ''].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          {onRemove && <button type="button" onClick={() => onRemove(i.serial_no)} aria-label={`Hapus scan ${i.serial_no}`} className={ICON_BTN}><Trash2 size={20} aria-hidden /></button>}
        </li>
      ))}
    </ul>
  );
}
