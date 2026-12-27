'use client';
// Tab bar seragam (teks + garis bawah emas) untuk semua halaman: scanner, inbound, inventory, dashboard, dock, hioki.
import type { ReactNode } from 'react';

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
}

export function SegmentedTabs<K extends string>({ items, value, onChange, fullWidth = true, size = 'md', className = '', ariaLabel }: {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** true: tab membagi rata lebar penuh (layar HP/RF), lebih dari 3 tab digeser menyamping; false: selebar isi */
  fullWidth?: boolean;
  /** lg: huruf besar, untuk 2-3 tab di layar scan */
  size?: 'md' | 'lg';
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${fullWidth ? 'flex' : 'inline-flex max-w-full'} overflow-x-auto border-b border-line ${className}`}
    >
      {items.map(item => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={`${!fullWidth ? 'whitespace-nowrap px-4' : items.length > 3 ? 'min-w-max flex-1 whitespace-nowrap px-3' : 'min-w-min flex-1 flex-wrap px-1 text-center leading-tight'} flex items-center justify-center gap-1.5 border-b-4 pt-1 -outline-offset-4 ${
              size === 'lg' ? 'min-h-12 text-note min-[380px]:text-body' : 'min-h-12 text-xs sm:text-note'
            } ${active ? 'border-gold font-extrabold text-ink' : 'border-transparent font-semibold text-mute hover:text-ink'}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
