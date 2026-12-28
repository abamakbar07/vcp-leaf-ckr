'use client';
// Bagian tampilan bersama untuk Admin Panel, Users, dan tool admin (Hioki, Planning Inbound, Order Email).
import { useState, type ReactNode, type RefObject } from 'react';
import { Minus, Upload } from 'lucide-react';
import { BTN } from '@/components/ui/styles';
import { StatusIcon, type StatusTone } from '@/components/ui/status';

export type Tone = StatusTone | 'neutral';
const TEXT: Record<Tone, string> = { success: 'text-ok-ink', error: 'text-bad-ink', warning: 'text-warn-ink', neutral: 'text-mute' };

/** Tabel polos: kotak yang bergeser sendiri + kepala tabel menempel, sama dengan DataTable */
export const TABLE_BOX = 'overflow-auto border-y border-line';
export const TABLE = 'w-full text-xs whitespace-nowrap sm:text-note [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-2 [&_th]:text-left [&_th]:font-extrabold';
export const THEAD = 'sticky top-0 z-10 bg-soft text-ink shadow-[inset_0_-3px_0_var(--ink)]';
export const ROW = 'border-t border-line';

/** Tombol di dalam baris tabel: 44px di HP / tablet, lebih rapat di meja kerja */
export const ROW_BTN = `${BTN} lg:min-h-9 border border-mute bg-page text-ink hover:bg-soft`;
export const ROW_BTN_DANGER = `${BTN} lg:min-h-9 border border-bad-ink bg-page text-bad-ink hover:bg-soft`;
/** Aksi teks ringan (bukan tombol berbingkai) */
export const LINK_BTN = 'inline-flex min-h-tap min-w-tap items-center gap-1.5 text-note font-bold text-ink underline underline-offset-4 disabled:opacity-50';

export function Section({ title, note, actions, children, className = '' }: {
  title: ReactNode; note?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section className={`border-t-[3px] border-ink bg-page pt-2 pb-8 ${className}`}>
      <div className={`flex min-h-tap flex-wrap items-center justify-between gap-2 ${note ? '' : 'mb-1'}`}>
        <h2 className="text-lead font-extrabold text-ink">{title}</h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {note && <p className="mb-3 max-w-[90ch] text-note text-mute">{note}</p>}
      {children}
    </section>
  );
}

/** Tanda status di baris / judul: ikon + kata */
export function Flag({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 font-bold ${TEXT[tone]}`}>
      {tone === 'neutral' ? <Minus size={14} strokeWidth={3} aria-hidden className="shrink-0" /> : <StatusIcon tone={tone} size={14} />}
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/** Pemberitahuan satu blok di dalam seksi */
export function Notice({ tone, children, className = '', role }: { tone: Tone; children: ReactNode; className?: string; role?: 'alert' | 'status' }) {
  return (
    <div role={role} className={`flex items-start gap-2.5 bg-soft px-3 py-2.5 text-note text-ink ${className}`}>
      {tone !== 'neutral' && <span className={`mt-px ${TEXT[tone]}`}><StatusIcon tone={tone} size={18} /></span>}
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

/** Centang dengan label; seluruh baris 44px bisa disentuh */
export function CheckLabel({ checked, onChange, disabled, children, className = '' }: {
  checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; children: ReactNode; className?: string;
}) {
  return (
    <label className={`inline-flex min-h-tap items-center gap-2 text-note font-semibold ${disabled ? 'text-mute' : 'cursor-pointer text-ink'} ${className}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-gray-900" />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/** Centang di sel tabel: seluruh sel bisa disentuh */
export function CheckCell({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-tap w-11 cursor-pointer items-center justify-center lg:min-h-9">
      <input type="checkbox" aria-label={label} checked={checked} onChange={e => onChange(e.target.checked)} className="h-5 w-5 accent-gray-900" />
    </label>
  );
}

/** Deretan angka ringkasan, dipisah garis tipis */
export function Figures({ items, className = '' }: { items: { label: string; value: ReactNode; tone?: Tone }[]; className?: string }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-4 md:grid-cols-4 ${className}`}>
      {items.map(i => (
        <div key={i.label} className="border-t border-mute py-1.5">
          <dt className="text-note text-mute">{i.label}</dt>
          <dd className={`text-title font-extrabold tabular-nums ${i.tone ? TEXT[i.tone] : 'text-ink'}`}>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Bar({ pct, className = 'h-2' }: { pct: number; className?: string }) {
  return (
    <div className={`bg-track ${className}`}>
      <div className={`h-full ${pct >= 100 ? 'bg-ok-ink' : 'bg-ink'}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

export const DROP_CLS = 'relative flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 border-2 border-dashed px-4 py-4 text-center has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus';

/** Tempat memilih / menyeret file. Input aslinya tetap bisa dicapai dengan keyboard. `multiple`: semua file sekaligus */
export function DropZone({ inputRef, onFiles, disabled, label, hint, accept = '.xlsx,.xls,.csv', multiple = false }: {
  inputRef?: RefObject<HTMLInputElement | null>; onFiles: (files: File[]) => void; disabled?: boolean; label: string; hint?: ReactNode;
  accept?: string; multiple?: boolean;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={e => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); const f = Array.from(e.dataTransfer.files); if (f.length > 0 && !disabled) onFiles(f); }}
      className={`${DROP_CLS} ${disabled ? 'cursor-default opacity-60' : 'hover:bg-soft'} ${over ? 'border-ink bg-soft' : 'border-mute'}`}
    >
      <span className="flex items-center gap-2 text-body font-extrabold text-ink"><Upload size={20} aria-hidden className="shrink-0" />{label}</span>
      {hint && <span className="max-w-[80ch] text-note text-mute">{hint}</span>}
      <input ref={inputRef} type="file" accept={accept} multiple={multiple} disabled={disabled} className="sr-only"
        onChange={e => { const f = Array.from(e.target.files || []); if (multiple) e.target.value = ''; if (f.length > 0) onFiles(f); }} />
    </label>
  );
}
