'use client';
// Hasil scan terakhir di panel ScanStage, dengan aturan yang sama seperti halaman scanner. Hanya tampilan: tidak memengaruhi antrean.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScanMark, ScanNote, ScanResult } from '@/components/scanner/types';
import type { ToastType } from '@/components/ui/Toast';

/** Alasan box ditolak tetap terlihat minimal selama ini, walau scan berikutnya sudah berhasil */
const ERROR_HOLD_MS = 2500;
/** Hasil lama disingkirkan kalau jawaban scan baru belum datang selama ini */
const STALE_RESULT_MS = 600;
const DIALOG_MSG_MS = 4500;

export function useScanResult() {
  const [result, setResult] = useState<ScanResult | null>(null);
  /** Pesan yang tampil di atas dialog (panel hasil sedang tertutup) */
  const [overDialog, setOverDialog] = useState<(ScanNote & { seq: number }) | null>(null);
  const seqRef = useRef(0);
  const errors = useRef<{ note: ScanNote; at: number }[]>([]);
  const ackRef = useRef(0); // terakhir kali operator mengetuk layar / men-scan
  const staleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dialogTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const ack = (e: Event) => {
      const tap = e.type === 'pointerdown';
      const enter = (e as KeyboardEvent).key === 'Enter';
      if (tap || enter) ackRef.current = Date.now();
      if (enter) {
        // Jawaban box baru belum datang: hasil box sebelumnya jangan sampai terbaca sebagai hasil box ini
        const seq = seqRef.current, held = errors.current.reduce((ms, r) => Math.max(ms, r.at + ERROR_HOLD_MS - Date.now()), 0);
        clearTimeout(staleTimer.current);
        staleTimer.current = setTimeout(() => setResult(r => (seqRef.current === seq ? null : r)), Math.max(STALE_RESULT_MS, held));
      }
      if (tap) setOverDialog(null);
    };
    window.addEventListener('pointerdown', ack, true);
    window.addEventListener('keydown', ack, true);
    return () => {
      clearTimeout(staleTimer.current); clearTimeout(dialogTimer.current);
      window.removeEventListener('pointerdown', ack, true); window.removeEventListener('keydown', ack, true);
    };
  }, []);

  const show = useCallback((msg: string, type: ToastType, mark?: ScanMark) => {
    const now = Date.now(), seq = ++seqRef.current, note: ScanNote = { msg, type, mark };
    // Box ditolak tetap di panel sampai operator men-scan lagi / mengetuk, juga kalau jawaban box yang sudah antre datang duluan
    errors.current = errors.current.filter(e => (now - e.at < ERROR_HOLD_MS || ackRef.current <= e.at) && e.note.msg !== msg).slice(-4);
    const held = errors.current.map(e => e.note).reverse();
    setResult({ seq, items: type === 'error' ? [note, ...held] : [...held, note] });
    if (type === 'error') errors.current.push({ note, at: now });
    setOverDialog({ ...note, seq });
    clearTimeout(dialogTimer.current);
    dialogTimer.current = setTimeout(() => setOverDialog(null), DIALOG_MSG_MS);
  }, []);
  const clear = useCallback(() => { errors.current = []; setResult(null); }, []);
  return { result, overDialog, show, clear };
}
