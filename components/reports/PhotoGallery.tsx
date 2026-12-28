'use client';
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';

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
    return <p className="py-3 text-body text-mute">Belum ada foto bukti.</p>;
  }

  const cur = idx === null ? null : flat[idx];
  // Indeks awal tiap grup di daftar datar (untuk navigasi lightbox antar grup)
  const visible = groups.filter(g => g.photos.length > 0);
  const starts = visible.map((_, gi) => visible.slice(0, gi).reduce((s, g) => s + g.photos.length, 0));

  return (
    <>
      {visible.map((g, gi) => (
        <div key={g.title} className="mb-6">
          <h3 className="mb-2 break-after-avoid text-body font-bold">{g.title} <span className="font-normal text-mute">({g.photos.length})</span></h3>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 print:grid-cols-3">
            {g.photos.map((p, pi) => {
              const i = starts[gi] + pi;
              return (
                <button key={p.url} type="button" onClick={() => setIdx(i)}
                  className="report-keep self-start text-left">
                  <img src={p.url} alt={p.label} loading="lazy" className="aspect-[4/3] w-full bg-soft object-cover print:object-contain" />
                  <div className="pt-1.5">
                    <div className="break-words text-note font-bold">{p.label}</div>
                    {p.caption && <div className="mt-0.5 text-note text-mute tabular-nums">{p.caption}</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {cur && (
        <div className="report-no-print fixed inset-0 z-[1000] flex flex-col bg-black" role="dialog" aria-modal="true" aria-label={cur.label}>
          <div className="flex items-center justify-between gap-2 p-3 text-white">
            <div className="min-w-0">
              <div className="truncate text-body font-bold">{cur.label}</div>
              <div className="truncate text-note text-white/80">{cur.caption} · {idx! + 1}/{flat.length}</div>
            </div>
            <div className="flex gap-2 flex-none">
              <a href={cur.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-tap items-center gap-1.5 border border-white/70 px-3 text-note font-bold">Asli <ExternalLink size={16} aria-hidden /></a>
              <button type="button" onClick={close} className="inline-flex min-h-tap min-w-tap items-center justify-center border border-white/70" aria-label="Tutup"><X size={22} aria-hidden /></button>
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
            <button type="button" onClick={() => go(-1)} className="inline-flex min-h-act flex-1 items-center justify-center gap-1 border border-white/70 text-body font-bold text-white"><ChevronLeft size={20} aria-hidden /> Sebelumnya</button>
            <button type="button" onClick={() => setZoom(z => !z)} className="inline-flex min-h-act min-w-14 items-center justify-center border border-white/70 text-white" aria-label={zoom ? 'Perkecil' : 'Perbesar'}>{zoom ? <ZoomOut size={22} aria-hidden /> : <ZoomIn size={22} aria-hidden />}</button>
            <button type="button" onClick={() => go(1)} className="inline-flex min-h-act flex-1 items-center justify-center gap-1 border border-white/70 text-body font-bold text-white">Berikutnya <ChevronRight size={20} aria-hidden /></button>
          </div>
        </div>
      )}
    </>
  );
}
