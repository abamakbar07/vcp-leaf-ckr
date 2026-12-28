'use client';
// Layar scan moving: scan / pilih lokasi tujuan sekali, lalu scan SN semua box yang ditaruh di sana.
// Scan yang beda dari plan menahan antrean sampai operator memilih Tetap simpan / Batal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Undo2 } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { BTN_SECONDARY, FIELD, FIELD_LABEL, FIELD_LG } from '@/components/ui/styles';
import { DccCard, fmtDateTime, fmtNum, type Notify } from '@/components/dcc/ui';
import {
  LOCATION_CAPACITY, isOffPlan, lineKey, scanMark,
  type MovingCheckResponse, type MovingDetail, type MovingLocation, type MovingPlanSn, type MovingScan, type MovingScanResponse,
} from '@/lib/moving';
import ScanBacklog, { useUnsentWarning, type FailedScan } from '@/components/scan/ScanBacklog';
import { useStrayScan } from '@/components/scan/scanKeys';
import { useScanQueue, type QueuedScan } from '@/components/scan/useScanQueue';
import { MarkBadge } from './MarkBadge';
import { describeMovingScan, postMovingScan, type MovingScanCtx, type MovingScanOpt } from './postScan';
import { ScanWarning } from './ScanWarning';

interface Pending { scan: QueuedScan<MovingScanCtx>; move: boolean; res: MovingScanResponse }

export function ScanTab({ detail, onDetail, onReload, notify, paused, onWaiting, failed, onFail, onRemoveFailed }: {
  detail: MovingDetail; onDetail: React.Dispatch<React.SetStateAction<MovingDetail | null>>; onReload: () => Promise<void>; notify: Notify;
  /** Dialog halaman sedang terbuka */
  paused: boolean; onWaiting: (n: number) => void;
  /** Scan sesi ini yang belum tersimpan */
  failed: FailedScan<MovingScanCtx>[]; onFail: (f: Omit<FailedScan<MovingScanCtx>, 'id' | 'at'>) => void; onRemoveFailed: (id: string) => void;
}) {
  const { job, lines } = detail;
  const isPlan = job.mode === 'PLAN';
  const bySn = isPlan && job.plan_level === 'SN';
  const [locations, setLocations] = useState<MovingLocation[] | null>(null);
  const [dest, setDest] = useState('');
  const [destInput, setDestInput] = useState('');
  const [unknownDest, setUnknownDest] = useState('');
  const [sn, setSn] = useState('');
  const [last, setLast] = useState<MovingScanResponse | null>(null);
  // Jawaban "sudah tercatat" dari kiriman ulang: box ini tersimpan, bukan scan dobel
  const [resent, setResent] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [cut, setCut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wave, setWave] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkInput, setCheckInput] = useState('');
  const [sns, setSns] = useState<MovingPlanSn[]>([]);
  const [checked, setChecked] = useState<MovingCheckResponse | null>(null);
  const destRef = useRef<HTMLInputElement>(null);
  const snRef = useRef<HTMLInputElement>(null);
  const checkRef = useRef<HTMLInputElement>(null);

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
    if (pending) return;
    (checking ? checkRef : dest ? snRef : destRef).current?.focus();
  }, [checking, dest, last, pending]);

  // Peringatan bisa muncul di tengah scan box berikutnya: potongan SN jangan tersisa di kolom dan menempel ke scan lain
  useEffect(() => {
    if (!pending) return;
    setCut(!!snRef.current?.value);
    setSn('');
  }, [pending]);

  const known = useMemo(() => new Set((locations ?? []).filter(l => l.active).map(l => l.location_id)), [locations]);
  const active = useMemo(() => lines.filter(l => !l.removed), [lines]);
  const waves = useMemo(() => [...new Set(active.map(l => l.wave))].sort((a, b) => a - b), [active]);
  const planDests = useMemo(() => [...new Set(active.filter(l => l.done < l.qty && (!wave || l.wave === Number(wave))).map(l => l.dest_location))].sort(), [active, wave]);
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

  const chooseDest = (v: string) => { setDest(v); setDestInput(''); setUnknownDest(''); setLast(null); };

  const submitDest = (raw: string) => {
    const v = raw.trim().toUpperCase();
    if (!v) return;
    if (locations && !known.has(v)) { setUnknownDest(v); setDestInput(''); return; }
    chooseDest(v);
  };

  const apply = useCallback((r: MovingScanResponse, moved: boolean) => {
    setLast(r);
    setResent(false);
    if (moved) { void onReload(); return; }
    const b = r.box;
    setSns(a => a.map(s => (s.serial_no === b.serial_no ? { ...s, moved: true } : s)));
    const row: MovingScan = {
      id: r.id!, serial_no: b.serial_no, sku: b.sku, sku_desc: b.sku_desc, lotnum: null, source_location: b.source_location, dest_location: b.dest_location!,
      plan_dest_location: b.plan_dest, previous_dest: null, plan_version: null, flags: b.flags, note: null, scanned_at: new Date().toISOString(), scanned_by: null,
    };
    onDetail(d => d && d.job.id === job.id ? ({
      ...d,
      job: { ...d.job, scanned: d.job.scanned + 1, off_plan: d.job.off_plan + (isOffPlan(b.flags) ? 1 : 0), to_check: d.job.to_check + (b.flags.length && !isOffPlan(b.flags) ? 1 : 0) },
      lines: b.line_key ? d.lines.map(l => (!l.removed && lineKey(l) === b.line_key ? { ...l, done: l.done + 1 } : l)) : d.lines,
      recent: [row, ...d.recent].slice(0, 30),
      flagged: b.flags.length ? [row, ...d.flagged] : d.flagged,
    }) : d);
  }, [job.id, onDetail, onReload]);

  const fail = (s: QueuedScan<MovingScanCtx>, reason: string) => onFail({ raw: s.raw, label: s.raw, ctx: s.ctx, reason });

  /** true = selesai (tersimpan atau tercatat gagal), false = menunggu keputusan operator */
  const send = async (s: QueuedScan<MovingScanCtx>, opt: MovingScanOpt = {}): Promise<boolean> => {
    try {
      const { res: r, already } = await postMovingScan(s.ctx, s.raw, !!s.failedId || !!opt.confirm || !!opt.move, opt);
      if (r.status === 'SAVED' || already) {
        if (s.failedId) onRemoveFailed(s.failedId);
        if (already) { setLast(r); setResent(true); void onReload(); void loadSns(); } else apply(r, !!opt.move);
        return true;
      }
      navigator.vibrate?.(200);
      if (r.status === 'DUPLICATE' && r.previous_dest === s.ctx.dest) { setLast(r); setResent(false); return true; }
      setPending({ scan: s, move: !!opt.move, res: r });
      return false;
    } catch (e) {
      setLast(null); // panel hijau box sebelumnya jangan tersisa di atas box yang gagal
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
    setSn('');
    if (!v) return;
    // label lokasi yang di-scan di kolom SN = pindah ke lokasi tujuan itu
    if (known.has(v)) { chooseDest(v); return; }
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

  const undo = async (s: MovingScan) => {
    setBusy(true);
    try {
      await api(`/api/moving/jobs/${job.id}/scans?scan=${s.id}`, { method: 'DELETE' });
      notify(`Scan ${s.serial_no} dibatalkan.`);
      setLast(null);
      await Promise.all([onReload(), loadSns()]);
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const check = async (raw: string) => {
    const v = raw.trim().toUpperCase();
    setCheckInput('');
    if (!v) return;
    setBusy(true);
    try { setChecked(await api<MovingCheckResponse>(`/api/moving/jobs/${job.id}/check?sn=${encodeURIComponent(v)}`)); }
    catch (e) { setChecked(null); notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  useStrayScan(!pending && !paused, raw => { if (checking) void check(raw); else if (dest) submitSn(raw); else submitDest(raw); });

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <ScanBacklog waiting={waiting} failed={failed} onRetry={f => push({ raw: f.raw, ctx: f.ctx, failedId: f.id })} onRemove={onRemoveFailed} describe={describeMovingScan} />
        <DccCard title="1. Lokasi tujuan" actions={dest && <button type="button" onClick={() => chooseDest('')} className={BTN_SECONDARY}>Ganti lokasi</button>}>
          {dest ? (
            <>
              <div className="break-all text-xl font-extrabold text-gray-900">{dest}</div>
              {last?.box.fill != null && last.box.dest_location === dest && <div className="text-xs text-gray-500">Isi lokasi sekarang {fmtNum(last.box.fill)} dari {LOCATION_CAPACITY} box</div>}
              {isPlan && (destLines.length === 0
                ? <p className="mt-1 text-xs font-bold text-amber-700">Lokasi ini tidak ada di plan.</p>
                : (
                  <ul className="mt-2 max-h-40 divide-y divide-gray-100 overflow-y-auto text-xs">
                    {destLines.map(l => (
                      <li key={lineKey(l)} className="flex items-center justify-between gap-2 py-1">
                        <span className="min-w-0"><b>{l.sku}</b> <span className="text-gray-500">dari {l.source_location ?? 'lokasi mana saja'}</span></span>
                        <span className={`shrink-0 font-bold tabular-nums ${l.done >= l.qty ? 'text-green-700' : 'text-gray-900'}`}>{l.done}/{l.qty}</span>
                      </li>
                    ))}
                  </ul>
                ))}
            </>
          ) : (
            <>
              <form onSubmit={e => { e.preventDefault(); submitDest(destInput); }}>
                <label htmlFor="mv-dest" className={FIELD_LABEL}>Scan label lokasi</label>
                <input id="mv-dest" ref={destRef} value={destInput} onChange={e => setDestInput(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                  placeholder="mis. KR04-HMS-A001-01" className={`${FIELD_LG} font-mono text-base`} />
              </form>
              <label htmlFor="mv-dest-list" className={`${FIELD_LABEL} mt-2`}>atau pilih dari daftar</label>
              <select id="mv-dest-list" value="" onChange={e => chooseDest(e.target.value)} className={FIELD}>
                <option value="">Pilih lokasi...</option>
                {planDests.length > 0 && <optgroup label="Tujuan di plan">{planDests.map(l => <option key={l} value={l}>{l}</option>)}</optgroup>}
                <optgroup label="Semua lokasi">{[...known].map(l => <option key={l} value={l}>{l}</option>)}</optgroup>
              </select>
              {unknownDest && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800" role="alert">
                  <b className="break-all">{unknownDest}</b> tidak ada di master lokasi atau tidak aktif.
                  <button type="button" onClick={() => chooseDest(unknownDest)} className={`${BTN_SECONDARY} mt-2 w-full`}>Tetap pakai lokasi ini</button>
                </div>
              )}
            </>
          )}
        </DccCard>

        {dest && (
          <DccCard title="2. Scan serial number" actions={<span className="text-xs font-bold tabular-nums text-gray-500">{fmtNum(job.scanned)}{isPlan ? ` / ${fmtNum(job.plan_qty)}` : ''} box</span>}>
            {last && <LastResult r={last} mode={job.mode} resent={resent} />}
            <form onSubmit={e => { e.preventDefault(); submitSn(sn); }}>
              <label htmlFor="mv-sn" className={FIELD_LABEL}>Scan SN box, atau label lokasi untuk pindah lokasi</label>
              <input id="mv-sn" ref={snRef} value={sn} onChange={e => setSn(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                placeholder="Scan SN berikutnya..." className={`${FIELD_LG} min-h-12 font-mono text-base`} />
            </form>
          </DccCard>
        )}

        {isPlan && (
          <DccCard title="Cek SN" actions={<button type="button" onClick={() => { setChecking(c => !c); setChecked(null); }} className={BTN_SECONDARY}><Search size={14} aria-hidden /> {checking ? 'Tutup' : 'Cek tujuan box'}</button>}>
            {!checking ? <p className="text-xs text-gray-500">Lihat tujuan box menurut plan tanpa menyimpan scan.</p> : (
              <>
                <form onSubmit={e => { e.preventDefault(); void check(checkInput); }}>
                  <input ref={checkRef} value={checkInput} onChange={e => setCheckInput(e.target.value)} aria-label="SN yang dicek" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                    placeholder="Scan SN untuk dicek..." className={`${FIELD_LG} font-mono text-base`} />
                </form>
                {checked && <CheckResult r={checked} bySn={bySn} />}
              </>
            )}
          </DccCard>
        )}
      </div>

      <div className="min-w-0 space-y-3">
        {isPlan && (
          <DccCard title="Box yang belum dipindah" actions={waves.length > 1 && (
            <select aria-label="Pilih wave" value={wave} onChange={e => setWave(e.target.value)} className="min-h-10 rounded-md border border-gray-300 bg-white px-2 text-sm font-semibold">
              <option value="">Semua wave</option>{waves.map(w => <option key={w} value={w}>Wave {w}</option>)}
            </select>
          )}>
            {bySource.length === 0 ? <p className="text-xs font-bold text-green-700">Semua box di pilihan ini sudah dipindah.</p> : (
              <div className="max-h-[55vh] overflow-y-auto">
                {bySource.map(([src, a]) => (
                  <details key={src} className="border-t border-gray-100 first:border-t-0">
                    <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs">
                      <b className="font-mono">{src}</b><span className="tabular-nums text-gray-500">sisa {fmtNum(a.reduce((s, l) => s + l.qty - l.done, 0))} box</span>
                    </summary>
                    <ul className="mb-2 divide-y divide-gray-100 text-xs">
                      {a.map(l => (
                        <li key={lineKey(l)} className="py-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0"><b>{l.sku}</b> ke <span className="font-mono">{l.dest_location}</span></span>
                            <span className="shrink-0 tabular-nums">{l.done}/{l.qty}</span>
                          </div>
                          {bySn && <ul className="mt-1 break-all font-mono text-gray-600">{(snsOf.get(lineKey(l)) ?? []).map(n => <li key={n} className="py-0.5">{n}</li>)}</ul>}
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
          {detail.recent.length === 0 ? <p className="text-xs text-gray-500">Belum ada scan.</p> : (
            <ul className="max-h-[55vh] divide-y divide-gray-100 overflow-y-auto text-xs">
              {detail.recent.map(s => (
                <li key={s.id} className="flex items-center gap-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="break-all font-mono">{s.serial_no}</div>
                    <div className="text-[11px] text-gray-500">{s.sku ?? 'SKU tidak diketahui'} · ke {s.dest_location} · {fmtDateTime(s.scanned_at)}{s.scanned_by ? ` · ${s.scanned_by}` : ''}</div>
                  </div>
                  <MarkBadge mode={job.mode} flags={s.flags} />
                  <button type="button" disabled={busy || waiting > 0} onClick={() => void undo(s)} aria-label={`Batalkan scan ${s.serial_no}`} title="Batalkan scan"
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"><Undo2 size={15} aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
        </DccCard>
      </div>

      {pending && <ScanWarning key={`${pending.scan.raw}-${pending.res.status}`} res={pending.res} dest={pending.scan.ctx.dest} busy={busy} cut={cut} onDecide={decide} />}
    </div>
  );
}

function LastResult({ r, mode, resent }: { r: MovingScanResponse; mode: 'PLAN' | 'MANUAL'; resent: boolean }) {
  const b = r.box;
  const dup = r.status === 'DUPLICATE';
  const cls = dup && !resent ? 'bg-amber-300 text-gray-900' : isOffPlan(b.flags) ? 'bg-red-600 text-white' : b.flags.length ? 'bg-amber-300 text-gray-900' : 'bg-green-600 text-white';
  return (
    <div className={`mb-3 rounded-lg p-3 text-sm ${cls}`} role="status" aria-live="polite">
      <div className="font-extrabold">{dup ? (resent ? 'Sudah tersimpan di lokasi ini' : 'Sudah di-scan di lokasi ini') : `Tersimpan: ${scanMark(mode, b.flags)}`}</div>
      <div className="break-all font-mono text-xs">{b.serial_no}</div>
      {!dup && <div className="text-xs">{b.sku ?? 'SKU tidak diketahui'}{b.source_location ? ` · dari ${b.source_location}` : ''}{b.line_qty ? ` · ${(b.line_done ?? 0) + 1} dari ${b.line_qty} box` : ''}</div>}
      {!dup && b.fill === null && <div className="text-xs">Isi lokasi tidak bisa dicek (tidak ada di IB terbaru)</div>}
    </div>
  );
}

function CheckResult({ r, bySn }: { r: MovingCheckResponse; bySn: boolean }) {
  const b = r.box;
  const full = b.dests.length > 0 && b.dests.every(d => d.done >= d.qty);
  const suggested = full ? -1 : b.dests.findIndex(d => d.done < d.qty);
  return (
    <div className="mt-3 rounded-lg border border-gray-200 p-3 text-xs" role="status" aria-live="polite">
      <div className="break-all font-mono font-bold">{b.serial_no}</div>
      <div className="text-gray-500">{b.known ? `${b.sku} · ${b.source_location ?? '-'}` : 'SN tidak ada di IB'}</div>
      {r.scan && <div className="mt-1 font-bold text-green-700">Sudah dipindah ke {r.scan.dest_location}, {fmtDateTime(r.scan.scanned_at)}{r.scan.scanned_by ? ` oleh ${r.scan.scanned_by}` : ''}</div>}
      {(b.known || bySn) && b.dests.length === 0 && <div className="mt-1 font-bold text-red-700">{bySn ? 'SN' : 'SKU'} ini tidak ada di plan</div>}
      {full && !bySn && <div className="mt-1 font-bold text-amber-700">Qty plan sudah penuh</div>}
      {b.dests.map((d, i) => (
        <div key={`${d.dest}-${d.source ?? ''}`} className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-mono text-base font-extrabold text-gray-900">{d.dest}</span>
          {!bySn && i === suggested && <span className="rounded bg-green-600 px-1.5 py-0.5 text-[11px] font-bold text-white">Disarankan</span>}
          <span className="text-gray-500">{bySn ? '' : `sisa ${Math.max(0, d.qty - d.done)} dari ${d.qty} box · `}wave {d.wave}{d.source && d.source !== b.source_location ? ` · plan dari ${d.source}` : ''}</span>
        </div>
      ))}
    </div>
  );
}
