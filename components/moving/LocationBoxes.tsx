'use client';
// Daftar "Box di lokasi ini": semua box yang di-scan ke lokasi aktif (bukan hanya 30 terakhir), bisa dicari dan dibatalkan.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { BTN_SECONDARY, FIELD } from '@/components/ui/styles';
import { DccCard, ICON_BTN, StatusWord, fmtDateTime, fmtNum } from '@/components/dcc/ui';
import type { MovingLocationScans, MovingMode, MovingScan } from '@/lib/moving';
import { MarkBadge } from './MarkBadge';

const PAGE = 50;
const RELOAD_MAX = 1000;

interface Loaded extends MovingLocationScans { dest: string; q: string }

const hit = (s: MovingScan, dest: string, q: string) => s.dest_location === dest && s.serial_no.includes(q);

/** rev berubah = data sesi dimuat ulang dari server, jadi daftar ini ikut dimuat ulang */
export function useLocationBoxes(jobId: number, dest: string, rev: number) {
  const [data, setData] = useState<Loaded | null>(null);
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const shown = useRef<Loaded | null>(null);
  // Scan yang tersimpan selagi daftar dimuat, belum tentu ada di jawaban server
  const added = useRef<{ row: MovingScan; fill: number | null }[]>([]);
  useEffect(() => { shown.current = data; }, [data]);

  useEffect(() => {
    const t = setTimeout(() => setQ(input.trim().toUpperCase()), 300);
    return () => clearTimeout(t);
  }, [input]);

  const fetchPage = useCallback(async (more: boolean) => {
    const n = ++seq.current;
    if (!dest) { setData(null); return; }
    const cur = shown.current?.dest === dest && shown.current.q === q ? shown.current : null;
    const offset = more ? cur?.scans.length ?? 0 : 0;
    const limit = more ? PAGE : Math.min(RELOAD_MAX, Math.max(PAGE, cur?.scans.length ?? 0));
    if (!more) added.current = [];
    setLoading(true);
    try {
      const r = await api<MovingLocationScans>(`/api/moving/jobs/${jobId}/scans?${new URLSearchParams({ dest, q, offset: String(offset), limit: String(limit) })}`);
      if (n !== seq.current) return;
      setError('');
      if (more) {
        setData(d => {
          if (!d) return d;
          const have = new Set(d.scans.map(s => s.id));
          return { ...d, scans: [...d.scans, ...r.scans.filter(s => !have.has(s.id))] };
        });
        return;
      }
      const have = new Set(r.scans.map(s => s.id));
      // Saat mencari, box yang tidak ada di jawaban bisa jadi hanya tidak cocok: jangan dihitung dua kali
      const late = q ? [] : added.current.filter(a => a.row.dest_location === dest && !have.has(a.row.id));
      setData({
        dest, q, scans: [...late.map(a => a.row).reverse(), ...r.scans], total: r.total + late.length, matched: r.matched + late.length,
        fill: late.length ? late[late.length - 1].fill ?? r.fill : r.fill,
      });
    } catch (e) { if (n === seq.current) setError((e as Error).message); } finally { if (n === seq.current) setLoading(false); }
  }, [jobId, dest, q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchPage(false); }, [fetchPage, rev]);

  /** Box baru tersimpan: langsung masuk daftar tanpa permintaan tambahan ke server */
  const add = useCallback((row: MovingScan, fill: number | null) => {
    added.current.push({ row, fill });
    setData(d => {
      if (!d || d.dest !== row.dest_location || d.scans.some(s => s.id === row.id)) return d;
      const match = hit(row, d.dest, d.q);
      return { ...d, scans: match ? [row, ...d.scans] : d.scans, total: d.total + 1, matched: d.matched + (match ? 1 : 0), fill: fill ?? d.fill };
    });
  }, []);

  const clearSearch = useCallback(() => { setInput(''); setQ(''); }, []);

  return { data: data?.dest === dest ? data : null, input, setInput, clearSearch, error, loading, add, more: () => void fetchPage(true), retry: () => void fetchPage(false) };
}

/** Satu box + tombol batalkan, dipakai juga di "Scan terakhir" */
export function ScanRow({ s, mode, disabled, showDest, onUndo }: { s: MovingScan; mode: MovingMode; disabled: boolean; showDest: boolean; onUndo: (s: MovingScan) => void }) {
  return (
    <li className="flex items-center gap-1 border-b border-line py-1.5">
      <div className="min-w-0 flex-1 text-note">
        <div className="font-mono font-bold [overflow-wrap:anywhere]">{s.serial_no}</div>
        <div className="text-mute">{s.sku ?? 'SKU tidak diketahui'}{showDest ? ` · ke ${s.dest_location}` : ''} · {fmtDateTime(s.scanned_at)}{s.scanned_by ? ` · ${s.scanned_by}` : ''}</div>
        <MarkBadge mode={mode} flags={s.flags} />
      </div>
      <button type="button" disabled={disabled} onClick={() => onUndo(s)} aria-label={`Batalkan scan ${s.serial_no}`} title="Batalkan scan" className={ICON_BTN}><Undo2 size={20} aria-hidden /></button>
    </li>
  );
}

export function LocationBoxes({ boxes, mode, disabled, onUndo }: { boxes: ReturnType<typeof useLocationBoxes>; mode: MovingMode; disabled: boolean; onUndo: (s: MovingScan) => void }) {
  const { data, input, setInput, error, loading, more, retry } = boxes;
  return (
    <DccCard title={`Box di lokasi ini${data ? ` (${fmtNum(data.total)})` : ''}`}>
      {(input || (data && data.total > 0)) && (
        <input value={input} onChange={e => setInput(e.target.value)} maxLength={80} placeholder="Cari SN" aria-label="Cari SN di lokasi ini" autoComplete="off"
          // Enter dari scanner: lepas fokus, supaya scan berikutnya masuk ke kolom scan dan bukan ke pencarian
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} className={`${FIELD} mb-1`} />
      )}
      {error ? (
        <div className="flex flex-wrap items-center gap-3"><StatusWord tone="error">{error}</StatusWord><button type="button" onClick={retry} className={BTN_SECONDARY}>Coba lagi</button></div>
      ) : !data ? <p className="text-note text-mute">Memuat...</p> : data.scans.length === 0 ? (
        <p className="text-note text-mute">{data.q ? 'SN ini belum ada di lokasi ini. Pencarian tidak menyimpan scan.' : 'Belum ada box di-scan ke lokasi ini.'}</p>
      ) : (
        <>
          <ul className="max-h-[60vh] overflow-y-auto">{data.scans.map(s => <ScanRow key={s.id} s={s} mode={mode} disabled={disabled} showDest={false} onUndo={onUndo} />)}</ul>
          {data.scans.length < data.matched && <button type="button" disabled={loading} onClick={more} className={`${BTN_SECONDARY} mt-2 w-full`}>Tampilkan lagi ({fmtNum(data.matched - data.scans.length)} box)</button>}
        </>
      )}
    </DccCard>
  );
}
