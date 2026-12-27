'use client';
// Antrean kirim scan untuk ketiga tab scanner. Tiap box dicatat di penyimpanan HP sebelum dikirim dan baru dihapus setelah
// server menjawab (tersimpan / ditolak), jadi pindah tab, sinyal hilang, atau halaman dimuat ulang tidak menghilangkan box.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, SCAN_TIMEOUT_MS } from '@/lib/apiClient';
import type { IbCache } from '@/lib/inventory';
import { useFailedScans, useUnsentWarning, type FailedScan } from '@/components/scan/ScanBacklog';
import { mark } from './scanMark';
import type { Notify } from './types';

/** Tujuan scan, dibawa sejak box di-scan. Pilihan di layar boleh berubah selama box masih di antrean. */
export type ScanCtx =
  | { tab: 'picking'; wh: string; date: string }
  | { tab: 'monitoring'; po: string; rit: string; date: string | null }
  | { tab: 'loading'; po: string; rit: string; date: string; id: number };

/** saved = tersimpan, already = sudah tersimpan sebelumnya, rejected = ditolak (alasannya sudah ditampilkan),
 *  failed = belum tersimpan, masuk daftar kirim ulang */
export type ScanOutcome = 'saved' | 'already' | 'rejected' | 'failed';
export type SettledOutcome = Exclude<ScanOutcome, 'failed'>;

const STORAGE_KEY = 'scanner_unsent';
const NOT_SENT = 'Belum sempat terkirim (halaman ditutup / dimuat ulang).';
// Request biasa selesai jauh di bawah ini; jumlah antrean baru ditampilkan kalau lebih lama, supaya layar tidak berkedip tiap scan
const SHOW_WAITING_MS = 700;

const keyOf = (raw: string, ctx: ScanCtx) => `${raw}|${JSON.stringify(ctx)}`;

/** Error yang berarti box belum diproses server (bukan ditolak): masuk daftar kirim ulang */
export function unsentReason(e: unknown): string | null {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : String(e);
  if (e.status === 401) return 'Sesi habis. Login ulang, lalu tekan Kirim ulang.';
  if (e.kind !== 'http' || e.status >= 500 || [403, 408, 429].includes(e.status)) return e.message;
  return null;
}

/** IB per LOT ke cache, dengan batas waktu: IB yang lambat / gagal tidak boleh menahan antrean scan */
export async function ensureIb(ib: IbCache, lots: string[]): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([ib.ensureLots(lots), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), SCAN_TIMEOUT_MS); })]);
    return true;
  } catch (e) { console.error('Load IB:', e); return false; } finally { clearTimeout(timer); }
}

export function describeScan(c: ScanCtx): string {
  if (c.tab === 'picking') return `Picking · ${c.wh} · ${c.date}`;
  return `${c.tab === 'monitoring' ? 'Monitoring' : 'Loading'} · PO ${c.po} · RIT ${c.rit}`;
}

export function useScanQueue(notify: Notify) {
  const { failed: stored, add, remove } = useFailedScans<ScanCtx>(STORAGE_KEY);
  // Box yang sedang antre / dikirim oleh halaman ini (key -> id catatan)
  const inFlight = useRef<Map<string, string>>(new Map());
  const [sendingKeys, setSendingKeys] = useState<ReadonlySet<string>>(new Set());
  const chain = useRef<Promise<void>>(Promise.resolve());

  const submit = useCallback((raw: string, label: string, ctx: ScanCtx, send: () => Promise<SettledOutcome>): Promise<ScanOutcome> => {
    const key = keyOf(raw, ctx);
    if (inFlight.current.has(key)) {
      notify(`⚠️ Box ${label} masih dikirim. Tunggu sebentar.`, 'warning', false, mark('MASIH DIKIRIM', raw));
      return Promise.resolve('rejected');
    }
    inFlight.current.set(key, add({ raw, label, reason: NOT_SENT, ctx }));
    setSendingKeys(new Set(inFlight.current.keys()));

    const run = chain.current.then(async (): Promise<ScanOutcome> => {
      let outcome: ScanOutcome;
      try {
        outcome = await send();
        remove(inFlight.current.get(key)!);
      } catch (e) {
        outcome = 'failed';
        const reason = unsentReason(e) ?? (e as Error).message;
        add({ raw, label, reason, ctx });
        notify(`❌ Box ${label} BELUM tersimpan. ${reason}`, 'error', false, mark('BELUM TERSIMPAN', raw));
      }
      inFlight.current.delete(key);
      setSendingKeys(new Set(inFlight.current.keys()));
      return outcome;
    });
    chain.current = run.then(() => undefined);
    return run;
  }, [add, remove, notify]);

  const waiting = sendingKeys.size;
  useUnsentWarning(waiting);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (waiting === 0) return;
    const t = setTimeout(() => setSlow(true), SHOW_WAITING_MS);
    return () => { clearTimeout(t); setSlow(false); };
  }, [waiting === 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const failed: FailedScan<ScanCtx>[] = useMemo(() => stored.filter(f => !sendingKeys.has(keyOf(f.raw, f.ctx))), [stored, sendingKeys]);
  return { submit, failed, remove, waiting: slow ? waiting : 0 };
}
