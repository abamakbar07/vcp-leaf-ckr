'use client';
// Sub-dashboard Inbound: dokumen Container + DN pada tanggal referensi (plus yang masih OPEN dari hari sebelumnya).
import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { Notice, StatusChip, type ChipTone } from '@/components/ui/status';
import { CarryOver, Section, StatCard, TableFallback, pctOf } from '@/components/dashboard/StatCard';
import { inboundDocDone, summarizeInbound, type InboundDocRow } from '@/lib/opsOverview';

const col = createColumnHelper<InboundDocRow>();
const n1 = (v: number) => +v.toFixed(2);
const docStatus = (d: InboundDocRow) => (d.status === 'CLOSED' ? 'CLOSED' : inboundDocDone(d) ? 'SCAN LENGKAP' : d.scannedBoxes > 0 ? 'PROSES SCAN' : 'BELUM SCAN');
const STATUS_TONE: Record<string, ChipTone> = { 'CLOSED': 'success', 'SCAN LENGKAP': 'success', 'PROSES SCAN': 'progress', 'BELUM SCAN': 'neutral' };

function InboundTable({ docs, loading }: { docs: InboundDocRow[]; loading: boolean }) {
  const columns = useMemo(() => [
    col.accessor(d => d.container || d.asnNo, {
      id: 'doc', header: 'Container / Dokumen', meta: { filter: 'text', className: 'font-bold' },
      cell: ({ row: { original: d } }) => (
        <span>{d.container || `ASN ${d.asnNo}`}{d.carryOver && <CarryOver date={d.date} title={`Dokumen tanggal ${d.date}`} />}</span>
      ),
    }),
    col.accessor(d => d.dn || '-', { id: 'dn', header: 'DN', meta: { filter: 'text' } }),
    col.accessor(d => (d.trip ? String(d.trip) : '-'), { id: 'trip', header: 'Rit', meta: { filter: 'select' } }),
    col.accessor('wh', { header: 'WH', meta: { filter: 'select' } }),
    col.accessor('lines', { header: 'SKU', meta: { filter: 'range', align: 'right' } }),
    col.accessor(d => pctOf(d.scannedCt, d.expected), {
      id: 'progress', header: 'Scan / Dokumen (CT)', meta: { filter: 'range', label: 'Scan (%)', className: 'tabular-nums' },
      cell: ({ row: { original: d }, getValue }) => (
        <span className="font-bold">{n1(d.scannedCt)} / {n1(d.expected)} ({getValue()}%)</span>
      ),
    }),
    col.accessor('scannedBoxes', { header: 'Box Scan', meta: { filter: 'range', align: 'right' } }),
    col.accessor('exceptionBoxes', {
      header: 'Exception', meta: { filter: 'range', align: 'right' },
      cell: ({ getValue }) => (getValue() > 0 ? <span className="font-bold text-bad-ink">{getValue()}</span> : <span className="text-mute">0</span>),
    }),
    col.accessor(d => `${d.receivedBoxes}/${d.scannedBoxes}`, {
      id: 'wms', header: 'Received WMS', meta: { filter: 'text' },
      cell: ({ row: { original: d } }) => <span className={d.scannedBoxes > 0 && d.receivedBoxes >= d.scannedBoxes ? 'font-bold text-ok-ink' : ''}>{d.receivedBoxes}/{d.scannedBoxes}</span>,
    }),
    col.accessor(docStatus, {
      id: 'status', header: 'Status', meta: { filter: 'select', selectOrder: ['BELUM SCAN', 'PROSES SCAN', 'SCAN LENGKAP', 'CLOSED'] },
      cell: ({ getValue }) => <StatusChip tone={STATUS_TONE[getValue()]}>{getValue()}</StatusChip>,
    }),
  ], []);
  const table = useDataTable({ data: docs, columns, getRowId: d => String(d.id) });
  return (
    <DataTable table={table} maxHeightClass="" tableClassName="w-full text-note whitespace-nowrap" loading={loading}
      searchPlaceholder="Cari container, DN, WH..." emptyText="Belum ada dokumen inbound pada tanggal ini." />
  );
}

export default function InboundSection({ docs, error, ready, loading }: { docs: InboundDocRow[]; error: string | null; ready: boolean; loading: boolean }) {
  const s = useMemo(() => summarizeInbound(docs), [docs]);
  const wmsBase = s.scannedBoxes;
  return (
    <>
      {error && <Notice tone="error" className="mb-5">Data inbound gagal dimuat: {error}</Notice>}
      <div className="mb-8 grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
        <StatCard ready={ready} title="Dokumen (Container + DN)" sub={`${s.open} OPEN · ${s.closed} CLOSED${s.carryOver ? ` · ${s.carryOver} dari hari sebelumnya` : ''}`} value={`${s.docs}`} />
        <StatCard ready={ready} title="Scan Lengkap" sub="dokumen scan ≥ qty dokumen" value={`${s.complete}`} total={`${s.docs} dok`} pct={pctOf(s.complete, s.docs)} />
        <StatCard ready={ready} title="Qty Diterima" sub={`${s.scannedBoxes} box ter-scan`} value={`${n1(s.scannedCt)}`} total={`${n1(s.expected)} CT`} pct={pctOf(s.scannedCt, s.expected)}
          note={s.exceptionBoxes > 0 ? `${s.exceptionBoxes} box exception` : undefined} />
        <StatCard ready={ready} title="Received di WMS" sub="box ter-scan yang sudah di-receive" value={`${s.receivedBoxes}`} total={`${wmsBase} box`} pct={pctOf(s.receivedBoxes, wmsBase)} />
      </div>
      <Section title="Dokumen inbound" actions={<Link href="/inbound" className="inline-flex min-h-tap items-center text-note font-bold underline underline-offset-4">Buka Inbound</Link>}>
        <Suspense fallback={<TableFallback />}><InboundTable docs={docs} loading={!ready && loading} /></Suspense>
      </Section>
    </>
  );
}
