'use client';
// Komponen kecil & helper fetch untuk halaman Timeslot Loading Dock
import {
  DOCK_STATUS_BADGE_CLS, DOCK_STATUS_LABEL, planDiffCls, planDiffLabel, type DockStatus,
} from '@/config/dockTimeslot';
import type { ToastType } from '@/components/ui/Toast';

export type Notify = (msg: string, type?: ToastType) => void;

/** fetch JSON ke /api/dock/*; lempar Error dengan pesan dari server */
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init || {};
  const res = await fetch(url, {
    cache: 'no-store',
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...(rest.headers || {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const extra = Array.isArray(j.errors) ? `\n${j.errors.slice(0, 5).map((e: { row: number; error: string }) => `Baris ${e.row}: ${e.error}`).join('\n')}` : '';
    throw new Error(`${j.error || `Gagal (${res.status})`}${extra}`);
  }
  return j as T;
}

export function StatusBadge({ status, className = '' }: { status: DockStatus; className?: string }) {
  return <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-extrabold ${DOCK_STATUS_BADGE_CLS[status]} ${className}`}>{DOCK_STATUS_LABEL[status]}</span>;
}

export function PlanDiffBadge({ diff }: { diff: number | null | undefined }) {
  if (diff === null || diff === undefined) return null;
  return <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${planDiffCls(diff)}`}>{planDiffLabel(diff)}</span>;
}

export const INPUT = 'w-full min-h-10 border border-gray-300 rounded-md px-2 text-sm font-semibold bg-white';
export const BTN = 'min-h-10 px-3 rounded-md text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed';

export const timeWib = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '';
