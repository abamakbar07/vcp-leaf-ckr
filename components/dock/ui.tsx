'use client';
// Komponen kecil & helper fetch untuk halaman Timeslot Loading Dock
import {
  DOCK_STATUS_BADGE_CLS, DOCK_STATUS_LABEL, planDiffCls, planDiffLabel, type DockStatus,
} from '@/config/dockTimeslot';
import type { ToastType } from '@/components/ui/Toast';

export type Notify = (msg: string, type?: ToastType) => void;

/** fetch JSON ke /api/* (dipindah ke lib/apiClient, di-export ulang untuk komponen dock) */
export { api } from '@/lib/apiClient';

export function StatusBadge({ status, className = '' }: { status: DockStatus; className?: string }) {
  return <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-extrabold ${DOCK_STATUS_BADGE_CLS[status]} ${className}`}>{DOCK_STATUS_LABEL[status]}</span>;
}

export function PlanDiffBadge({ diff }: { diff: number | null | undefined }) {
  if (diff === null || diff === undefined) return null;
  return <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${planDiffCls(diff)}`}>{planDiffLabel(diff)}</span>;
}

export { FIELD as INPUT } from '@/components/ui/styles';
export const BTN = 'min-h-10 px-3 rounded-md text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed';

export const timeWib = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '';
