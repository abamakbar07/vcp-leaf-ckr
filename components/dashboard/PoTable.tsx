'use client';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import type { PoRow } from '@/lib/dashboardData';
import { Check, ChevronDown, TriangleAlert } from 'lucide-react';
import { STAGE_TONE } from '@/components/dashboard/tones';
import { Meter, StatusChip } from '@/components/ui/status';
import { STAGE_LABEL, STAGE_ORDER } from '@/lib/stage';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import type { ToastType } from '@/components/ui/Toast';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function Bar({ value, total, note }: { value: number; total: number; note: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div className="min-w-[128px]">
      <div className="flex justify-between gap-2 font-bold tabular-nums"><span>{+value.toFixed(1)} / {+total.toFixed(1)}</span><span>{pct}%</span></div>
      <Meter value={value} total={total} className="my-0.5 h-1.5" />
      <div className="text-mute">{note}</div>
    </div>
  );
}

const Dash = () => <span className="text-mute">-</span>;

function Tick({ done, at, by }: { done: boolean; at: string | null; by: string | null }) {
  if (!done) return <span className="text-mute">Belum</span>;
  return (
    <div className="whitespace-nowrap">
      <span className="inline-flex items-center gap-1 font-bold"><Check size={16} strokeWidth={3} aria-hidden className="text-ok-ink" />{fmt(at) || 'Sudah'}</span>
      <div className="text-mute">{by}</div>
    </div>
  );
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
    cell: ({ row }) => {
      const r = row.original;
      return (
        // Klik diteruskan ke baris (onRowClick), jadi tombol ini hanya membuat baris bisa dibuka dengan keyboard
        <button type="button" aria-expanded={row.getIsExpanded()} className="flex min-h-tap w-full items-start gap-1.5 text-left">
          <ChevronDown size={18} aria-hidden className={`mt-px shrink-0 ${row.getIsExpanded() ? '' : '-rotate-90'}`} />
          <span>
            <span className="block font-extrabold">{r.po}</span>
            <span className="mr-2 text-mute">{r.wh}</span>
            {r.notes.length > 0 && <span className="inline-flex items-center gap-0.5 font-bold text-warn-ink"><TriangleAlert size={14} aria-hidden />{r.notes.length} catatan</span>}
          </span>
        </button>
      );
    },
  }),
  col.accessor('wh', { header: 'WH', meta: { filter: 'select' } }),
  col.accessor('rit', { header: 'RIT', meta: { filter: 'select', className: 'whitespace-nowrap' } }),
  col.accessor('blend', { header: 'Blend', meta: { filter: 'select' } }),
  col.accessor(r => pct(r.scanned, r.target), {
    id: 'scanPct', header: 'Monitoring Scan (CT)', meta: { filter: 'range', label: 'Monitoring Scan (%)' },
    cell: ({ row: { original: r } }) => <Bar value={r.scanned} total={r.target} note={`${r.boxes} box`} />,
  }),
  col.accessor(r => pct(r.loaded, r.target), {
    id: 'loadPct', header: 'Loaded (CT)', meta: { filter: 'range', label: 'Loaded (%)' },
    cell: ({ row: { original: r } }) => <Bar value={r.loaded} total={r.target} note={`${r.loadedBoxes}/${r.boxes} box`} />,
  }),
  col.accessor('target', { header: 'Target (CT)', meta: { filter: 'range', className: 'tabular-nums' }, cell: c => +c.getValue().toFixed(2) }),
  col.accessor(r => tickLabel(r.grouping), { id: 'grouping', header: 'Grouping', meta: { filter: 'select' }, sortingFn: (a, b) => (a.original.grouping.at ?? '').localeCompare(b.original.grouping.at ?? ''), cell: ({ row: { original: r } }) => <Tick {...r.grouping} /> }),
  col.accessor(r => tickLabel(r.qc), { id: 'qc', header: 'QC', meta: { filter: 'select' }, sortingFn: (a, b) => (a.original.qc.at ?? '').localeCompare(b.original.qc.at ?? ''), cell: ({ row: { original: r } }) => <Tick {...r.qc} /> }),
  col.accessor(fumLabel, {
    id: 'fum', header: 'Fumigasi', meta: { filter: 'select', selectOrder: ['Lewat batas', 'Tidak diketahui', 'OK', 'Belum scan'] },
    sortingFn: (a, b) => (a.original.fumExpired - b.original.fumExpired) || (a.original.fumUnknown - b.original.fumUnknown),
    cell: ({ row: { original: r } }) => r.fumExpired > 0 ? <StatusChip tone="error">{r.fumExpired} box lewat batas</StatusChip>
      : r.fumUnknown > 0 ? <StatusChip tone="neutral">{r.fumUnknown} tidak diketahui</StatusChip>
      : r.boxes > 0 ? <StatusChip tone="success">OK</StatusChip> : <Dash />,
  }),
  col.accessor(evLabel, {
    id: 'evidence', header: 'Evidence', meta: { filter: 'select', selectOrder: ['Lengkap', 'Foto kurang', 'Belum ada'] },
    sortingFn: (a, b) => (a.original.evidence.has ? a.original.evidence.photos + 1 : 0) - (b.original.evidence.has ? b.original.evidence.photos + 1 : 0),
    cell: ({ row: { original: r } }) => r.evidence.has ? <><span className="font-bold">{r.evidence.kainMori || '-'}</span><div className={r.evidence.photos === 3 ? 'text-mute' : 'font-bold text-warn-ink'}>Foto {r.evidence.photos}/3</div></> : <Dash />,
  }),
  col.accessor(r => STAGE_LABEL[r.stage], {
    id: 'stage', header: 'Status', meta: { filter: 'select', align: 'center', selectOrder: STAGE_LABELS },
    sortingFn: (a, b) => STAGE_ORDER.indexOf(a.original.stage) - STAGE_ORDER.indexOf(b.original.stage),
    cell: ({ row: { original: r } }) => <StatusChip tone={STAGE_TONE[r.stage]}>{STAGE_LABEL[r.stage]}</StatusChip>,
  }),
  col.accessor(r => r.notes.length, { id: 'notes', header: 'Catatan', meta: { filter: 'range', label: 'Jumlah catatan' } }),
];

export default function PoTable({ rows, loading, notify }: { rows: PoRow[]; loading: boolean; notify: (msg: string, type?: ToastType) => void }) {
  const table = useDataTable({
    data: rows, columns: COLUMNS, getRowId: r => r.key, getRowCanExpand: () => true,
    initialVisibility: { wh: false, target: false, notes: false },
  });

  return (
    <DataTable
      table={table}
      loading={loading}
      maxHeightClass="max-h-[560px]"
      tableClassName="w-full text-note"
      searchPlaceholder="Cari PO, RIT, blend, status... (pisah spasi = salah satu)"
      emptyText="Tidak ada PO pada filter ini."
      rowClassName={() => 'align-top'}
      onRowClick={row => row.toggleExpanded()}
      renderSubRow={({ original: r }) => (
        <>
          {r.notes.length > 0 && (
            <ul className="mb-3 space-y-1 text-note font-semibold text-warn-ink">
              {r.notes.map(n => <li key={n} className="flex items-start gap-1.5"><TriangleAlert size={16} aria-hidden className="mt-px shrink-0" />{n}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap items-start gap-4">
            <table className="w-full max-w-xl text-note tabular-nums">
              <thead><tr className="text-mute"><th className="p-1 text-left">LOT</th><th className="p-1 text-right">Target</th><th className="p-1 text-right">Scan</th><th className="p-1 text-right">Loaded</th><th className="p-1 text-right">Sisa scan</th></tr></thead>
              <tbody>
                {r.lots.map(l => (
                  <tr key={l.lot} className="border-t border-line">
                    <td className="p-1 font-bold">{l.lot}</td><td className="p-1 text-right">{l.target}</td><td className="p-1 text-right font-bold">{l.scanned}</td>
                    <td className="p-1 text-right font-bold">{l.loaded}</td><td className="p-1 text-right">{+(l.target - l.scanned).toFixed(2)}</td>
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
