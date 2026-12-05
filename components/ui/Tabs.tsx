'use client';
// Tab bar seragam (segmented) untuk semua halaman: scanner, inbound, inventory, dock, hioki.
import type { ReactNode } from 'react';

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
  /** Kelas warna saat aktif (default biru); mis. tab Loading scanner memakai oranye */
  activeClass?: string;
}

export function SegmentedTabs<K extends string>({ items, value, onChange, fullWidth = true, size = 'md', className = '', ariaLabel }: {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** true: tab membagi rata lebar penuh (layar HP/RF); false: selebar isi */
  fullWidth?: boolean;
  size?: 'md' | 'lg';
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${fullWidth ? 'flex' : 'inline-flex max-w-full'} overflow-x-auto rounded-lg border border-gray-200 bg-white shadow-sm divide-x divide-gray-200 ${className}`}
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
            className={`${fullWidth ? 'flex-1 px-2 text-center leading-tight' : 'whitespace-nowrap px-4'} flex min-w-0 items-center justify-center gap-1.5 py-1 font-bold transition ${
              size === 'lg' ? 'min-h-12 text-[11px] sm:text-xs' : 'min-h-11 text-xs'
            } ${active ? (item.activeClass ?? 'bg-blue-600 text-white') : 'bg-white text-gray-600 hover:bg-gray-100'}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
