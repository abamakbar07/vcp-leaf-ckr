// lib/fffo.ts - FFFO (First Fumigation First Out): box yang di-picking harus berasal dari tanggal fumigasi
// tertua yang masih tersedia & valid di Inventory Balance (IB) aktif untuk SKU/LOT yang sama.
import { daysBetween, fmtDate, type IbRow } from './inventory';

export type FffoStatus = 'OK' | 'NOT_FFFO' | 'UNKNOWN';

export const FFFO_LABEL: Record<FffoStatus, string> = { OK: 'Sesuai FFFO', NOT_FFFO: 'Tidak FFFO', UNKNOWN: 'Tidak diketahui' };

/** Stok tertua yang seharusnya diambil lebih dulu. */
export interface FffoRef {
  date: string;              // tanggal fumigasi tertua yang masih tersedia & valid
  boxes: number;             // jumlah baris/box IB dengan tanggal itu
  locations: string[];       // contoh lokasi (maks 3)
}

export interface FffoCheck {
  status: FffoStatus;
  refDate: string | null;    // tanggal fumigasi tertua yang tersedia (acuan)
  gapDays: number | null;    // selisih hari box yang diambil vs acuan (>0 = lebih muda dari acuan)
  message: string;
}

/**
 * Cari tanggal fumigasi tertua di IB untuk satu LOT yang masih bisa diambil:
 * qty availed > 0, punya tanggal fumigasi, umur s/d tanggal pengiriman ≤ batas, dan SN belum di-picking.
 */
export function oldestAvailable(rows: IbRow[], deliveryDate: string, limit: number, exclude: Set<string> = new Set()): FffoRef | null {
  let best: FffoRef | null = null;
  for (const r of rows) {
    if (r.qty_availed <= 0 || !r.fumigation_date_eff) continue;
    if (r.serial_no && exclude.has(r.serial_no)) continue;
    if (daysBetween(r.fumigation_date_eff, deliveryDate) > limit) continue; // stok lewat batas tidak boleh diambil, bukan acuan FFFO
    const d = r.fumigation_date_eff;
    if (!best || d < best.date) best = { date: d, boxes: 0, locations: [] };
    if (d === best.date) {
      best.boxes += 1;
      if (r.location_id && best.locations.length < 3 && !best.locations.includes(r.location_id)) best.locations.push(r.location_id);
    }
  }
  return best;
}

/** Bandingkan tanggal fumigasi box yang di-picking dengan stok tertua yang tersedia. */
export function checkFffo(fumDate: string | null, ref: FffoRef | null, hasIb: boolean): FffoCheck {
  if (!hasIb) return { status: 'UNKNOWN', refDate: null, gapDays: null, message: 'IB belum di-upload' };
  if (!fumDate) return { status: 'UNKNOWN', refDate: ref?.date ?? null, gapDays: null, message: 'Tanggal fumigasi box tidak diketahui (tidak ada di IB / tanpa tanggal)' };
  if (!ref) return { status: 'OK', refDate: null, gapDays: null, message: 'Tidak ada stok valid lain yang lebih lama' };
  const gap = daysBetween(ref.date, fumDate);
  if (gap > 0) {
    const loc = ref.locations.length > 0 ? `, lokasi ${ref.locations.join(' / ')}` : '';
    return {
      status: 'NOT_FFFO', refDate: ref.date, gapDays: gap,
      message: `Masih ada stok fumigasi lebih lama: ${fmtDate(ref.date)} (${ref.boxes} box${loc}). Box ini fumigasi ${fmtDate(fumDate)}, ${gap} hari lebih baru.`,
    };
  }
  return { status: 'OK', refDate: ref.date, gapDays: gap, message: 'Sesuai FFFO' };
}
