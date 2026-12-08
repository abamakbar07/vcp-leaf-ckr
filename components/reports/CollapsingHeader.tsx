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
        className={`fixed inset-x-0 top-0 z-40 border-b border-gray-200 bg-white/95 shadow-md backdrop-blur supports-[backdrop-filter]:bg-white/80 transition-transform duration-200 motion-reduce:transition-none ${
          collapsed ? 'translate-y-0' : '-translate-y-full'}`}
      >
        <div className="max-w-2xl mx-auto px-3 sm:px-5 py-2">{compact}</div>
      </div>
    </>
  );
}

/** Tombol kecil kembali ke atas (dipakai di bar ringkas) */
export function ScrollTopButton({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className={`text-left min-w-0 ${className}`}>
      {children}
    </button>
  );
}

/** Chip lompat ke bagian report (anchor #id) */
export function SectionNav({ items }: { items: [string, string][] }) {
  return (
    <nav className="flex gap-1.5 mt-1.5 overflow-x-auto" aria-label="Lompat ke bagian">
      {items.map(([id, label]) => (
        <a key={id} href={`#${id}`} className="flex-none px-2.5 min-h-7 inline-flex items-center rounded-full bg-gray-100 text-[11px] font-bold text-gray-700">{label}</a>
      ))}
    </nav>
  );
}
