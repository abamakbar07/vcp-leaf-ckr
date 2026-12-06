'use client';
// Helper & komponen kecil untuk halaman Inbound
import type { ToastType } from '@/components/ui/Toast';
import type { DocStatus, InputSource, LotStatus } from '@/lib/inbound';
import { SOURCE_LABEL } from '@/lib/inbound';

export type Notify = (msg: string, type?: ToastType) => void;

export class ApiError extends Error {
  constructor(message: string, public status: number, public data: Record<string, unknown>) { super(message); }
}

/** fetch JSON ke /api/inbound/*; lempar ApiError berisi body server (mis. existingId untuk 409) */
export async function inboundApi<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init || {};
  const res = await fetch(url, {
    cache: 'no-store',
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...(rest.headers || {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(j.error || `Gagal (${res.status})`, res.status, j);
  return j as T;
}

// Gaya field/tombol bersama (components/ui/styles.ts); nama lama dipertahankan untuk komponen inbound
export { FIELD_LG as INPUT, BTN, BTN_PRIMARY, BTN_SECONDARY as BTN_GHOST, BTN_DANGER } from '@/components/ui/styles';
export const LABEL = 'block text-xs font-bold text-gray-600 mb-1';

export function StatusBadge({ status }: { status: DocStatus }) {
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-extrabold ${status === 'OPEN' ? 'bg-green-100 text-green-900' : 'bg-gray-200 text-gray-600'}`}>
      {status === 'OPEN' ? 'OPEN' : 'CLOSED'}
    </span>
  );
}

export function SourceBadge({ source, legacy }: { source: InputSource | null; legacy?: boolean }) {
  if (legacy || !source) return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-purple-100 text-purple-800">Legacy ASN</span>;
  return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">{SOURCE_LABEL[source]}</span>;
}

export function TripBadge({ trip }: { trip: number | null }) {
  if (!trip) return null;
  return <span className="inline-block px-2 py-0.5 rounded text-[11px] font-extrabold bg-amber-100 text-amber-900">Rit {trip}</span>;
}

export function ProgressBar({ pct, className = 'h-2' }: { pct: number; className?: string }) {
  const w = Math.max(0, Math.min(100, pct));
  return (
    <div className={`bg-gray-200 rounded-full overflow-hidden ${className}`}>
      <div className={`h-full transition-all ${pct > 100 ? 'bg-red-600' : pct >= 100 ? 'bg-green-600' : 'bg-blue-600'}`} style={{ width: `${w}%` }} />
    </div>
  );
}

export const LOT_BADGE: Record<LotStatus, string> = {
  DONE: 'bg-green-100 text-green-900', PARTIAL: 'bg-orange-100 text-orange-900', OPEN: 'bg-gray-200 text-gray-600',
  OVER: 'bg-red-100 text-red-800', 'DI LUAR SJ': 'bg-red-100 text-red-800',
};

/** YYYY-MM-DD -> "4 Des 2026" */
export const fmtDate = (ymd: string | null | undefined) => {
  if (!ymd) return '-';
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const WH_KEY = 'inbound_last_wh';
export const todayWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
