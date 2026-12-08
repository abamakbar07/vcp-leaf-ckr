// Kartu skor dashboard: nilai / total + progress bar + persen
import type { ReactNode } from 'react';

export const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export function StatCard({ title, sub, value, total, pct, color, note }: {
  title: string; sub: ReactNode; value: string; total?: string; pct?: number; color: string; note?: ReactNode;
}) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="text-[11px] font-bold uppercase text-gray-500">{title}</div>
      <div className="flex items-baseline gap-1 mt-0.5">
        <span className="text-2xl font-extrabold tabular-nums text-gray-900">{value}</span>
        {total && <span className="text-sm text-gray-500 tabular-nums">/ {total}</span>}
      </div>
      {pct !== undefined && (
        <div className="bg-gray-200 rounded h-2 overflow-hidden my-1.5"><div className="h-full" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: color }} /></div>
      )}
      <div className="flex justify-between gap-2 text-[11px] text-gray-500"><span>{sub}</span>{pct !== undefined && <strong style={{ color }}>{pct}%</strong>}</div>
      {note && <div className="text-[11px] text-red-600 font-semibold mt-1">{note}</div>}
    </div>
  );
}

export function Section({ title, actions, children, className = '' }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4 ${className}`}>
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <h2 className="font-bold text-gray-900">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

// Tabel TanStack memanggil Date.now() saat render di mode dev: Suspense supaya tidak ikut prerender (cacheComponents)
export const TableFallback = () => <div className="p-4 text-center text-xs text-gray-400">Memuat tabel...</div>;
