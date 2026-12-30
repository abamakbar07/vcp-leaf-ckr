// Penanda lokasi aktif di layar scan moving. Hitam di kedua tema: hijau, kuning, dan merah khusus untuk hasil scan.
import { Check, ChevronDown } from 'lucide-react';
import { LOCATION_CAPACITY } from '@/lib/moving';
import { fmtNum } from '@/components/dcc/ui';

/** Tinggi band tetap, supaya kolom scan (sticky) bisa menempel tepat di bawahnya */
export const BAND_HEIGHT = '5.5rem';

// Kode terpanjang di master 19 karakter: tetap satu baris di layar 360px, tidak pernah dipotong
const codeSize = (code: string) => (code.length <= 16 ? 'text-[1.875rem]' : code.length <= 19 ? 'text-[1.5rem]' : 'text-[1.25rem]');
const BLACK = 'bg-on-gold text-[#fff] dark:outline-2 dark:-outline-offset-2 dark:outline-[#fff]';

export function ActiveLocationBand({ code, fill, count, complete, picking, onToggle }: {
  code: string;
  /** Isi lokasi; null = tidak bisa dicek (tidak ada di IB terbaru), undefined = sedang dimuat */
  fill: number | null | undefined;
  /** Box yang di-scan ke lokasi ini di sesi ini, pengganti kalau isi lokasi tidak bisa dicek */
  count: number;
  complete: boolean; picking: boolean; onToggle: () => void;
}) {
  const box = 'sticky top-[var(--mv-top)] z-30 h-[var(--mv-band)]';
  if (!code) {
    return <div role="status" data-active-location="" className={`${box} grid place-items-center border-4 border-dashed border-ink bg-page px-3 text-center text-lead font-extrabold text-ink`}>Belum ada lokasi. Scan label lokasi dulu.</div>;
  }
  return (
    <div role="status" className={box}>
      <button key={code} type="button" onClick={onToggle} aria-expanded={picking} data-active-location={code}
        className={`flex h-full w-full animate-loc-change flex-col justify-center px-3 text-left ${BLACK}`}>
        <span className="flex w-full items-center justify-between gap-2 text-note font-bold">
          <span className="tracking-wide">LOKASI AKTIF</span>
          <span className="flex items-center gap-1 underline underline-offset-4">{picking ? 'Batal ganti' : 'Ganti'}<ChevronDown size={18} aria-hidden className={picking ? 'rotate-180' : ''} /></span>
        </span>
        <strong className={`block font-extrabold leading-tight tracking-tight [overflow-wrap:anywhere] ${codeSize(code)}`}>{code}</strong>
        <span className="flex w-full items-center justify-between gap-2 text-body font-bold tabular-nums">
          <span>{fill === undefined ? '...' : fill === null ? `${fmtNum(count)} box di-scan` : `${fmtNum(fill)} / ${LOCATION_CAPACITY} box`}</span>
          {complete && <span className="flex items-center gap-1"><Check size={18} strokeWidth={3} aria-hidden />Selesai</span>}
        </span>
      </button>
    </div>
  );
}

/** Versi ringkas di dalam dialog, yang menutupi band */
export function ActiveLocationPlate({ label, code }: { label: string; code: string }) {
  return (
    <div data-location-plate={code} className={`px-3 py-2 ${BLACK}`}>
      <p className="text-note font-bold tracking-wide">{label}</p>
      <p className={`font-extrabold leading-tight tracking-tight [overflow-wrap:anywhere] ${codeSize(code)}`}>{code}</p>
    </div>
  );
}
