// Tanda hasil scan (Sesuai plan / Tidak sesuai plan / Perlu cek / Manual), dipakai di layar scan dan report
import { FLAG_LABEL, isOffPlan, scanMark, type MovingFlag, type MovingMode } from '@/lib/moving';

export function MarkBadge({ mode, flags }: { mode: MovingMode; flags: MovingFlag[] }) {
  const cls = isOffPlan(flags) ? 'bg-red-600 text-white' : flags.length ? 'bg-amber-300 text-gray-900' : 'bg-green-600 text-white';
  return <span title={flags.map(f => FLAG_LABEL[f]).join(', ') || undefined} className={`inline-block shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${cls}`}>{scanMark(mode, flags)}</span>;
}
