'use client';
// Input total koli bongkar/muat + tombol simpan. Dipakai di panel kedatangan (security / checker) dan link evidence driver.
import { useState } from 'react';
import { TOTAL_KOLI_LABEL, fmtKoli, parseKoli } from '@/config/dockTimeslot';

interface Props {
  value: number | null;
  disabled?: boolean;
  /** "Bongkar" / "Muat" untuk label */
  verb: string;
  /** kecil = panel security, besar = halaman driver (tombol jempol) */
  size?: 'sm' | 'lg';
  /** info siapa / kapan terakhir mengisi (panel security) */
  meta?: string;
  onSave: (n: number | null) => Promise<boolean>;
}

const toText = (n: number | null) => (n === null ? '' : String(n));

export default function TotalKoliField({ value, disabled, verb, size = 'sm', meta, onSave }: Props) {
  const [text, setText] = useState(toText(value));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Nilai dari server berubah (mis. diisi pihak lain) -> ikut, kecuali sedang diketik (pola "adjust state during render")
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    if (parseKoli(text) === synced) setText(toText(value));
  }

  const parsed = parseKoli(text);
  const dirty = parsed !== value;

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (parsed === undefined) { setErr('Isi angka bulat (0 - 100.000).'); return; }
    if (!dirty) return;
    setBusy(true); setErr('');
    try { if (await onSave(parsed)) setText(toText(parsed)); } finally { setBusy(false); }
  };

  const lg = size === 'lg';
  return (
    <form onSubmit={save} className={lg ? 'space-y-2' : ''}>
      <label className="block">
        <span className={`block font-bold ${lg ? 'text-sm text-gray-800 mb-1' : 'text-[11px] text-gray-600 mb-0.5'}`}>
          {TOTAL_KOLI_LABEL} {verb.toLowerCase()}
        </span>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input value={text} disabled={disabled || busy} inputMode="numeric" enterKeyHint="done" placeholder="0"
              onChange={e => { setText(e.target.value.replace(/[^\d]/g, '').slice(0, 6)); setErr(''); }}
              className={`w-full rounded-md border border-gray-300 bg-white pr-12 font-extrabold tabular-nums disabled:bg-gray-100 ${lg ? 'min-h-14 px-3 text-2xl' : 'min-h-10 px-2 text-base'}`} />
            <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-bold ${lg ? 'text-sm' : 'text-xs'}`}>koli</span>
          </div>
          {!disabled && (
            <button type="submit" disabled={busy || !dirty}
              className={`flex-none rounded-md font-extrabold disabled:opacity-50 ${dirty ? 'bg-amber-600 text-white' : 'bg-gray-200 text-gray-600'} ${lg ? 'min-h-14 px-4 text-base' : 'min-h-10 px-3 text-xs'}`}>
              {busy ? '⏳' : dirty ? '💾 Simpan' : '✓ Tersimpan'}
            </button>
          )}
        </div>
      </label>
      {err && <p className="text-xs font-bold text-red-700 mt-1">{err}</p>}
      {!err && meta && value !== null && <p className="text-[11px] text-gray-500 mt-1">{fmtKoli(value)} · {meta}</p>}
    </form>
  );
}
