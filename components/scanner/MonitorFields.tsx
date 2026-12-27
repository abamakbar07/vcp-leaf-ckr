'use client';
// Komponen kecil bersama untuk form monitoring (staging di tab Monitoring, pre-loading di tab Loading)

import { Camera, Check, Circle } from 'lucide-react';

export function MonitorPhotoField({ label, saved, picked, onPick }: {
  label: string; saved?: string | null; picked: File | null; onPick: (f: File | null) => void;
}) {
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between mb-1">
        <label className="text-note font-semibold text-mute">{label}</label>
        {saved && !picked && <span className="flex items-center gap-1 text-note font-bold text-ok-ink"><Check size={16} strokeWidth={3} aria-hidden /> Sudah ada</span>}
        {picked && <span className="text-note font-bold">Siap disimpan</span>}
      </div>
      <div className="flex items-center gap-2">
        {saved && !picked && (
          <a href={saved} target="_blank" rel="noreferrer" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={saved} alt={label} className="w-14 h-14 object-cover border border-line" />
          </a>
        )}
        <label className={`flex-1 min-h-12 min-w-0 flex items-center gap-2.5 text-note font-bold border-2 cursor-pointer px-3 focus-within:outline-3 focus-within:outline-focus ${
          picked ? 'border-ink bg-soft' : 'border-mute'}`}>
          <Camera size={22} aria-hidden className="shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{picked ? picked.name : saved ? 'Ganti foto' : 'Ambil foto'}</span>
          <input type="file" accept="image/*" capture="environment" className="hidden"
            onChange={e => onPick(e.target.files?.[0] || null)} />
        </label>
      </div>
    </div>
  );
}

export function StepBadge({ done }: { done: boolean }) {
  return (
    <span className={`inline-flex flex-none items-center gap-1 text-note font-extrabold ${done ? 'text-ok-ink' : 'text-mute'}`}>
      {done ? <Check size={18} strokeWidth={3} aria-hidden /> : <Circle size={16} aria-hidden />} {done ? 'Lengkap' : 'Belum'}
    </span>
  );
}
