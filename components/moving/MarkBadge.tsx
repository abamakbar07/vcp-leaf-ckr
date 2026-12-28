// Tanda hasil scan (Sesuai plan / Tidak sesuai plan / Perlu cek / Manual), dipakai di layar scan dan report
import { StatusWord } from '@/components/dcc/ui';
import { FLAG_LABEL, isOffPlan, scanMark, type MovingFlag, type MovingMode } from '@/lib/moving';

export function MarkBadge({ mode, flags }: { mode: MovingMode; flags: MovingFlag[] }) {
  return (
    <span title={flags.map(f => FLAG_LABEL[f]).join(', ') || undefined} className="shrink-0">
      <StatusWord tone={isOffPlan(flags) ? 'error' : flags.length ? 'warning' : 'success'}>{scanMark(mode, flags)}</StatusWord>
    </span>
  );
}
