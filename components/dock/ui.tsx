'use client';
// Komponen kecil & helper fetch untuk halaman Timeslot Loading Dock
import type { ReactNode } from 'react';
import { ArrowRightLeft, LogOut, ShieldCheck, Warehouse, X } from 'lucide-react';
import { EmptyIcon, HalfIcon, StatusWord } from '@/components/dcc/ui';
import type { StatusTone } from '@/components/ui/status';
import { DOCK_ACTIONS, DOCK_STATUS_LABEL, planDiffLabel, type DockAction, type DockStatus } from '@/config/dockTimeslot';
import type { ToastType } from '@/components/ui/Toast';

export type Notify = (msg: string, type?: ToastType) => void;

/** fetch JSON ke /api/* (dipindah ke lib/apiClient, di-export ulang untuk komponen dock) */
export { api } from '@/lib/apiClient';

/** Ikon beda per status, jadi terbaca tanpa membedakan warna */
const STATUS_MARK: Record<DockStatus, { tone?: StatusTone; icon?: ReactNode; cls?: string }> = {
  REGISTERED: { icon: <EmptyIcon />, cls: '!text-ink' },
  GATE_CHECKED: { icon: <ShieldCheck size={18} aria-hidden />, cls: '!text-ink' },
  AT_DOCK: { icon: <Warehouse size={18} aria-hidden />, cls: '!text-ink' },
  IN_PROCESS: { tone: 'warning', icon: <HalfIcon /> },
  DONE: { tone: 'success' },
  DEPARTED: { icon: <LogOut size={18} aria-hidden /> },
  CANCELLED: { tone: 'error' },
};

export function StatusBadge({ status, className = '' }: { status: DockStatus; className?: string }) {
  const m = STATUS_MARK[status];
  return <StatusWord tone={m.tone} icon={m.icon} className={`whitespace-nowrap ${m.cls ?? ''} ${className}`}>{DOCK_STATUS_LABEL[status]}</StatusWord>;
}

export function PlanDiffBadge({ diff }: { diff: number | null | undefined }) {
  if (diff === null || diff === undefined) return null;
  return <StatusWord tone={diff === 0 ? 'success' : diff > 0 ? 'warning' : undefined} icon={diff < 0 ? <ArrowRightLeft size={16} aria-hidden /> : undefined}>{planDiffLabel(diff)}</StatusWord>;
}

/** Nama aksi tanpa emoji di depannya */
export const actionLabel = (a: DockAction) => DOCK_ACTIONS[a].label.replace(/^\S+\s/, '');

/** Antrian "D1228-003": urutannya besar, kode tanggal kecil */
export function QueueNo({ value, className = '' }: { value: string; className?: string }) {
  const i = value.lastIndexOf('-') + 1;
  return <span className={`whitespace-nowrap font-extrabold tabular-nums ${className}`}><span className="text-[0.55em] font-semibold">{value.slice(0, i)}</span>{value.slice(i)}</span>;
}

export function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0"><span className="mb-1 block text-note font-semibold text-mute">{label}</span>{children}</label>;
}

/** Foto ukuran penuh. Seluruh bidang menutup, tombolnya untuk keyboard dan pembaca layar. */
export function PhotoPreview({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/90 p-2" onClick={onClose} data-dialog>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Foto ukuran penuh" className="max-h-full max-w-full object-contain" />
      <button type="button" onClick={onClose} aria-label="Tutup foto" className="absolute right-3 top-3 grid h-12 w-12 place-items-center bg-[#fff] text-on-gold"><X size={26} aria-hidden /></button>
    </div>
  );
}

export { FIELD as INPUT } from '@/components/ui/styles';

export const timeWib = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '';
