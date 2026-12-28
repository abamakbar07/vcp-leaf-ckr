// Potongan bersama halaman laporan publik (order, armada, dock, penimbangan)
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { PUBLIC_REFRESH_SECONDS, fmtDateTime } from '@/config/reportShare';

export function ReportFrame({ children }: { children: ReactNode }) {
  return (
    <main className="report-print min-h-screen bg-page text-ink">
      <div className="mx-auto max-w-3xl px-4 py-4 sm:py-6 print:max-w-none print:p-0">{children}</div>
    </main>
  );
}

export function ReportSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mb-8 scroll-mt-32">
      <h2 className="mb-3 break-after-avoid border-b-[3px] border-ink pb-1.5 text-lead font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

export function ReportFacts({ rows, className = 'grid-cols-2 sm:grid-cols-4 print:grid-cols-4' }: { rows: [string, string][]; className?: string }) {
  return (
    <dl className={`grid gap-x-4 gap-y-3 ${className}`}>
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0"><dt className="text-note text-mute">{k}</dt><dd className="break-words text-body font-bold">{v}</dd></div>
      ))}
    </dl>
  );
}

export function ReportTimeline({ items }: { items: { key: string; label: string; done: boolean; at: string | null; detail?: string }[] }) {
  return (
    <ol>
      {items.map(t => (
        <li key={t.key} className="report-keep flex gap-3 border-b border-line py-2.5">
          <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${t.done ? 'border-ok bg-ok text-on-status' : 'border-mute'}`}>
            {t.done && <Check size={13} strokeWidth={4} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className={`text-body ${t.done ? 'font-bold' : 'text-mute'}`}>{t.label}</span>
              <span className="text-note text-mute tabular-nums">{t.at ? fmtDateTime(t.at) : t.done ? '' : 'Belum'}</span>
            </div>
            {t.detail && <div className="break-words text-note text-mute">{t.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Jumlah box ditimbang / OK / NOT OK */
export function WeighingCounts({ boxes, ok, notOk }: { boxes: number; ok: number; notOk: number }) {
  return (
    <dl className="mb-3 grid grid-cols-3 gap-4">
      {([['Box ditimbang', boxes, ''], ['OK', ok, 'text-ok-ink'], ['NOT OK', notOk, notOk ? 'text-bad-ink' : '']] as const).map(([k, v, cls]) => (
        <div key={k} className="border-t-2 border-ink pt-1.5"><dt className="text-note text-mute">{k}</dt><dd className={`text-head font-extrabold tabular-nums ${cls}`}>{v}</dd></div>
      ))}
    </dl>
  );
}

export function ReportFooter() {
  return (
    <footer className="border-t border-line py-4 text-note text-mute">
      Data diambil langsung dari sistem ASSA VCP. <span className="report-no-print">Halaman memuat ulang otomatis tiap {PUBLIC_REFRESH_SECONDS} detik.</span>
    </footer>
  );
}
