'use client';
// Panggung scan ketiga tab scanner: panel hasil (setengah layar) + kolom scan yang menempel di atas saat halaman digulir.
// Hanya tampilan: isi pesan dan pemrosesan scan ada di tab masing-masing.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Check, ChevronDown, Keyboard, X } from 'lucide-react';
import { STATUS_BLOCK, StatusIcon, plainText } from '@/components/ui/status';
import type { ScanNote, ScanResult } from './types';

/** Isi panel sebelum ada scan: sisa pekerjaan, atau pesan (mis. sedang memuat) kalau angkanya belum ada */
export interface ScanIdle { left?: number; unit?: string; note: string; pct?: number }

export function ProgressBar({ pct, className = '' }: { pct: number; className?: string }) {
  return (
    <div className={`h-3 bg-track ${className}`}>
      <div className={`h-full ${pct >= 100 ? 'bg-ok-ink' : 'bg-ink'}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

function Message({ note, className = '' }: { note: ScanNote; className?: string }) {
  return <span data-msg data-tone={note.type} className={`min-w-0 whitespace-pre-line [overflow-wrap:anywhere] ${className}`}>{plainText(note.msg)}</span>;
}

function Others({ items }: { items: ScanNote[] }) {
  return items.map((n, i) => (
    <p key={i} className="mt-2 flex gap-2 border-t border-current pt-2 text-body font-bold"><StatusIcon tone={n.type} size={22} /><Message note={n} /></p>
  ));
}

function ResultPanel({ result, idle, onClear }: { result: ScanResult | null; idle: ScanIdle; onClear: () => void }) {
  if (result) {
    const [main, ...others] = result.items;
    return (
      <div role={main.type === 'error' ? 'alert' : 'status'} data-scan-result data-seq={result.seq} onClick={onClear}
        className={`relative h-full overflow-y-auto ${STATUS_BLOCK[main.type]}`}>
        <div key={result.seq} className="flex min-h-full flex-col justify-center p-4 motion-safe:animate-pop">
          <div className="flex items-center gap-4">
            <StatusIcon tone={main.type} size={main.mark ? 92 : 64} />
            {main.mark ? (
              <div className="min-w-0">
                <p className="text-[1.75rem] font-extrabold leading-[1.05]">{main.mark.word}</p>
                <p className="mt-1.5 text-title font-bold tabular-nums [overflow-wrap:anywhere]">{main.mark.box}</p>
              </div>
            ) : <Message note={main} className="text-title font-extrabold" />}
          </div>
          {main.mark && <p className="mt-3 text-lead font-semibold"><Message note={main} /></p>}
          <Others items={others} />
        </div>
        <button type="button" aria-label="Tutup hasil" className="absolute right-0 top-0 grid h-12 w-12 place-items-center -outline-offset-4"><X size={26} aria-hidden /></button>
      </div>
    );
  }
  const { left, unit, note, pct } = idle;
  if (left === undefined) return <div role="status" className="grid h-full place-items-center bg-soft p-6 text-center text-title font-bold">{note}</div>;
  const size = String(left).length <= 3 ? 'text-[7rem]' : String(left).length <= 5 ? 'text-[5rem]' : 'text-[3.5rem]';
  return (
    <div className="flex h-full flex-col justify-center bg-soft px-4 py-3">
      {left <= 0 ? (
        <p className="flex items-center gap-4 text-[2.5rem] font-extrabold leading-none text-ok-ink"><Check size={92} strokeWidth={3} aria-hidden className="shrink-0" />Lengkap</p>
      ) : (
        <p className="flex items-baseline gap-3 font-extrabold tabular-nums">
          <span className={`${size} leading-[0.85] tracking-tighter`}>{left.toLocaleString('id-ID')}</span>
          <span className="text-head">{unit}</span>
        </p>
      )}
      <p className="mt-4 text-lead font-semibold tabular-nums">{note}</p>
      {pct !== undefined && <ProgressBar pct={pct} className="mt-2" />}
    </div>
  );
}

/** Pengganti panel saat panel tidak terlihat (halaman digulir, atau pilihan sedang dibuka) */
function ResultStrip({ result, onClear }: { result: ScanResult; onClear: () => void }) {
  const [main, ...others] = result.items;
  return (
    <div role={main.type === 'error' ? 'alert' : 'status'} data-scan-result data-seq={result.seq} onClick={onClear}
      className={`max-h-[40svh] overflow-y-auto px-3 py-2.5 ${STATUS_BLOCK[main.type]}`}>
      <div className="flex items-center gap-3">
        <StatusIcon tone={main.type} size={40} />
        <div className="min-w-0 flex-1">
          {main.mark && <p className="text-lead font-extrabold">{main.mark.word} · {main.mark.box}</p>}
          <Message note={main} className={`block ${main.mark ? 'text-note font-semibold' : 'text-body font-bold'}`} />
        </div>
        <button type="button" aria-label="Tutup hasil" className="-my-1 -mr-2 grid h-11 w-11 flex-none place-items-center"><X size={24} aria-hidden /></button>
      </div>
      <Others items={others} />
    </div>
  );
}

interface StageProps {
  result: ScanResult | null;
  onClear: () => void;
  idle: ScanIdle;
  /** false = pilihan (WH, tanggal, PO) sedang dibuka: panel digeser, hasil tampil ringkas di atas kolom scan */
  showPanel: boolean;
  /** false = mode tanpa scan (isi manual); kolom tetap terpasang tapi tersembunyi */
  showField?: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  placeholder: string;
  label: string;
  autoFocus?: boolean;
  /** Daftar belum tersimpan + jumlah yang sedang dikirim: selalu bersama kolom scan */
  backlog: ReactNode;
}

export default function ScanStage({ result, onClear, idle, showPanel, showField = true, inputRef, onKeyDown, placeholder, label, autoFocus, backlog }: StageProps) {
  const [keyboardOn, setKeyboardOn] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelSeen, setPanelSeen] = useState(true);
  const panel = showPanel && showField;
  useEffect(() => {
    const el = panelRef.current;
    if (!panel || !el) return;
    const io = new IntersectionObserver(es => setPanelSeen(es[es.length - 1].intersectionRatio >= 0.5), { threshold: [0, 0.5, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, [panel]);

  const toggleKeyboard = () => {
    setKeyboardOn(v => !v);
    setTimeout(() => { inputRef.current?.blur(); inputRef.current?.focus(); }, 0);
  };
  const strip = result && (!panel || !panelSeen);

  return (
    <>
      {panel && <div ref={panelRef} className="h-[var(--scan-panel-h,45svh)] min-h-[var(--scan-panel-min,15.5rem)] max-h-[26rem]"><ResultPanel result={result} idle={idle} onClear={onClear} /></div>}
      <div className="sticky top-[var(--app-header-h)] z-30">
        {strip && <ResultStrip result={result} onClear={onClear} />}
        <div className={showField || backlog ? 'bg-gold p-2 text-on-gold' : 'hidden'}>
          <div className={showField ? 'flex gap-2' : 'hidden'}>
            <input
              ref={inputRef}
              type="text"
              onKeyDown={onKeyDown}
              inputMode={keyboardOn ? 'text' : 'none'}
              autoFocus={autoFocus}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder={placeholder}
              aria-label={label}
              className="h-15 min-w-0 flex-1 border-[3px] border-on-gold bg-[#fff] px-2 text-center font-mono text-xl font-bold text-on-gold caret-on-gold placeholder:text-[#5c554f] focus:shadow-[0_0_0_2px_#fff] focus:outline-none"
            />
            <button type="button" onClick={toggleKeyboard} aria-pressed={keyboardOn} aria-label="Keyboard layar"
              className={`grid h-15 w-15 flex-none place-items-center border-[3px] border-on-gold ${keyboardOn ? 'bg-on-gold text-gold' : ''}`}>
              <Keyboard size={28} aria-hidden />
            </button>
          </div>
          {backlog}
        </div>
      </div>
    </>
  );
}

/** Pilihan yang sudah lengkap, diringkas satu baris. Diketuk = buka / tutup kolom pilihannya. */
export function PickSummary({ main, rest, open, onToggle }: { main: string; rest: string; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} data-pick-summary
      className="flex min-h-12 w-full items-center gap-2 border-b border-line px-3 text-left -outline-offset-4 hover:bg-soft">
      <span className="min-w-0 flex-1 truncate"><strong className="text-body font-extrabold">{main}</strong> <span className="text-note text-mute">{rest}</span></span>
      <span className="flex flex-none items-center gap-1 text-note font-bold underline underline-offset-4">{open ? 'Tutup' : 'Ganti'}</span>
      <ChevronDown size={20} aria-hidden className={`flex-none ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

export function PickField({ label, value, onChange, disabled, options, empty, className = '' }: {
  label: string; value: string; onChange: (v: string) => void; disabled?: boolean;
  options: { value: string; label: string }[]; empty: string; className?: string;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label className="mb-1 block text-note font-semibold text-mute">{label}</label>
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}
        className="min-h-12 w-full border-2 border-ink bg-page px-2 text-body font-bold text-ink disabled:border-line disabled:text-mute">
        <option value="">{empty}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Status LOT: ikon + kata, tidak hanya warna */
export function LotStatus({ tone, children }: { tone: 'done' | 'part' | 'open' | 'bad'; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-note font-bold ${
      tone === 'done' ? 'text-ok-ink' : tone === 'bad' ? 'text-bad-ink' : tone === 'part' ? 'text-warn-ink' : 'text-mute'}`}>
      {tone === 'done' ? <Check size={18} strokeWidth={3} aria-hidden /> : tone === 'bad' ? <StatusIcon tone="warning" size={17} /> : (
        <span aria-hidden className={`h-3 w-3 border-2 border-current ${tone === 'part' ? 'bg-[linear-gradient(0deg,currentColor_50%,transparent_50%)]' : ''}`} />
      )}
      {children}
    </span>
  );
}
