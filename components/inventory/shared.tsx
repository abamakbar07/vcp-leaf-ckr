// Potongan tampilan bersama halaman Inventory
import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { LotStatus } from '@/components/scanner/ScanStage';

/** Kepala tabel: garis tebal di bawah, tetap terlihat saat isi digulir */
export const THEAD = 'sticky top-0 z-10 bg-page text-left text-note text-mute shadow-[inset_0_-3px_0_var(--ink)] md:[&_th]:whitespace-nowrap [&_th]:px-2 max-md:[&_th]:px-1 [&_th]:align-bottom [&_th]:py-2 [&_th]:font-semibold';
export const ROW = 'border-b border-line align-top';

export type FumTone = 'done' | 'bad' | 'open';
export const FumStatus = ({ tone, label }: { tone: FumTone; label: string }) => <LotStatus tone={tone}>{label}</LotStatus>;

export const Offline = () => (
  <span className="ml-1.5 inline-flex items-center gap-1 whitespace-nowrap align-bottom font-bold text-warn-ink"><TriangleAlert size={15} strokeWidth={2.5} aria-hidden />OFFLINE</span>
);
export const Archive = () => <span className="ml-1.5 text-mute">arsip</span>;

export function EmptyRow({ span, children }: { span: number; children: ReactNode }) {
  return <tr><td colSpan={span} className="px-2 py-8 text-center text-body text-mute">{children}</td></tr>;
}
