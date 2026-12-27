'use client';
// Sub-dashboard Inbound: dokumen Container + DN pada tanggal referensi (plus yang masih OPEN dari hari sebelumnya).
import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { Section, StatCard, TableFallback, pctOf } from '@/components/dashboard/StatCard';
import { inboundDocDone, summarizeInbound, type InboundDocRow } from '@/lib/opsOverview';

const col = createColumnHelper<InboundDocRow>();
const n1 = (v: number) => +v.toFixed(2);
const docStatus = (d: InboundDocRow) => (d.status === 'CLOSED' ? 'CLOSED' : inboundDocDone(d) ? 'SCAN LENGKAP' : d.scannedBoxes > 0 ? 'PROSES SCAN' : 'BELUM SCAN');
const STATUS_CLS: Record<string, string> = {
  'CLOSED': 'bg-emerald-700 text-white', 'SCAN LENGKAP': 'bg-green-200 text-green-900',
  'PROSES SCAN': 'bg-amber-100 text-amber-900', 'BELUM SCAN': 'bg-gray-200 text-gray-700',
};

function InboundTable({ docs }: { docs: InboundDocRow[] }) {
  const columns = useMemo(() => [
    col.accessor(d => d.container || d.asnNo, {
      id: 'doc', header: 'Container / Dokumen', meta: { filter: 'text', className: 'font-bold' },
      cell: ({ row: { original: d } }) => (
        <span>{d.container || `ASN ${d.asnNo}`}{d.carryOver && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-900" title={`Dokumen tanggal ${d.date}`}>H-{d.date.slice(5)}</span>}</span>
      ),
    }),
    col.accessor(d => d.dn || '-', { id: 'dn', header: 'DN', meta: { filter: 'text' } }),
    col.accessor(d => (d.trip ? String(d.trip) : '-'), { id: 'trip', header: 'Rit', meta: { filter: 'select' } }),
    col.accessor('wh', { header: 'WH', meta: { filter: 'select' } }),
    col.accessor('lines', { header: 'SKU', meta: { filter: 'range', align: 'right' } }),
    col.accessor(d => pctOf(d.scannedCt, d.expected), {
      id: 'progress', header: 'Scan / Dokumen (CT)', meta: { filter: 'range', label: 'Scan (%)', className: 'tabular-nums' },
      cell: ({ row: { original: d }, getValue }) => (
        <span className={`font-bold ${getValue() >= 100 ? 'text-green-700' : 'text-orange-700'}`}>{n1(d.scannedCt)} / {n1(d.expected)} ({getValue()}%)</span>
      ),
    }),
    col.accessor('scannedBoxes', { header: 'Box Scan', meta: { filter: 'range', align: 'right' } }),
    col.accessor('exceptionBoxes', {
      header: 'Exception', meta: { filter: 'range', align: 'right' },
      cell: ({ getValue }) => (getValue() > 0 ? <span className="font-bold text-red-700">{getValue()}</span> : <span className="text-gray-300">0</span>),
    }),
    col.accessor(d => `${d.receivedBoxes}/${d.scannedBoxes}`, {
      id: 'wms', header: 'Received WMS', meta: { filter: 'text' },
      cell: ({ row: { original: d } }) => <span className={d.scannedBoxes > 0 && d.receivedBoxes >= d.scannedBoxes ? 'font-bold text-green-700' : ''}>{d.receivedBoxes}/{d.scannedBoxes}</span>,
    }),
    col.accessor(docStatus, {
      id: 'status', header: 'Status', meta: { filter: 'select', selectOrder: ['BELUM SCAN', 'PROSES SCAN', 'SCAN LENGKAP', 'CLOSED'] },
      cell: ({ getValue }) => <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS_CLS[getValue()]}`}>{getValue()}</span>,
    }),
  ], []);
  const table = useDataTable({ data: docs, columns, getRowId: d => String(d.id) });
  return (
    <DataTable table={table} maxHeightClass="" tableClassName="w-full text-xs whitespace-nowrap"
      searchPlaceholder="Cari container, DN, WH..." emptyText="Belum ada dokumen inbound pada tanggal ini." />
  );
}

export default function InboundSection({ docs, error }: { docs: InboundDocRow[]; error: string | null }) {
  const s = useMemo(() => summarizeInbound(docs), [docs]);
  const wmsBase = s.scannedBoxes;
  return (
    <>
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">❌ Data inbound gagal dimuat: {error}</div>}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard title="Dokumen (Container + DN)" sub={`${s.open} OPEN · ${s.closed} CLOSED${s.carryOver ? ` · ${s.carryOver} dari hari sebelumnya` : ''}`} value={`${s.docs}`} color="#3182ce" />
        <StatCard title="Scan Lengkap" sub="dokumen scan ≥ qty dokumen" value={`${s.complete}`} total={`${s.docs} dok`} pct={pctOf(s.complete, s.docs)} color="#0e7490" />
        <StatCard title="Qty Diterima" sub={`${s.scannedBoxes} box ter-scan`} value={`${n1(s.scannedCt)}`} total={`${n1(s.expected)} CT`} pct={pctOf(s.scannedCt, s.expected)} color="var(--ink)"
          note={s.exceptionBoxes > 0 ? `${s.exceptionBoxes} box exception` : undefined} />
        <StatCard title="Received di WMS" sub="box ter-scan yang sudah di-receive" value={`${s.receivedBoxes}`} total={`${wmsBase} box`} pct={pctOf(s.receivedBoxes, wmsBase)} color="#2f855a" />
      </div>
      <Section title="Dokumen Inbound" actions={<Link href="/inbound" className="text-xs font-bold underline">Buka halaman Inbound →</Link>}>
        <Suspense fallback={<TableFallback />}><InboundTable docs={docs} /></Suspense>
      </Section>
    </>
  );
}
