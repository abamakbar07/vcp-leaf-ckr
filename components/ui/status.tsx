// Tanda status bersama: warna selalu ditemani ikon, jadi tetap terbaca tanpa membedakan warna.
import type { ReactNode } from 'react';
import { Check, Circle, CircleDot, TriangleAlert, X } from 'lucide-react';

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

/** Pesan tanpa emoji: tandanya sudah dari StatusIcon */
export const plainText = (msg: string) => msg.replace(/(?:\p{Extended_Pictographic}[\uFE0F\u200D]*)+ ?/gu, '');

/** Status di tabel / kartu. Yang beres hanya bergaris, yang perlu tindakan berwarna penuh supaya lebih dulu terlihat. */
export type ChipTone = StatusTone | 'progress' | 'neutral';

const CHIP: Record<ChipTone, string> = {
  success: 'border-ok-ink text-ok-ink',
  error: 'border-bad bg-bad text-on-status',
  warning: 'border-warn bg-warn text-on-gold',
  progress: 'border-ink text-ink',
  neutral: 'border-line text-mute',
};
const CHIP_ICON = { ...ICON, progress: CircleDot, neutral: Circle };

export function StatusChip({ tone, children, className = '', title }: { tone: ChipTone; children: ReactNode; className?: string; title?: string }) {
  const Icon = CHIP_ICON[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap border px-1.5 py-0.5 text-note font-bold ${CHIP[tone]} ${className}`}>
      <Icon size={14} strokeWidth={tone === 'neutral' ? 2 : 3} aria-hidden className="shrink-0" />
      {children}
    </span>
  );
}

const NOTICE: Record<StatusTone | 'info', string> = {
  success: 'border-ok-ink text-ok-ink',
  error: 'border-bad-ink text-bad-ink',
  warning: 'border-warn-ink text-warn-ink',
  info: 'border-mute text-ink',
};

/** Pesan menetap di dalam halaman (bukan toast): error muat data, akses ditolak, hasil simpan */
export function Notice({ tone, children, className = '' }: { tone: StatusTone | 'info'; children: ReactNode; className?: string }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 border-2 bg-page px-3 py-2.5 text-note font-semibold ${NOTICE[tone]} ${className}`}>
      {tone !== 'info' && <StatusIcon tone={tone} size={18} className="mt-px" />}
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

/** Bar progres polos. Angkanya selalu ditulis di dekatnya, jadi bar ini hiasan untuk pembaca layar. */
export function Meter({ value, total, className = 'h-2' }: { value: number; total: number; className?: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return <div aria-hidden className={`overflow-hidden bg-track ${className}`}><div className="h-full bg-ink" style={{ width: `${pct}%` }} /></div>;
}
