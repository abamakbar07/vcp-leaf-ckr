'use client';
// Pilihan tema System / Light / Dark. Hanya dirender di menu yang dibuka user (bukan saat SSR),
// jadi membaca localStorage di initializer aman dari hydration mismatch.
import { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { readThemePref, setThemePref, type ThemePref } from '@/lib/theme';

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

export function ThemeToggle() {
  const [pref, setPref] = useState<ThemePref>(() => readThemePref());

  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = pref === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => { setPref(value); setThemePref(value); }}
            className={`flex min-h-9 items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition ${
              active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon size={14} aria-hidden /> {label}
          </button>
        );
      })}
    </div>
  );
}
