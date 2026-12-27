'use client';
// Pilihan tema System / Light / Dark. Hanya dirender di menu yang dibuka user (bukan saat SSR),
// jadi membaca localStorage di initializer aman dari hydration mismatch.
import { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { readThemePref, setThemePref, type ThemePref } from '@/lib/theme';

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Otomatis', icon: Monitor },
  { value: 'light', label: 'Terang', icon: Sun },
  { value: 'dark', label: 'Gelap', icon: Moon },
];

export function ThemeToggle() {
  const [pref, setPref] = useState<ThemePref>(() => readThemePref());

  return (
    <div role="radiogroup" aria-label="Tema" className="grid grid-cols-3 border border-mute">
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = pref === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => { setPref(value); setThemePref(value); }}
            className={`flex min-h-tap items-center justify-center gap-1.5 text-note font-semibold -outline-offset-3 ${
              active ? 'bg-ink text-page' : 'text-ink hover:bg-soft'
            }`}
          >
            <Icon size={14} aria-hidden /> {label}
          </button>
        );
      })}
    </div>
  );
}
