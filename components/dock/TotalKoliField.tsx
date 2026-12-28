'use client';
// Input total koli bongkar/muat + tombol simpan. Dipakai di panel kedatangan (security / checker) dan link evidence driver.
import { useState } from 'react';
import { BTN_PRIMARY } from '@/components/ui/styles';
import { StatusWord } from '@/components/dcc/ui';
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
    <form onSubmit={save}>
      <label className="block">
        <span className={`mb-1 block font-semibold ${lg ? 'text-body' : 'text-note text-mute'}`}>{TOTAL_KOLI_LABEL} {verb.toLowerCase()}</span>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input value={text} disabled={disabled || busy} inputMode="numeric" enterKeyHint="done" placeholder="0"
              onChange={e => { setText(e.target.value.replace(/[^\d]/g, '').slice(0, 6)); setErr(''); }}
              className={`w-full border-2 border-ink bg-page pl-3 pr-14 font-extrabold tabular-nums disabled:border-line disabled:bg-soft ${lg ? 'min-h-act text-head' : 'min-h-12 text-lead'}`} />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-note font-semibold text-mute">koli</span>
          </div>
          {!disabled && (dirty || busy ? (
            <button type="submit" disabled={busy} className={`${BTN_PRIMARY} shrink-0 !px-4 ${lg ? '!min-h-act !text-body' : '!min-h-12'}`}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
          ) : value !== null && <StatusWord tone="success" className="shrink-0">Tersimpan</StatusWord>)}
        </div>
      </label>
      {err && <div role="alert" className="mt-1"><StatusWord tone="error">{err}</StatusWord></div>}
      {!err && meta && value !== null && <p className="mt-1 text-note text-mute">{fmtKoli(value)} · {meta}</p>}
    </form>
  );
}
