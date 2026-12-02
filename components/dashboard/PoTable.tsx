'use client';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import type { PoRow, Stage } from '@/lib/dashboardData';
import { STAGE_BADGE_CLS, STAGE_LABEL, STAGE_ORDER } from '@/lib/stage';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import type { ToastType } from '@/components/ui/Toast';

export const STAGE_META: Record<Stage, { label: string; cls: string }> = Object.fromEntries(
  STAGE_ORDER.map(st => [st, { label: STAGE_LABEL[st], cls: STAGE_BADGE_CLS[st] }]),
) as Record<Stage, { label: string; cls: string }>;

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function Bar({ value, total, color }: { value: number; total: number; color: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="min-w-[110px]">
      <div className="flex justify-between text-[11px] font-bold tabular-nums"><span>{+value.toFixed(1)} / {+total.toFixed(1)}</span><span>{pct}%</span></div>
      <div className="bg-gray-200 rounded h-2 overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function Tick({ done, at, by }: { done: boolean; at: string | null; by: string | null }) {
  if (!done) return <span className="text-gray-300 font-bold">—</span>;
  return <div className="text-[11px] leading-tight"><span className="text-green-700 font-extrabold">✓</span> {fmt(at)}<div className="text-gray-500">{by}</div></div>;
}

const col = createColumnHelper<PoRow>();
const pct = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);
const tickLabel = (t: { done: boolean }) => (t.done ? 'Sudah' : 'Belum');
const fumLabel = (r: PoRow) => (r.fumExpired > 0 ? 'Lewat batas' : r.fumUnknown > 0 ? 'Tidak diketahui' : r.boxes > 0 ? 'OK' : 'Belum scan');
const evLabel = (r: PoRow) => (!r.evidence.has ? 'Belum ada' : r.evidence.photos >= 3 ? 'Lengkap' : 'Foto kurang');
const STAGE_LABELS = STAGE_ORDER.map(st => STAGE_LABEL[st]);

const COLUMNS = [
  col.accessor('po', {
    header: 'PO', meta: { filter: 'text' },
    cell: ({ row: { original: r } }) => <><div className="font-extrabold">{r.po}</div><div className="text-gray-500">{r.wh}{r.notes.length > 0 && <span className="ml-2 text-orange-700 font-bold">⚠ {r.notes.length}</span>}</div></>,
  }),
  col.accessor('wh', { header: 'WH', meta: { filter: 'select' } }),
  col.accessor('rit', { header: 'RIT', meta: { filter: 'select', className: 'whitespace-nowrap' } }),
  col.accessor('blend', { header: 'Blend', meta: { filter: 'select' } }),
  col.accessor(r => pct(r.scanned, r.target), {
    id: 'scanPct', header: 'Monitoring Scan (CT)', meta: { filter: 'range', label: 'Monitoring Scan (%)' },
    cell: ({ row: { original: r } }) => <><Bar value={r.scanned} total={r.target} color="bg-gray-900" /><div className="text-[10px] text-gray-500">{r.boxes} box</div></>,
  }),
  col.accessor(r => pct(r.loaded, r.target), {
    id: 'loadPct', header: 'Loaded (CT)', meta: { filter: 'range', label: 'Loaded (%)' },
    cell: ({ row: { original: r } }) => <><Bar value={r.loaded} total={r.target} color="bg-orange-500" /><div className="text-[10px] text-gray-500">{r.loadedBoxes}/{r.boxes} box</div></>,
  }),
  col.accessor('target', { header: 'Target (CT)', meta: { filter: 'range', className: 'tabular-nums' }, cell: c => +c.getValue().toFixed(2) }),
  col.accessor(r => tickLabel(r.grouping), { id: 'grouping', header: 'Grouping', meta: { filter: 'select' }, sortingFn: (a, b) => (a.original.grouping.at ?? '').localeCompare(b.original.grouping.at ?? ''), cell: ({ row: { original: r } }) => <Tick {...r.grouping} /> }),
  col.accessor(r => tickLabel(r.qc), { id: 'qc', header: 'QC', meta: { filter: 'select' }, sortingFn: (a, b) => (a.original.qc.at ?? '').localeCompare(b.original.qc.at ?? ''), cell: ({ row: { original: r } }) => <Tick {...r.qc} /> }),
  col.accessor(fumLabel, {
    id: 'fum', header: 'Fumigasi', meta: { filter: 'select', className: 'text-[11px]', selectOrder: ['Lewat batas', 'Tidak diketahui', 'OK', 'Belum scan'] },
    sortingFn: (a, b) => (a.original.fumExpired - b.original.fumExpired) || (a.original.fumUnknown - b.original.fumUnknown),
    cell: ({ row: { original: r } }) => r.fumExpired > 0 ? <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 font-extrabold">✗ {r.fumExpired} &gt; batas</span>
      : r.fumUnknown > 0 ? <span className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 font-bold">? {r.fumUnknown}</span>
      : r.boxes > 0 ? <span className="text-green-700 font-extrabold">✓</span> : <span className="text-gray-300 font-bold">—</span>,
  }),
  col.accessor(evLabel, {
    id: 'evidence', header: 'Evidence', meta: { filter: 'select', className: 'text-[11px]', selectOrder: ['Lengkap', 'Foto kurang', 'Belum ada'] },
    sortingFn: (a, b) => (a.original.evidence.has ? a.original.evidence.photos + 1 : 0) - (b.original.evidence.has ? b.original.evidence.photos + 1 : 0),
    cell: ({ row: { original: r } }) => r.evidence.has ? <><span className="font-bold">{r.evidence.kainMori || '-'}</span><div className={r.evidence.photos === 3 ? 'text-green-700' : 'text-orange-700'}>📷 {r.evidence.photos}/3</div></> : <span className="text-gray-300 font-bold">—</span>,
  }),
  col.accessor(r => STAGE_LABEL[r.stage], {
    id: 'stage', header: 'Status', meta: { filter: 'select', align: 'center', selectOrder: STAGE_LABELS },
    sortingFn: (a, b) => STAGE_ORDER.indexOf(a.original.stage) - STAGE_ORDER.indexOf(b.original.stage),
    cell: ({ row: { original: r } }) => <span className={`inline-block px-2 py-1 rounded-md text-[11px] font-extrabold whitespace-nowrap ${STAGE_META[r.stage].cls}`}>{STAGE_META[r.stage].label}</span>,
  }),
  col.accessor(r => r.notes.length, { id: 'notes', header: 'Catatan', meta: { filter: 'range', label: 'Jumlah catatan ⚠' } }),
];

export default function PoTable({ rows, notify }: { rows: PoRow[]; notify: (msg: string, type?: ToastType) => void }) {
  const table = useDataTable({
    data: rows, columns: COLUMNS, getRowId: r => r.key, getRowCanExpand: () => true,
    initialVisibility: { wh: false, target: false, notes: false },
  });

  return (
    <DataTable
      table={table}
      maxHeightClass="max-h-[520px]"
      searchPlaceholder="Cari PO, RIT, blend, status... (pisah spasi = salah satu)"
      emptyText="Tidak ada PO pada filter ini."
      rowClassName={() => 'align-top'}
      onRowClick={row => row.toggleExpanded()}
      renderSubRow={({ original: r }) => (
        <>
          {r.notes.length > 0 && <ul className="mb-2 text-orange-800 font-semibold space-y-0.5">{r.notes.map(n => <li key={n}>⚠ {n}</li>)}</ul>}
          <div className="flex flex-wrap gap-4 items-start">
            <table className="w-full max-w-xl text-[11px]">
              <thead><tr className="text-gray-500"><th className="text-left p-1">LOT</th><th className="text-left p-1">Target</th><th className="text-left p-1">Scanned</th><th className="text-left p-1">Loaded</th><th className="text-left p-1">Sisa scan</th></tr></thead>
              <tbody>
                {r.lots.map(l => (
                  <tr key={l.lot} className="border-t border-gray-200">
                    <td className="p-1 font-bold">{l.lot}</td><td className="p-1">{l.target}</td><td className="p-1 text-blue-700 font-bold">{l.scanned}</td>
                    <td className="p-1 text-orange-700 font-bold">{l.loaded}</td><td className="p-1">{+(l.target - l.scanned).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.eta && (
              <div className="w-full sm:w-64">
                <GenerateReportButton target={{ scope: 'order', po_number: r.po, arrival_time: r.eta }} notify={notify} />
              </div>
            )}
          </div>
        </>
      )}
    />
  );
}
