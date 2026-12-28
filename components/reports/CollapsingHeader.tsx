'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

// Header report: versi lengkap tampil normal di atas; begitu di-scroll lewat, muncul bar ringkas yang menempel di atas layar.
// `full` dan `compact` boleh berupa server component (dirender di server, hanya diposisikan di sini).
export default function CollapsingHeader({ full, compact }: { full: ReactNode; compact: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // Ringkas saat bagian bawah header lengkap sudah naik melewati ~bar ringkas
    const io = new IntersectionObserver(([e]) => setCollapsed(!e.isIntersecting && e.boundingClientRect.top < 0), {
      rootMargin: '-56px 0px 0px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div ref={ref}>{full}</div>
      <div
        aria-hidden={!collapsed}
        inert={!collapsed}
        className={`fixed inset-x-0 top-0 z-40 report-no-print border-b-[3px] border-ink bg-page transition-transform duration-200 motion-reduce:transition-none ${
          collapsed ? 'translate-y-0' : '-translate-y-full'}`}
      >
        <div className="mx-auto max-w-3xl px-4 pt-1">{compact}</div>
      </div>
    </>
  );
}

/** Tombol kecil kembali ke atas (dipakai di bar ringkas) */
export function ScrollTopButton({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className={`min-h-tap min-w-0 text-left ${className}`}>
      {children}
    </button>
  );
}

/** Tautan lompat ke bagian report (anchor #id) */
export function SectionNav({ items }: { items: [string, string][] }) {
  return (
    <nav className="flex gap-5 overflow-x-auto" aria-label="Lompat ke bagian">
      {items.map(([id, label]) => (
        <a key={id} href={`#${id}`} className="inline-flex min-h-tap flex-none items-center text-note font-bold underline underline-offset-4">{label}</a>
      ))}
    </nav>
  );
}
