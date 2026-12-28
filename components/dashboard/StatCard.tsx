'use client';
// Potongan bersama dashboard: angka skor, bagian halaman, daftar "Perlu perhatian"
import { useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Meter, StatusChip, StatusIcon } from '@/components/ui/status';
import { BTN_SECONDARY, SECTION_TITLE } from '@/components/ui/styles';

export const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** Nilai / total + bar + persen. `value` kosong (data belum ada) ditulis "-", bukan 0. */
export function StatCard({ title, sub, value, total, pct, note, ready = true }: {
  title: string; sub: ReactNode; value: string; total?: string; pct?: number; note?: ReactNode; ready?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col border-t-2 border-ink pt-1.5">
      <div className="text-note font-bold">{title}</div>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1">
        <span className="text-head font-extrabold tabular-nums">{ready ? value : '-'}</span>
        {ready && total && <span className="text-note text-mute tabular-nums">/ {total}</span>}
        {ready && pct !== undefined && <strong className="ml-auto text-body tabular-nums">{pct}%</strong>}
      </div>
      {pct !== undefined && <Meter value={ready ? pct : 0} total={100} className="my-1 h-2" />}
      {ready && <div className="text-note text-mute">{sub}</div>}
      {ready && note && <div className="mt-1 flex items-start gap-1 text-note font-bold text-bad-ink"><TriangleAlert size={16} aria-hidden className="mt-px shrink-0" />{note}</div>}
    </div>
  );
}

export function Section({ title, hint, actions, children, className = '' }: { title: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`mb-8 ${className}`}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-b-[3px] border-ink pb-1.5">
        <h2 className="text-lead font-extrabold">{title}</h2>
        {actions}
      </div>
      {hint && <p className="mb-3 max-w-[80ch] text-note text-mute">{hint}</p>}
      {children}
    </section>
  );
}

export interface AttentionItem { level: 'error' | 'warning'; text: string; area?: string }

const FIRST = 5;

/** Yang harus ditindak lebih dulu. `ready` false = data belum / gagal dimuat: jangan sampai terbaca "tidak ada masalah". */
export function Attention({ items, ready, loading, className = '' }: { items: AttentionItem[]; ready: boolean; loading: boolean; className?: string }) {
  const [all, setAll] = useState(false);
  // Error dulu (urutan asal tetap di dalam tiap tingkat), supaya tidak ada yang tersembunyi di balik peringatan
  const sorted = [...items].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  const shown = all ? sorted : sorted.slice(0, FIRST);
  return (
    <section className={`mb-8 ${className}`} aria-label="Perlu perhatian">
      <h2 className={`${SECTION_TITLE} flex items-baseline justify-between`}>
        Perlu perhatian {items.length > 0 && <span className="tabular-nums">{items.length}</span>}
      </h2>
      {items.length > 0 && (
        <ul>
          {shown.map((a, i) => (
            <li key={i} className="flex items-start gap-2.5 border-b border-line py-2.5 text-body font-semibold">
              <span className={`mt-px grid h-6 w-6 shrink-0 place-items-center ${a.level === 'error' ? 'bg-bad text-on-status' : 'bg-warn text-on-gold'}`}>
                <StatusIcon tone={a.level} size={15} />
              </span>
              <span className="min-w-0 flex-1 break-words">
                {a.area && <span className="mr-1.5 font-extrabold">{a.area}:</span>}{a.text}
              </span>
            </li>
          ))}
        </ul>
      )}
      {items.length > FIRST && (
        <button type="button" onClick={() => setAll(v => !v)} aria-expanded={all} className={`${BTN_SECONDARY} mt-2`}>
          {all ? 'Ringkas' : `Tampilkan semua (${items.length})`}
        </button>
      )}
      {!ready ? <p className="py-3 text-note font-semibold text-mute">{loading ? 'Memuat data...' : 'Data belum lengkap, jadi daftar ini belum bisa dipastikan. Tekan muat ulang.'}</p>
        : items.length === 0 && <p className="flex items-center gap-2 py-3 text-body font-semibold text-ok-ink"><StatusIcon tone="success" /> Tidak ada hal yang perlu perhatian pada tanggal ini.</p>}
    </section>
  );
}

/** Tanda kecil dokumen / kendaraan dari hari sebelumnya */
export const CarryOver = ({ date, title }: { date: string; title: string }) => <StatusChip tone="warning" title={title} className="ml-1.5">H-{date.slice(5)}</StatusChip>;

// Tabel TanStack memanggil Date.now() saat render di mode dev: Suspense supaya tidak ikut prerender (cacheComponents)
export const TableFallback = () => <div className="p-4 text-center text-note text-mute">Memuat tabel...</div>;
