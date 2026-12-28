// Kerangka halaman standar: lebar konten + padding seragam, dan judul halaman (h1) + aksi.
// Navigasi & footer sudah dari root layout (AppShell); halaman cukup membungkus isinya dengan PageContainer.
import type { ReactNode } from 'react';

const WIDTH = {
  /** layar kerja HP / RF (scan, form) */
  narrow: 'max-w-3xl',
  /** halaman operasional & admin dengan tabel */
  default: 'max-w-6xl',
  /** landing, layout dua kolom */
  wide: 'max-w-7xl',
} as const;

export type PageWidth = keyof typeof WIDTH;

export function PageContainer({ width = 'default', className = '', children }: {
  width?: PageWidth;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`mx-auto w-full min-w-0 ${WIDTH[width]} px-3 pt-4 pb-8 text-sm sm:px-4 sm:pt-5 ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({ title, description, actions, className = '' }: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 ${className}`}>
      <div className="min-w-0">
        <h1 className="text-title font-extrabold tracking-tight text-ink sm:text-head">{title}</h1>
        {description && <p className="mt-1 max-w-[70ch] text-note text-mute">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">{actions}</div>}
    </div>
  );
}
