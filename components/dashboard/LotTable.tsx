'use client';
import { useMemo } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { StatusChip, type ChipTone } from '@/components/ui/status';
import type { LotRow, PickStatus } from '@/lib/dashboardData';

const TONE: Record<PickStatus, ChipTone> = { DONE: 'success', PARTIAL: 'progress', OPEN: 'neutral', OVER: 'error', 'DI LUAR ORDER': 'error' };
const STATUS_ORDER: PickStatus[] = ['DI LUAR ORDER', 'OVER', 'PARTIAL', 'OPEN', 'DONE'];

const col = createColumnHelper<LotRow>();
const fumLabel = (l: LotRow) => (l.fumExpired > 0 ? 'Lewat batas' : l.manualFlag === 'EXCEEDS_ELIGIBLE' ? 'Manual > stok valid' : l.fumUnknown > 0 ? 'Tidak diketahui' : 'OK');

export default function LotTable({ lots, pickingHasData, loading }: { lots: LotRow[]; pickingHasData: boolean; loading: boolean }) {
  const columns = useMemo(() => [
    col.accessor('lot', { header: 'LOT', meta: { filter: 'text', className: 'font-bold' } }),
    col.accessor('target', { header: 'Target', meta: { filter: 'range' } }),
    col.accessor('picked', {
      header: 'Picking', meta: { filter: 'range', className: 'font-bold' },
      cell: ({ row: { original: l } }) => <>{l.picked} <span className="font-normal text-mute">({l.pickedBoxes} bx{l.manual > 0 ? ` + ${l.manual} man` : ''})</span></>,
    }),
    col.accessor(l => +(l.picked - l.target).toFixed(2), {
      id: 'diff', header: 'Selisih Picking', meta: { filter: 'range' },
      cell: ({ getValue }) => {
        const diff = getValue();
        return <span className={`font-bold ${diff > 0.05 ? 'text-bad-ink' : diff < -0.05 ? 'text-warn-ink' : 'text-ok-ink'}`}>{pickingHasData ? (diff > 0 ? `+${diff}` : diff) : '-'}</span>;
      },
    }),
    col.accessor(fumLabel, {
      id: 'fum', header: 'Fumigasi (picking)', meta: { filter: 'select', selectOrder: ['Lewat batas', 'Manual > stok valid', 'Tidak diketahui', 'OK'] },
      sortingFn: (a, b) => (a.original.fumExpired - b.original.fumExpired) || (a.original.fumUnknown - b.original.fumUnknown),
      cell: ({ row: { original: l } }) => (
        <span className="flex flex-wrap gap-1">
          {l.fumExpired > 0 && <StatusChip tone="error">{l.fumExpired} box lewat batas</StatusChip>}
          {l.fumUnknown > 0 && <StatusChip tone="neutral">{l.fumUnknown} tidak diketahui</StatusChip>}
          {l.manualFlag === 'EXCEEDS_ELIGIBLE' && <StatusChip tone="warning">manual &gt; stok valid</StatusChip>}
          {l.fumExpired === 0 && l.fumUnknown === 0 && !l.manualFlag && <span className="text-mute">-</span>}
        </span>
      ),
    }),
    col.accessor('scanned', { header: 'Monitoring', meta: { filter: 'range' } }),
    col.accessor('loaded', { header: 'Loaded', meta: { filter: 'range', className: 'font-bold' } }),
    col.accessor('pickStatus', {
      header: 'Status Picking', meta: { filter: 'select', align: 'center', selectOrder: STATUS_ORDER },
      sortingFn: (a, b) => STATUS_ORDER.indexOf(a.original.pickStatus) - STATUS_ORDER.indexOf(b.original.pickStatus),
      cell: ({ getValue }) => <StatusChip tone={TONE[getValue()]}>{getValue()}</StatusChip>,
    }),
  ], [pickingHasData]);
  const table = useDataTable({ data: lots, columns, getRowId: l => l.lot });

  return <DataTable table={table} loading={loading} maxHeightClass="max-h-[520px]" tableClassName="w-full text-note" searchPlaceholder="Cari LOT / status... (pisah spasi = salah satu)" emptyText="Belum ada data LOT." />;
}
