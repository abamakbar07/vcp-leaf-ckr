'use client';
import { useMemo } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import type { LotRow, PickStatus } from '@/lib/dashboardData';

const BADGE: Record<PickStatus, string> = {
  DONE: 'bg-green-100 text-green-900', PARTIAL: 'bg-orange-100 text-orange-900', OPEN: 'bg-gray-200 text-gray-600',
  OVER: 'bg-red-100 text-red-800', 'DI LUAR ORDER': 'bg-red-100 text-red-800',
};
const STATUS_ORDER: PickStatus[] = ['DI LUAR ORDER', 'OVER', 'PARTIAL', 'OPEN', 'DONE'];

const col = createColumnHelper<LotRow>();
const fumLabel = (l: LotRow) => (l.fumExpired > 0 ? 'Lewat batas' : l.manualFlag === 'EXCEEDS_ELIGIBLE' ? 'Manual > stok valid' : l.fumUnknown > 0 ? 'Tidak diketahui' : 'OK');

export default function LotTable({ lots, pickingHasData }: { lots: LotRow[]; pickingHasData: boolean }) {
  const columns = useMemo(() => [
    col.accessor('lot', { header: 'LOT', meta: { filter: 'text', className: 'font-bold' } }),
    col.accessor('target', { header: 'Target', meta: { filter: 'range' } }),
    col.accessor('picked', {
      header: 'Picking', meta: { filter: 'range', className: 'text-blue-700 font-bold' },
      cell: ({ row: { original: l } }) => <>{l.picked} <span className="text-gray-400 font-normal">({l.pickedBoxes} bx{l.manual > 0 ? ` + ${l.manual} man` : ''})</span></>,
    }),
    col.accessor(l => +(l.picked - l.target).toFixed(2), {
      id: 'diff', header: 'Selisih Picking', meta: { filter: 'range' },
      cell: ({ getValue }) => {
        const diff = getValue();
        return <span className={`font-bold ${diff > 0.05 ? 'text-red-600' : diff < -0.05 ? 'text-orange-700' : 'text-green-700'}`}>{pickingHasData ? (diff > 0 ? `+${diff}` : diff) : '-'}</span>;
      },
    }),
    col.accessor(fumLabel, {
      id: 'fum', header: 'Fumigasi (picking)', meta: { filter: 'select', className: 'text-[11px]', selectOrder: ['Lewat batas', 'Manual > stok valid', 'Tidak diketahui', 'OK'] },
      sortingFn: (a, b) => (a.original.fumExpired - b.original.fumExpired) || (a.original.fumUnknown - b.original.fumUnknown),
      cell: ({ row: { original: l } }) => (
        <>
          {l.fumExpired > 0 && <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 font-extrabold mr-1">✗ {l.fumExpired} &gt; batas</span>}
          {l.fumUnknown > 0 && <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 font-bold mr-1">? {l.fumUnknown}</span>}
          {l.manualFlag === 'EXCEEDS_ELIGIBLE' && <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 font-bold">manual &gt; stok valid</span>}
          {l.fumExpired === 0 && l.fumUnknown === 0 && !l.manualFlag && <span className="text-gray-300">—</span>}
        </>
      ),
    }),
    col.accessor('scanned', { header: 'Monitoring', meta: { filter: 'range' } }),
    col.accessor('loaded', { header: 'Loaded', meta: { filter: 'range', className: 'text-orange-700 font-bold' } }),
    col.accessor('pickStatus', {
      header: 'Status Picking', meta: { filter: 'select', align: 'center', selectOrder: STATUS_ORDER },
      sortingFn: (a, b) => STATUS_ORDER.indexOf(a.original.pickStatus) - STATUS_ORDER.indexOf(b.original.pickStatus),
      cell: ({ getValue }) => <span className={`inline-block px-2 py-1 rounded-md text-[11px] font-extrabold ${BADGE[getValue()]}`}>{getValue()}</span>,
    }),
  ], [pickingHasData]);
  const table = useDataTable({ data: lots, columns, getRowId: l => l.lot });

  return <DataTable table={table} maxHeightClass="max-h-[420px]" searchPlaceholder="Cari LOT / status... (pisah spasi = salah satu)" emptyText="Belum ada data LOT." />;
}
