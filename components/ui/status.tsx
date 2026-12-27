// Tanda status bersama: warna selalu ditemani ikon, jadi tetap terbaca tanpa membedakan warna.
import { Check, TriangleAlert, X } from 'lucide-react';

export type StatusTone = 'success' | 'error' | 'warning';

/** Bidang penuh (panel hasil scan, toast) */
export const STATUS_BLOCK: Record<StatusTone, string> = {
  success: 'bg-ok text-on-status',
  error: 'bg-bad text-on-status',
  warning: 'bg-warn text-on-gold',
};

const ICON = { success: Check, error: X, warning: TriangleAlert };

export function StatusIcon({ tone, size = 20, className = '' }: { tone: StatusTone; size?: number; className?: string }) {
  const Icon = ICON[tone];
  return <Icon size={size} strokeWidth={3} aria-hidden className={`shrink-0 ${className}`} />;
}

/** Pesan tanpa emoji di awal baris: tandanya sudah dari StatusIcon */
export const plainText = (msg: string) => msg.replace(/^[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D \t]+/gmu, '');
