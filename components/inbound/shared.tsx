'use client';
// Helper & komponen kecil untuk halaman Inbound
import type { ReactNode } from 'react';
import { Lock, TriangleAlert } from 'lucide-react';
import { StatusIcon, type StatusTone } from '@/components/ui/status';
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
export { FIELD_LABEL as LABEL } from '@/components/ui/styles';

export function StatusBadge({ status }: { status: DocStatus }) {
  return status === 'OPEN'
    ? <span className="whitespace-nowrap text-note font-bold text-ink">Terbuka</span>
    : <span className="inline-flex items-center gap-1 whitespace-nowrap text-note font-bold text-mute"><Lock size={16} aria-hidden />Ditutup</span>;
}

/** Asal dokumen, teks biasa: "Manual", "Upload", "Legacy ASN" */
export const sourceText = (source: InputSource | null, legacy?: boolean) => (legacy || !source ? 'Legacy ASN' : SOURCE_LABEL[source]);

/** Lebih dari 100% = scan melebihi surat jalan */
export function ProgressBar({ pct, className = '' }: { pct: number; className?: string }) {
  return (
    <div className={`h-3 bg-track ${className}`}>
      <div className={`h-full ${pct > 100 ? 'bg-bad-ink' : pct >= 100 ? 'bg-ok-ink' : 'bg-ink'}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

/** Tanda exception: ikon + kata */
export function ExceptionNote({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 font-bold text-warn-ink"><TriangleAlert size={16} strokeWidth={2.5} aria-hidden className="shrink-0" />{children}</span>;
}

/** Pilihan satu dari beberapa (filter, urutan): tombol berdempetan, yang aktif terisi */
export function Choice<K extends string | number>({ label, items, value, onChange, className = '' }: {
  label: string; items: [K, ReactNode][]; value: K; onChange: (v: K) => void; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`inline-flex border border-ink ${className}`}>
      {items.map(([k, l]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={`min-h-tap min-w-tap flex-auto border-l border-ink px-3 text-note font-bold first:border-l-0 ${value === k ? 'bg-ink text-page' : 'bg-page text-ink hover:bg-soft'}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Kotak pesan di dalam form / halaman: garis + ikon, isinya teks biasa */
export function Note({ tone, children, className = '' }: { tone: StatusTone; children: ReactNode; className?: string }) {
  const c = tone === 'error' ? 'border-bad text-bad-ink' : tone === 'warning' ? 'border-warn-ink text-warn-ink' : 'border-ok-ink text-ok-ink';
  return (
    <div className={`flex gap-2.5 border-2 p-3 ${c} ${className}`}>
      <StatusIcon tone={tone} size={22} />
      <div className="min-w-0 flex-1 text-note font-semibold text-ink [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

export const LOT_STATUS: Record<LotStatus, { tone: 'done' | 'part' | 'open' | 'bad'; text: string }> = {
  DONE: { tone: 'done', text: 'Selesai' }, PARTIAL: { tone: 'part', text: 'Sebagian' }, OPEN: { tone: 'open', text: 'Belum' },
  OVER: { tone: 'bad', text: 'Lebih' }, 'DI LUAR SJ': { tone: 'bad', text: 'Di luar SJ' },
};

/** Kepala tabel + sel bersama */
export const THEAD = 'sticky top-0 z-10 bg-page text-left text-note text-mute shadow-[inset_0_-3px_0_var(--ink)]';

/** YYYY-MM-DD -> "4 Des 2026" */
export const fmtDate = (ymd: string | null | undefined) => {
  if (!ymd) return '-';
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const WH_KEY = 'inbound_last_wh';
export const todayWib = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
