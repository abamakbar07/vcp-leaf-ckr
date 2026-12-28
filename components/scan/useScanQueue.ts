'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface QueuedScan<C> {
  raw: string;
  ctx: C;
  /** Terisi kalau ini kirim ulang dari daftar "BELUM tersimpan" */
  failedId?: string;
}

/**
 * Antrean kirim scan satu per satu. Scan baru keluar dari antrean setelah ada hasil akhirnya.
 * send: true = selesai (tersimpan, atau sudah dicatat gagal), false = ditahan sampai next() dipanggil (menunggu operator).
 * park: scan yang belum selesai saat layar ditutup / halaman dimuat ulang; pemanggil mencatatnya sebagai belum tersimpan.
 */
export function useScanQueue<C>(send: (s: QueuedScan<C>) => Promise<boolean>, park: (s: QueuedScan<C>) => void) {
  const items = useRef<QueuedScan<C>[]>([]);
  const running = useRef(false);
  const held = useRef(false);
  const alive = useRef(false);
  const cb = useRef({ send, park });
  const [waiting, setWaiting] = useState(0);
  useEffect(() => { cb.current = { send, park }; });

  const drain = useCallback(async () => {
    if (running.current || held.current) return;
    running.current = true;
    while (alive.current && items.current.length) {
      const s = items.current[0];
      const done = await cb.current.send(s);
      if (!done && alive.current) { held.current = true; break; }
      if (!done) cb.current.park(s); // layar sudah ditutup, tidak ada yang bisa ditanya
      items.current.shift();
      setWaiting(items.current.length);
    }
    running.current = false;
  }, []);

  const push = useCallback((s: QueuedScan<C>) => {
    if (s.failedId && items.current.some(i => i.failedId === s.failedId)) return; // "Kirim ulang" diketuk dua kali
    items.current.push(s);
    setWaiting(items.current.length);
    void drain();
  }, [drain]);

  const next = useCallback(() => {
    if (!held.current) return;
    held.current = false;
    items.current.shift();
    setWaiting(items.current.length);
    void drain();
  }, [drain]);

  useEffect(() => {
    alive.current = true;
    const list = items.current;
    // Yang sedang dikirim ikut dicatat: kirim ulang aman, server mengenali box yang sudah tersimpan
    const onHide = () => list.forEach(s => cb.current.park(s));
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      alive.current = false;
      held.current = false;
      const sending = running.current ? 1 : 0; // hasil yang sedang dikirim masih ditunggu drain()
      list.splice(sending).forEach(s => cb.current.park(s));
    };
  }, []);

  return { waiting, push, next };
}
