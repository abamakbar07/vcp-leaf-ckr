'use client';
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react';

export interface GalleryPhoto { url: string; label: string; caption: string }
export interface GalleryGroup { title: string; photos: GalleryPhoto[] }

// Galeri foto evidence + lightbox (tap untuk zoom, geser untuk foto berikutnya). Tanpa library tambahan.
export default function PhotoGallery({ groups }: { groups: GalleryGroup[] }) {
  const flat = groups.flatMap(g => g.photos);
  const [idx, setIdx] = useState<number | null>(null);
  const [zoom, setZoom] = useState(false);
  const touchX = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const close = useCallback(() => { setIdx(null); setZoom(false); }, []);
  const go = useCallback((d: number) => {
    setZoom(false);
    setIdx(i => (i === null ? i : (i + d + flat.length) % flat.length));
  }, [flat.length]);

  useEffect(() => {
    if (idx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [idx, close, go]);

  // Zoom ke titik yang di-tap
  const toggleZoom = (e: React.MouseEvent<HTMLImageElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    setZoom(z => {
      if (!z) requestAnimationFrame(() => {
        const el = scroller.current;
        if (el) { el.scrollLeft = fx * el.scrollWidth - el.clientWidth / 2; el.scrollTop = fy * el.scrollHeight - el.clientHeight / 2; }
      });
      return !z;
    });
  };

  if (flat.length === 0) {
    return <p className="text-sm text-gray-500 bg-gray-50 border border-dashed border-gray-300 rounded-lg p-4 text-center">Belum ada foto evidence.</p>;
  }

  const cur = idx === null ? null : flat[idx];
  // Indeks awal tiap grup di daftar datar (untuk navigasi lightbox antar grup)
  const visible = groups.filter(g => g.photos.length > 0);
  const starts = visible.map((_, gi) => visible.slice(0, gi).reduce((s, g) => s + g.photos.length, 0));

  return (
    <>
      {visible.map((g, gi) => (
        <div key={g.title} className="mb-4">
          <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">{g.title} <span className="font-normal">({g.photos.length})</span></h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {g.photos.map((p, pi) => {
              const i = starts[gi] + pi;
              return (
                <button key={p.url} type="button" onClick={() => setIdx(i)}
                  className="text-left bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm active:scale-[0.98] transition">
                  <img src={p.url} alt={p.label} loading="lazy" className="w-full aspect-[4/3] object-cover bg-gray-100" />
                  <div className="p-2">
                    <div className="text-xs font-bold text-gray-900 leading-tight">{p.label}</div>
                    {p.caption && <div className="text-[11px] text-gray-500 mt-0.5">{p.caption}</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {cur && (
        <div className="fixed inset-0 z-[1000] bg-black/95 flex flex-col" role="dialog" aria-modal="true" aria-label={cur.label}>
          <div className="flex items-center justify-between gap-2 p-3 text-white">
            <div className="min-w-0">
              <div className="font-bold text-sm truncate">{cur.label}</div>
              <div className="text-xs text-white/70 truncate">{cur.caption} · {idx! + 1}/{flat.length}</div>
            </div>
            <div className="flex gap-2 flex-none">
              <a href={cur.url} target="_blank" rel="noopener noreferrer" className="px-3 min-h-10 inline-flex items-center rounded-md bg-white/15 text-xs font-bold">Asli ↗</a>
              <button type="button" onClick={close} className="px-3 min-h-10 rounded-md bg-white/15 text-lg font-bold" aria-label="Tutup">✕</button>
            </div>
          </div>
          <div
            ref={scroller}
            className={`flex-1 overflow-auto ${zoom ? '' : 'flex items-center justify-center'}`}
            style={{ touchAction: zoom ? 'pan-x pan-y pinch-zoom' : 'pinch-zoom' }}
            onTouchStart={e => { touchX.current = zoom ? null : e.touches[0].clientX; }}
            onTouchEnd={e => {
              if (touchX.current === null) return;
              const dx = e.changedTouches[0].clientX - touchX.current;
              touchX.current = null;
              if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
            }}
          >
            <img
              src={cur.url} alt={cur.label} onClick={toggleZoom}
              className={zoom ? 'max-w-none w-[220%] sm:w-[160%] cursor-zoom-out' : 'max-w-full max-h-full object-contain cursor-zoom-in select-none'}
            />
          </div>
          <div className="flex items-center justify-between gap-2 p-3">
            <button type="button" onClick={() => go(-1)} className="flex-1 min-h-11 rounded-md bg-white/15 text-white font-bold">‹ Sebelumnya</button>
            <button type="button" onClick={() => setZoom(z => !z)} className="px-4 min-h-11 rounded-md bg-white/15 text-white font-bold">{zoom ? '－' : '＋'}</button>
            <button type="button" onClick={() => go(1)} className="flex-1 min-h-11 rounded-md bg-white/15 text-white font-bold">Berikutnya ›</button>
          </div>
        </div>
      )}
    </>
  );
}
