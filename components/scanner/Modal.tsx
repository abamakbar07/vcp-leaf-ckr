'use client';
import { ReactNode, useId } from 'react';

interface ModalProps {
  title: ReactNode;
  onClose?: () => void;
  /** warning: butuh keputusan operator, seluruh lembar kuning */
  tone?: 'plain' | 'warning';
  wide?: boolean; // max-w-2xl untuk form panjang
  children: ReactNode;
}

// Bottom sheet di HP, centered di layar lebar
export default function Modal({ title, onClose, tone = 'plain', wide = false, children }: ModalProps) {
  const id = useId();
  const warn = tone === 'warning';
  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/70 sm:p-4" data-dialog>
      <div role="dialog" aria-modal="true" aria-labelledby={id}
        className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[92vh] overflow-y-auto border-t-4 ${warn ? 'border-on-gold bg-warn text-on-gold' : 'border-ink bg-page text-ink'}`}>
        <div className={`sticky top-0 z-10 flex min-h-14 items-center justify-between gap-2 pl-4 ${warn ? 'bg-warn pr-4 pt-3' : 'border-b border-line bg-page pr-1'}`}>
          <h2 id={id} className="min-w-0 break-words text-title font-extrabold">{title}</h2>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Tutup" className="h-12 w-12 flex-none text-title font-bold hover:bg-soft">
              X
            </button>
          )}
        </div>
        <div className="p-4 pt-3">{children}</div>
      </div>
    </div>
  );
}
