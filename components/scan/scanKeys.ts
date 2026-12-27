'use client';
import { useEffect, useRef } from 'react';

// Scanner RF mengetik barcode lalu Enter dalam hitungan milidetik. Ketikan secepat itu tidak pernah dari jari operator.
const SCAN_GAP_MS = 150;
const SCAN_MIN_CHARS = 4;
const FIELD_SCAN_MIN_CHARS = 8; // di kolom isian: lebih panjang dari kata yang diketik cepat

/** Mengenali rentetan ketikan scanner. feed() mengembalikan teks scan saat Enter penutupnya datang. */
export function createScanDetector() {
  let text = '';
  let lastAt = 0;
  return {
    feed(e: KeyboardEvent): { burst: boolean; scan: string | null } {
      const recent = text !== '' && e.timeStamp - lastAt < SCAN_GAP_MS;
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        text = recent ? text + e.key : e.key;
        lastAt = e.timeStamp;
        return { burst: text.length > 1, scan: null };
      }
      if (e.key === 'Enter') {
        const got = recent ? text : '';
        text = '';
        return { burst: got !== '', scan: got.length >= SCAN_MIN_CHARS ? got : null };
      }
      return { burst: recent, scan: null };
    },
    /** Scan yang dimulai sebelum tombol ini masih berjalan */
    pending(e: KeyboardEvent) { return text !== '' && e.timeStamp - lastAt < SCAN_GAP_MS; },
    reset() { text = ''; },
  };
}

export const isTextField = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA'
    || (t instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range', 'color', 'image'].includes(t.type)));

/**
 * Menangkap scan yang masuk saat fokus tidak di kolom isian (mis. tertinggal di tombol yang baru diketuk),
 * supaya box tidak hilang dan Enter scanner tidak menekan tombol itu lagi. Matikan (active=false) saat dialog terbuka.
 */
export function useStrayScan(active: boolean, onScan: (raw: string) => void) {
  const cb = useRef(onScan);
  useEffect(() => { cb.current = onScan; });
  useEffect(() => {
    if (!active) return;
    const det = createScanDetector();
    const handler = (e: KeyboardEvent) => {
      // Fokus pindah ke kolom di tengah scan (mis. data selesai dimuat): sisanya tetap ditangkap, barcode tidak terpotong dua
      if (isTextField(e.target) && !det.pending(e)) { det.reset(); return; }
      if (e.repeat) return;
      const { burst, scan } = det.feed(e);
      if (burst) { e.preventDefault(); e.stopPropagation(); }
      if (scan) cb.current(scan.trim());
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [active]);
}

/**
 * Pengaman dialog: Enter dari scanner tidak pernah menekan tombol apa pun. Esc = batal.
 * tapOnly = Enter / spasi selalu diabaikan (persetujuan wajib diketuk).
 * onScanInField = box ter-scan ke kolom isian dialog (alasan / catatan); teksnya diberikan supaya bisa dibuang dari isian.
 */
export function useDialogScanGuard(open: boolean, opt: { onCancel: () => void; onScanIgnored?: () => void; tapOnly?: boolean; onScanInField?: (scan: string) => void }) {
  const ref = useRef(opt);
  useEffect(() => { ref.current = opt; });
  useEffect(() => {
    if (!open) return;
    const det = createScanDetector();
    const field = createScanDetector();
    const handler = (e: KeyboardEvent) => {
      if (isTextField(e.target)) {
        det.reset();
        const { scan } = ref.current.onScanInField ? field.feed(e) : { scan: null };
        if (scan && scan.length >= FIELD_SCAN_MIN_CHARS) { e.preventDefault(); e.stopPropagation(); ref.current.onScanInField?.(scan); }
        if (e.key !== 'Escape') return;
      }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ref.current.onCancel(); return; }
      const press = e.key === 'Enter' || e.key === ' ';
      if (e.repeat) { if (press) e.preventDefault(); return; }
      const { burst } = det.feed(e);
      if (burst || (press && ref.current.tapOnly)) { e.preventDefault(); e.stopPropagation(); }
      // Potongan akhir scan pun dilaporkan: dialog bisa muncul di tengah scan
      if (burst && e.key === 'Enter') ref.current.onScanIgnored?.();
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [open]);
}
