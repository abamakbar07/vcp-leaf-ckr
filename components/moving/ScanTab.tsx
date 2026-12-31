'use client';
// Layar scan moving: scan / pilih lokasi tujuan sekali, lalu scan SN semua box yang ditaruh di sana.
// Scan yang beda dari plan menahan antrean sampai operator memilih Tetap simpan / Batal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { ApiError, api } from '@/lib/apiClient';
import { parseLocationCode } from '@/lib/locationCode';
import { parseHMSBarcode } from '@/lib/utils';
import { BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { StatusIcon } from '@/components/ui/status';
import { ConfirmDialog, DccCard, ScanLayout, StatusWord, fmtDateTime, fmtNum, type Notify } from '@/components/dcc/ui';
import {
  FLAG_LABEL, destProgress, isOffPlan, lineKey, scanMark,
  type MovingCheckResponse, type MovingDetail, type MovingLocation, type MovingPlanSn, type MovingScan, type MovingScanResponse,
} from '@/lib/moving';
import ScanStage, { LotStatus, type ScanIdle } from '@/components/scanner/ScanStage';
import { boxName, mark } from '@/components/scanner/scanMark';
import type { ScanNote } from '@/components/scanner/types';
import ScanBacklog, { useUnsentWarning, type FailedScan } from '@/components/scan/ScanBacklog';
import { useStrayScan } from '@/components/scan/scanKeys';
import { useScanQueue, type QueuedScan } from '@/components/scan/useScanQueue';
import { ActiveLocationBand, BAND_HEIGHT } from './ActiveLocation';
import { LocationBoxes, ScanRow, useLocationBoxes } from './LocationBoxes';
import { describeMovingScan, postMovingScan, type MovingScanCtx, type MovingScanOpt } from './postScan';
import { ScanWarning } from './ScanWarning';

/** Layar pendek: panel hasil mengecil supaya kolom scan di bawahnya tetap terlihat (20.25rem = bar atas + band + kolom scan) */
const SHORT_PANEL = { '--scan-panel-h': 'min(45svh, 100svh - 20.25rem)', '--scan-panel-min': '11rem' };

/** Isi panel hasil: jawaban server, atau scan yang gagal terkirim. resent = "sudah tercatat" dari kiriman ulang: box ini tersimpan, bukan scan dobel. */
type Shown = { res: MovingScanResponse; resent: boolean } | { raw: string; reason: string; rejected?: string };

interface Pending { scan: QueuedScan<MovingScanCtx>; move: boolean; res: MovingScanResponse }

export function ScanTab({ detail, rev, onDetail, onReload, notify, paused, onWaiting, failed, onFail, onRemoveFailed, actions }: {
  detail: MovingDetail;
  /** Naik setiap kali detail dimuat ulang dari server */
  rev: number; onDetail: React.Dispatch<React.SetStateAction<MovingDetail | null>>; onReload: () => Promise<void>; notify: Notify;
  /** Dialog halaman sedang terbuka */
  paused: boolean; onWaiting: (n: number) => void;
  /** Scan sesi ini yang belum tersimpan */
  failed: FailedScan<MovingScanCtx>[]; onFail: (f: Omit<FailedScan<MovingScanCtx>, 'id' | 'at'>) => void; onRemoveFailed: (id: string) => void;
  /** Tombol sesi (Muat ulang, Selesai) */
  actions?: React.ReactNode;
}) {
  const { job, lines } = detail;
  const isPlan = job.mode === 'PLAN';
  const bySn = isPlan && job.plan_level === 'SN';
  const [locations, setLocations] = useState<MovingLocation[] | null>(null);
  const [dest, setDest] = useState('');
  /** Sedang memilih lokasi lain. dest tetap lokasi yang lama sampai lokasi baru diterima. */
  const [picking, setPicking] = useState(false);
  const [unknownDest, setUnknownDest] = useState('');
  /** Scan yang ditolak sebelum dikirim (bukan lokasi, atau SN bukan 31 karakter); title = judul panel. Terpisah dari last: jawaban box sebelumnya tidak boleh menimpanya dengan panel hijau. */
  const [reject, setReject] = useState<{ raw: string; title: string; reason: string; seq: number } | null>(null);
  const refuse = (raw: string, title: string, reason: string) => {
    setReject(cur => ({ raw, title, reason, seq: (cur?.seq ?? 0) + 1 }));
    navigator.vibrate?.(400);
  };
  const [undoAsk, setUndoAsk] = useState<MovingScan | null>(null);
  const undoing = useRef(false);
  const boxes = useLocationBoxes(job.id, dest, rev);
  const { add: addBox, clearSearch } = boxes;
  const [last, setLast] = useState<(Shown & { seq: number }) | null>(null);
  const show = useCallback((v: Shown) => setLast(cur => ({ ...v, seq: (cur?.seq ?? 0) + 1 })), []);
  const [pending, setPending] = useState<Pending | null>(null);
  const [cut, setCut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wave, setWave] = useState('');
  const [checking, setChecking] = useState(false);
  const [sns, setSns] = useState<MovingPlanSn[]>([]);
  const [checked, setChecked] = useState<MovingCheckResponse | null>(null);
  // Satu kolom untuk label lokasi, SN, dan cek SN; artinya mengikuti langkah yang sedang tampil
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ locations: MovingLocation[] }>('/api/moving/locations').then(r => setLocations(r.locations)).catch(e => notify((e as Error).message, 'error'));
  }, [notify]);

  // detail.recent berubah tiap scan, jadi daftar SN dimuat ulang hanya saat sesi / versi berganti atau setelah pindah / batal scan
  const loadSns = useCallback(async () => {
    if (!bySn) return;
    try { setSns((await api<{ sns: MovingPlanSn[] }>(`/api/moving/jobs/${job.id}/plan`)).sns); }
    catch (e) { notify((e as Error).message, 'error'); }
  }, [bySn, job.id, notify]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadSns(); }, [loadSns, job.version]);

  useEffect(() => {
    if (pending || undoAsk) return;
    inputRef.current?.focus();
  }, [checking, dest, last, pending, picking, reject, undoAsk]);

  // Dibuka dari tengah daftar moving: mulai dari atas
  useEffect(() => { window.scrollTo(0, 0); }, []);
  // Peringatan bisa muncul di tengah scan box berikutnya: potongan SN jangan tersisa di kolom dan menempel ke scan lain
  useEffect(() => {
    if (!pending) return;
    const el = inputRef.current;
    setCut(!!el?.value);
    if (el) el.value = '';
  }, [pending]);

  const known = useMemo(() => new Set((locations ?? []).filter(l => l.active).map(l => l.location_id)), [locations]);
  const active = useMemo(() => lines.filter(l => !l.removed), [lines]);
  const waves = useMemo(() => [...new Set(active.map(l => l.wave))].sort((a, b) => a - b), [active]);
  const planDests = useMemo(() => destProgress(lines, Number(wave) || undefined), [lines, wave]);
  const destLines = useMemo(() => active.filter(l => l.dest_location === dest), [active, dest]);
  const bySource = useMemo(() => {
    const m = new Map<string, typeof active>();
    active.filter(l => l.done < l.qty && (!wave || l.wave === Number(wave))).forEach(l => {
      const k = l.source_location ?? 'Lokasi mana saja';
      m.set(k, [...(m.get(k) ?? []), l]);
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [active, wave]);

  const snsOf = useMemo(() => {
    const m = new Map<string, string[]>();
    sns.filter(s => !s.moved).forEach(s => { const a = m.get(s.line_key); if (a) a.push(s.serial_no); else m.set(s.line_key, [s.serial_no]); });
    return m;
  }, [sns]);

  const locating = !dest || picking;
  const chooseDest = (v: string) => { if (v !== dest) clearSearch(); setDest(v); setPicking(false); setUnknownDest(''); setReject(null); setLast(null); };
  const togglePicking = () => { setPicking(p => !p); setUnknownDest(''); setReject(null); setLast(null); };

  const submitDest = (raw: string) => {
    if (!raw.trim()) return;
    const { code: v, error } = parseLocationCode(raw);
    if (error) {
      setUnknownDest('');
      refuse(v, 'Lokasi ditolak', error);
      return;
    }
    setReject(null);
    if (locations && !known.has(v)) { setUnknownDest(v); return; }
    chooseDest(v);
  };

  const apply = useCallback((r: MovingScanResponse, moved: boolean) => {
    show({ res: r, resent: false });
    if (moved) { void onReload(); return; }
    const b = r.box;
    setSns(a => a.map(s => (s.serial_no === b.serial_no ? { ...s, moved: true } : s)));
    const row: MovingScan = {
      id: r.id!, serial_no: b.serial_no, sku: b.sku, sku_desc: b.sku_desc, lotnum: null, source_location: b.source_location, dest_location: b.dest_location!,
      plan_dest_location: b.plan_dest, previous_dest: null, plan_version: null, flags: b.flags, note: null, scanned_at: new Date().toISOString(), scanned_by: null,
    };
    addBox(row, b.fill);
    onDetail(d => d && d.job.id === job.id ? ({
      ...d,
      job: { ...d.job, scanned: d.job.scanned + 1, off_plan: d.job.off_plan + (isOffPlan(b.flags) ? 1 : 0), to_check: d.job.to_check + (b.flags.length && !isOffPlan(b.flags) ? 1 : 0) },
      lines: b.line_key ? d.lines.map(l => (!l.removed && lineKey(l) === b.line_key ? { ...l, done: l.done + 1 } : l)) : d.lines,
      recent: [row, ...d.recent].slice(0, 30),
      flagged: b.flags.length ? [row, ...d.flagged] : d.flagged,
    }) : d);
  }, [addBox, job.id, onDetail, onReload, show]);

  const fail = (s: QueuedScan<MovingScanCtx>, reason: string) => onFail({ raw: s.raw, label: s.raw, ctx: s.ctx, reason });

  /** true = selesai (tersimpan atau tercatat gagal), false = menunggu keputusan operator */
  const send = async (s: QueuedScan<MovingScanCtx>, opt: MovingScanOpt = {}): Promise<boolean> => {
    try {
      const { res: r, already } = await postMovingScan(s.ctx, s.raw, !!s.failedId || !!opt.confirm || !!opt.move, opt);
      if (r.status === 'SAVED' || already) {
        if (s.failedId) onRemoveFailed(s.failedId);
        if (already) { show({ res: r, resent: true }); void onReload(); void loadSns(); } else apply(r, !!opt.move);
        return true;
      }
      navigator.vibrate?.(200);
      if (r.status === 'DUPLICATE' && r.previous_dest === s.ctx.dest) { show({ res: r, resent: false }); return true; }
      setPending({ scan: s, move: !!opt.move, res: r });
      return false;
    } catch (e) {
      show({ raw: s.raw, reason: (e as Error).message }); // panel hijau box sebelumnya jangan tersisa di atas box yang gagal
      fail(s, (e as Error).message);
      navigator.vibrate?.(400);
      return true;
    }
  };
  const { waiting, push, next } = useScanQueue<MovingScanCtx>(s => send(s), s => fail(s, 'Belum dikirim atau belum dikonfirmasi.'));
  useUnsentWarning(waiting);
  useEffect(() => { onWaiting(waiting); return () => onWaiting(0); }, [waiting, onWaiting]);

  const submitSn = (raw: string) => {
    const v = raw.trim().toUpperCase();
    if (!v) return;
    // label lokasi yang di-scan di kolom SN = pindah ke lokasi tujuan itu
    if (known.has(v)) { chooseDest(v); return; }
    // aturan yang sama dengan Scanner: SN harus 31 karakter. Yang ditolak tidak masuk antrean.
    const parsed = parseHMSBarcode(v);
    if (!parsed.isValid) { refuse(v, 'Box ditolak', parsed.message); return; }
    setReject(null);
    push({ raw: v, ctx: { jobId: job.id, job: job.name, dest } });
  };

  const decide = async (keep: boolean, note: string) => {
    if (!pending) return;
    const p = pending;
    if (!keep) {
      if (p.scan.failedId) onRemoveFailed(p.scan.failedId); // operator memilih tidak menyimpan box ini
      setPending(null); next(); return;
    }
    setBusy(true);
    // Memindahkan SN bisa memunculkan peringatan untuk lokasi baru, jadi konfirmasi peringatan tetap langkah terpisah
    const done = await send(p.scan, p.res.status === 'DUPLICATE' ? { move: true } : { confirm: true, move: p.move, note });
    setBusy(false);
    if (done) { setPending(null); next(); }
  };

  const undo = async () => {
    const s = undoAsk;
    if (!s || undoing.current) return; // ketukan kedua sebelum tombolnya sempat mati
    undoing.current = true;
    setBusy(true);
    try {
      await api(`/api/moving/jobs/${job.id}/scans?scan=${s.id}`, { method: 'DELETE' });
      notify(`Scan ${s.serial_no} dibatalkan.`);
      setLast(null);
      await Promise.all([onReload(), loadSns()]);
    } catch (e) {
      notify((e as Error).message, 'error');
      if (e instanceof ApiError && e.kind === 'http') await onReload(); // mis. sudah dibatalkan operator lain
    } finally { undoing.current = false; setBusy(false); setUndoAsk(null); }
  };

  const check = async (raw: string) => {
    const v = raw.trim().toUpperCase();
    if (!v) return;
    const parsed = parseHMSBarcode(v);
    if (!parsed.isValid) { setChecked(null); notify(parsed.message, 'error'); return; }
    setBusy(true);
    try { setChecked(await api<MovingCheckResponse>(`/api/moving/jobs/${job.id}/check?sn=${encodeURIComponent(v)}`)); }
    catch (e) { setChecked(null); notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const onRaw = (raw: string) => { if (checking) void check(raw); else if (locating) submitDest(raw); else submitSn(raw); };
  useStrayScan(!pending && !paused && !undoAsk, onRaw);
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = e.currentTarget.value;
    e.currentTarget.value = '';
    onRaw(v);
  };

  const destQty = destLines.reduce((s, l) => s + l.qty, 0);
  const destDone = destLines.reduce((s, l) => s + Math.min(l.done, l.qty), 0);
  const complete = destLines.length > 0 && destLines.every(l => l.done >= l.qty);
  const idle: ScanIdle = locating ? { note: dest ? 'Scan label lokasi baru' : 'Scan label lokasi tujuan' }
    : !isPlan ? { note: job.scanned ? `Scan SN box. ${fmtNum(job.scanned)} box sudah di-scan.` : 'Scan SN box' }
    : !destLines.length ? { note: 'Lokasi ini tidak ada di plan. Scan SN box.' }
    : { left: destQty - destDone, unit: 'box lagi', note: `${fmtNum(destDone)} dari ${fmtNum(destQty)} box plan ke lokasi ini`, pct: destQty ? (destDone / destQty) * 100 : 100 };
  const result = useMemo(() => {
    if (reject) return { seq: -reject.seq, items: [noteOf({ raw: reject.raw, reason: reject.reason, rejected: reject.title }, job.mode)] };
    return last && { seq: last.seq, items: [noteOf(last, job.mode)] };
  }, [last, reject, job.mode]);
  const [label, placeholder] = checking ? ['SN yang dicek', 'Scan SN untuk dicek'] : locating ? ['Scan label lokasi tujuan', 'Scan lokasi...'] : ['Scan SN box, atau label lokasi untuk pindah lokasi', 'Siap scan...'];
  const stop = () => { setChecking(false); setChecked(null); };

  // Lokasi aktif di daftar: tanda di teksnya, karena gaya <option> tidak tampil di pemilih bawaan Android
  const optionText = (l: string, rest = '') => `${l === dest ? '▶ ' : ''}${l}${rest}${l === dest ? ' · AKTIF' : ''}`;

  const stage = (
    <div className="contents" style={{ '--mv-top': 'var(--app-header-h)', '--mv-band': BAND_HEIGHT, ...SHORT_PANEL } as React.CSSProperties}>
      {checking ? (
        <div className="flex min-h-12 items-center gap-2 bg-ink pl-3 text-page">
          <Search size={20} aria-hidden className="shrink-0" /><strong className="min-w-0 flex-1 text-note">Cek tujuan box. Scan TIDAK disimpan.</strong>
          <button type="button" onClick={stop} className="inline-flex min-h-12 items-center gap-1 px-3 text-note font-bold underline underline-offset-4 -outline-offset-4">Selesai cek</button>
        </div>
      ) : <ActiveLocationBand code={dest} fill={boxes.data?.fill} count={boxes.data?.total ?? 0} complete={complete} picking={picking} onToggle={togglePicking} />}
      {checking && <div className="min-h-[45svh] bg-soft p-4">{checked ? <CheckResult r={checked} bySn={bySn} /> : <p className="grid min-h-[38svh] place-items-center text-center text-title font-bold">Scan SN box yang mau dicek</p>}</div>}
      {!checking && unknownDest && (
        <div role="alert" className="flex min-h-[var(--scan-panel-h)] flex-col justify-center gap-4 bg-warn p-4 text-on-gold">
          <p className="flex items-center gap-3 text-title font-extrabold"><StatusIcon tone="warning" size={48} /><span className="min-w-0 [overflow-wrap:anywhere]">{unknownDest}</span></p>
          <p className="text-body font-semibold">Tidak ada di master lokasi atau tidak aktif. Scan label lokasi lain, atau:</p>
          <button type="button" onClick={() => chooseDest(unknownDest)} className="min-h-act border-2 border-on-gold px-3 text-body font-extrabold">Tetap pakai lokasi ini</button>
        </div>
      )}
      <div className="contents" style={checking ? undefined : { '--app-header-h': 'calc(var(--mv-top) + var(--mv-band))' } as React.CSSProperties}>
      <ScanStage result={checking || unknownDest ? null : result} onClear={() => { setLast(null); setReject(null); }} idle={idle} showPanel={!checking && !unknownDest}
        inputRef={inputRef} onKeyDown={onKeyDown} placeholder={placeholder} label={label}
        backlog={<ScanBacklog waiting={waiting} failed={failed} onRetry={f => push({ raw: f.raw, ctx: f.ctx, failedId: f.id })} onRemove={onRemoveFailed} describe={describeMovingScan} />} />
      </div>
      <div className="space-y-3 px-3 pt-3 sm:px-4">
        {locating && !checking && (
          <div>
            <label htmlFor="mv-dest-list" className={FIELD_LABEL}>atau pilih dari daftar</label>
            <select id="mv-dest-list" value={dest} onChange={e => { if (e.target.value) chooseDest(e.target.value); }} className={`${FIELD} min-h-12 text-body`}>
              <option value="">Pilih lokasi...</option>
              {dest && !known.has(dest) && !planDests.some(d => d.dest === dest) && <option value={dest}>{optionText(dest)}</option>}
              {([['Belum selesai', false], ['Selesai', true]] as const).map(([title, done]) => {
                const list = planDests.filter(d => d.complete === done);
                return list.length > 0 && <optgroup key={title} label={title}>{list.map(d => <option key={d.dest} value={d.dest}>{optionText(d.dest, ` (${d.done}/${d.qty})`)}</option>)}</optgroup>;
              })}
              <optgroup label="Semua lokasi">{[...known].filter(l => !planDests.some(d => d.dest === l)).map(l => <option key={l} value={l}>{optionText(l)}</option>)}</optgroup>
            </select>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto whitespace-nowrap tabular-nums"><strong className="text-title font-extrabold">{fmtNum(job.scanned)}</strong>{isPlan ? ` / ${fmtNum(job.plan_qty)}` : ''} box</p>
          {isPlan && !checking && <button type="button" onClick={() => setChecking(true)} className={BTN_SECONDARY}><Search size={18} aria-hidden /> Cek tujuan box</button>}
          {actions}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <ScanLayout stage={stage}>
        {isPlan && dest && destLines.length > 0 && (
          <DccCard title="Plan ke lokasi ini">
            <ul>
              {destLines.map(l => (
                <li key={lineKey(l)} className="flex items-center justify-between gap-3 border-b border-line py-2">
                  <span className="min-w-0"><strong className="text-body">{l.sku}</strong> <span className="block text-note text-mute">dari {l.source_location ?? 'lokasi mana saja'}</span></span>
                  <span className="flex shrink-0 items-center gap-3 text-body font-bold tabular-nums">{l.done}/{l.qty} <LotStatus tone={l.done >= l.qty ? 'done' : l.done > 0 ? 'part' : 'open'}>{l.done >= l.qty ? 'Selesai' : l.done > 0 ? 'Sebagian' : 'Belum'}</LotStatus></span>
                </li>
              ))}
            </ul>
          </DccCard>
        )}
        {dest && <LocationBoxes boxes={boxes} mode={job.mode} disabled={busy || waiting > 0} onUndo={setUndoAsk} />}
        {isPlan && (
          <DccCard title="Box yang belum dipindah" actions={waves.length > 1 && (
            <select aria-label="Pilih wave" value={wave} onChange={e => setWave(e.target.value)} className={`${FIELD} !w-auto`}>
              <option value="">Semua wave</option>{waves.map(w => <option key={w} value={w}>Wave {w}</option>)}
            </select>
          )}>
            {bySource.length === 0 ? <StatusWord tone="success">Semua box di pilihan ini sudah dipindah.</StatusWord> : (
              <div className="max-h-[60vh] overflow-y-auto">
                {bySource.map(([src, a]) => (
                  <details key={src} className="border-b border-line">
                    <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 -outline-offset-4">
                      <b className="min-w-0 text-body [overflow-wrap:anywhere]">{src}</b><span className="shrink-0 text-note tabular-nums text-mute">sisa {fmtNum(a.reduce((s, l) => s + l.qty - l.done, 0))} box</span>
                    </summary>
                    <ul className="mb-2 border-l-4 border-line pl-3">
                      {a.map(l => (
                        <li key={lineKey(l)} className="py-1.5 text-note">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0"><b>{l.sku}</b> ke {l.dest_location}</span>
                            <span className="shrink-0 font-bold tabular-nums">{l.done}/{l.qty}</span>
                          </div>
                          {bySn && <ul className="mt-1 font-mono text-mute [overflow-wrap:anywhere]">{(snsOf.get(lineKey(l)) ?? []).map(n => <li key={n} className="py-0.5">{n}</li>)}</ul>}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            )}
          </DccCard>
        )}
        <DccCard title="Scan terakhir">
          {detail.recent.length === 0 ? <p className="text-note text-mute">Belum ada scan.</p> : (
            <ul className="max-h-[60vh] overflow-y-auto">
              {detail.recent.map(s => <ScanRow key={s.id} s={s} mode={job.mode} disabled={busy || waiting > 0} showDest onUndo={setUndoAsk} />)}
            </ul>
          )}
        </DccCard>
      </ScanLayout>

      {pending && <ScanWarning key={`${pending.scan.raw}-${pending.res.status}`} res={pending.res} dest={pending.scan.ctx.dest} active={dest} busy={busy} cut={cut} onDecide={decide} />}
      <ConfirmDialog open={!!undoAsk} title="Batalkan scan ini?" confirmLabel="Ya, batalkan" danger busy={busy} onConfirm={() => void undo()} onClose={() => { if (!undoing.current) setUndoAsk(null); }}
        body={undoAsk && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 [&_dd]:font-bold [&_dt]:text-mute">
            <dt>SN</dt><dd className="font-mono [overflow-wrap:anywhere]">{undoAsk.serial_no}</dd>
            <dt>SKU</dt><dd>{undoAsk.sku ?? 'Tidak diketahui'}</dd>
            <dt>Lokasi</dt><dd>{undoAsk.dest_location}</dd>
          </dl>
        )} />
    </>
  );
}

/** Barcode lengkap, kalau judul panel memakai nama box singkat */
const sn = (raw: string) => (boxName(raw) === raw ? '' : `${raw}\n`);

/** Isi panel hasil. Box yang tersimpan tapi bertanda = kuning: sudah tercatat, tapi perlu perhatian. */
function noteOf(v: Shown, mode: 'PLAN' | 'MANUAL'): ScanNote {
  if (!('res' in v)) return v.rejected ? { type: 'error', mark: mark(v.rejected, v.raw), msg: v.reason } : { type: 'error', mark: mark('Belum tersimpan', v.raw), msg: `${sn(v.raw)}${v.reason}` };
  const b = v.res.box;
  const lines = (...a: (string | false)[]) => a.filter(Boolean).join('\n');
  if (v.res.status === 'DUPLICATE') {
    return { type: v.resent ? 'success' : 'warning', mark: mark(v.resent ? 'Tersimpan' : 'Sudah di-scan', b.serial_no), msg: `${sn(b.serial_no)}${v.resent ? 'Sudah tersimpan di lokasi ini' : 'Sudah di-scan di lokasi ini'}` };
  }
  return {
    type: b.flags.length ? 'warning' : 'success', mark: mark('Tersimpan', b.serial_no),
    msg: lines(
      b.flags.length > 0 && `${scanMark(mode, b.flags)}: ${b.flags.map(f => FLAG_LABEL[f]).join(', ')}`,
      sn(b.serial_no).trim(),
      `${b.sku ?? 'SKU tidak diketahui'}${b.source_location ? ` · dari ${b.source_location}` : ''}${b.line_qty ? ` · ${(b.line_done ?? 0) + 1} dari ${b.line_qty} box` : ''}`,
      b.fill === null && 'Isi lokasi tidak bisa dicek (tidak ada di IB terbaru)',
    ),
  };
}

function CheckResult({ r, bySn }: { r: MovingCheckResponse; bySn: boolean }) {
  const b = r.box;
  const full = b.dests.length > 0 && b.dests.every(d => d.done >= d.qty);
  const suggested = full ? -1 : b.dests.findIndex(d => d.done < d.qty);
  return (
    <div role="status" aria-live="polite">
      <p className="font-mono text-body font-bold [overflow-wrap:anywhere]">{b.serial_no}</p>
      <p className="text-note text-mute">{b.known ? `${b.sku} · ${b.source_location ?? '-'}` : 'SN tidak ada di IB'}</p>
      {r.scan && <StatusWord tone="success" className="mt-2 !text-body">Sudah dipindah ke {r.scan.dest_location}, {fmtDateTime(r.scan.scanned_at)}{r.scan.scanned_by ? ` oleh ${r.scan.scanned_by}` : ''}</StatusWord>}
      {(b.known || bySn) && b.dests.length === 0 && <StatusWord tone="error" className="mt-3 !text-lead">{bySn ? 'SN' : 'SKU'} ini tidak ada di plan</StatusWord>}
      {full && !bySn && <StatusWord tone="warning" className="mt-3 !text-lead">Qty plan sudah penuh</StatusWord>}
      {b.dests.map((d, i) => (
        <div key={`${d.dest}-${d.source ?? ''}`} className="mt-3 border-t border-line pt-2">
          <p className="text-title font-extrabold [overflow-wrap:anywhere]">{d.dest}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-note text-mute">
            {!bySn && i === suggested && <StatusWord tone="success">Disarankan</StatusWord>}
            <span>{bySn ? '' : `sisa ${Math.max(0, d.qty - d.done)} dari ${d.qty} box · `}wave {d.wave}{d.source && d.source !== b.source_location ? ` · plan dari ${d.source}` : ''}</span>
          </p>
        </div>
      ))}
    </div>
  );
}
