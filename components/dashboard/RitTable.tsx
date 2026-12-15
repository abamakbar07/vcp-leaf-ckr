'use client';
import { useMemo } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import type { RitRow } from '@/lib/dashboardData';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import type { ToastType } from '@/components/ui/Toast';

const col = createColumnHelper<RitRow>();
const pct = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);
const photoLabel = (r: RitRow) => (!r.dispatch ? 'Belum ada armada' : r.dispatch.photos === 4 ? 'Lengkap' : 'Foto kurang');

export default function RitTable({ rits, activeRit, notify }: { rits: RitRow[]; activeRit: string; notify: (msg: string, type?: ToastType) => void }) {
  const columns = useMemo(() => [
    col.accessor('rit', { header: 'RIT / ETA', meta: { filter: 'select', className: 'font-extrabold' } }),
    col.accessor('wh', { header: 'WH', meta: { filter: 'select' } }),
    col.accessor('poCount', { header: 'PO', meta: { filter: 'range' } }),
    col.accessor(r => pct(r.groupingDone, r.poCount), {
      id: 'grouping', header: 'Grouping', meta: { filter: 'range', label: 'Grouping (%)' },
      cell: ({ row: { original: r } }) => `${r.groupingDone}/${r.poCount}`,
    }),
    col.accessor(r => pct(r.qcDone, r.poCount), {
      id: 'qc', header: 'QC', meta: { filter: 'range', label: 'QC (%)' },
      cell: ({ row: { original: r } }) => `${r.qcDone}/${r.poCount}`,
    }),
    col.accessor(r => pct(r.scanned, r.target), {
      id: 'scan', header: 'Scan / Target', meta: { filter: 'range', label: 'Scan (%)', className: 'tabular-nums' },
      cell: ({ row: { original: r } }) => `${+r.scanned.toFixed(1)} / ${+r.target.toFixed(1)}`,
    }),
    col.accessor(r => pct(r.loaded, r.target), {
      id: 'loaded', header: 'Loaded', meta: { filter: 'range', label: 'Loaded (%)', className: 'tabular-nums' },
      cell: ({ row: { original: r }, getValue }) => <span className={`font-bold ${getValue() >= 100 ? 'text-green-700' : 'text-orange-700'}`}>{+r.loaded.toFixed(1)} ({getValue()}%)</span>,
    }),
    col.accessor(r => (r.dispatch ? `${r.dispatch.ritNumber} ${r.dispatch.vehicle}` : ''), {
      id: 'armada', header: 'Armada', meta: { filter: 'text' },
      cell: ({ row: { original: r } }) => (r.dispatch ? <>{r.dispatch.ritNumber} · <strong>{r.dispatch.vehicle}</strong></> : <span className="text-gray-400">belum ada</span>),
    }),
    col.accessor(photoLabel, {
      id: 'photos', header: 'Foto Dispatch', meta: { filter: 'select', selectOrder: ['Lengkap', 'Foto kurang', 'Belum ada armada'] },
      sortingFn: (a, b) => (a.original.dispatch ? a.original.dispatch.photos + 1 : 0) - (b.original.dispatch ? b.original.dispatch.photos + 1 : 0),
      cell: ({ row: { original: r } }) => (r.dispatch ? <span className={r.dispatch.photos === 4 ? 'text-green-700 font-bold' : 'text-orange-700 font-bold'}>📷 {r.dispatch.photos}/4</span> : <span className="text-gray-300">—</span>),
    }),
    col.display({
      id: 'report', header: 'Laporan Armada', meta: { className: 'min-w-[180px] whitespace-normal' },
      cell: ({ row: { original: r } }) => (r.dispatch ? <GenerateReportButton target={{ scope: 'dispatch', dispatch_id: r.dispatch.id }} label="📤 Buat Laporan" notify={notify} /> : <span className="text-gray-300">—</span>),
    }),
  ], [notify]);
  const table = useDataTable({ data: rits, columns, getRowId: r => `${r.wh}${r.rit}` });

  return (
    <DataTable
      table={table}
      maxHeightClass=""
      tableClassName="w-full text-xs whitespace-nowrap"
      searchPlaceholder="Cari RIT, WH, armada..."
      emptyText="Belum ada RIT."
      rowClassName={row => (activeRit !== 'ALL' && activeRit === row.original.rit ? 'bg-amber-50' : '')}
    />
  );
}
