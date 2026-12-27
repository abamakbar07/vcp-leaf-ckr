import { parseHMSBarcode } from '@/lib/utils';
import type { ScanMark } from './types';

/** "FX2115 · Box 00008" (spasi tak-putus sebelum nomor) dari barcode 31 karakter */
export const boxName = (raw: string) => {
  const p = parseHMSBarcode(raw);
  return p.isValid ? `${p.lotCode} · Box\u00a0${p.caseNo}` : raw;
};

export const mark = (word: string, raw: string): ScanMark => ({ word, box: boxName(raw) });

/** 2026-12-27 -> 27 Des; 09:00:00 -> 09:00 (untuk ringkasan pilihan) */
export const shortDate = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d)
  ? new Date(`${d.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' }) : d);
export const shortTime = (t: string) => (/^\d{2}:\d{2}:\d{2}$/.test(t) ? t.slice(0, 5) : t);
