'use client';
// Sub-dashboard Loading Dock: kendaraan yang sudah registrasi (muat & bongkar) + status plan kedatangan.
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { Section, StatCard, TableFallback, pctOf } from '@/components/dashboard/StatCard';
import {
  DIRECTION_SHORT, DOCK_STATUSES, DOCK_STATUS_BADGE_CLS, DOCK_STATUS_LABEL, MATERIAL_LABEL, type Direction,
} from '@/config/dockTimeslot';
import { fmtDuration, minutesBetween, summarizeDock, type DockPlanRow, type DockVehicleRow } from '@/lib/opsOverview';

type Dir = 'ALL' | Direction;
const col = createColumnHelper<DockVehicleRow>();
const pcol = createColumnHelper<DockPlanRow>();
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '-');
const DIR_CLS: Record<Direction, string> = { LOADING: 'bg-orange-100 text-orange-900', UNLOADING: 'bg-sky-100 text-sky-900' };
const PLAN_LABEL: Record<DockPlanRow['status'], string> = { ARRIVED: 'SUDAH DATANG', PENDING: 'BELUM DATANG', NO_SHOW: 'TIDAK DATANG' };
const PLAN_CLS: Record<DockPlanRow['status'], string> = { ARRIVED: 'bg-green-200 text-green-900', PENDING: 'bg-gray-200 text-gray-700', NO_SHOW: 'bg-red-100 text-red-800' };

function VehicleTable({ rows }: { rows: DockVehicleRow[] }) {
  const columns = useMemo(() => [
    col.accessor('queueNo', {
      header: 'Antrian', meta: { filter: 'text', className: 'font-bold' },
      cell: ({ row: { original: v } }) => <span>{v.queueNo}{v.carryOver && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-900" title={`Registrasi ${v.date}`}>H-{v.date.slice(5)}</span>}</span>,
    }),
    col.accessor(v => hm(v.registeredAt), { id: 'reg', header: 'Registrasi', meta: { className: 'tabular-nums' } }),
    col.accessor('vehicle', { header: 'Plat', meta: { filter: 'text', className: 'font-extrabold' } }),
    col.accessor('driver', { header: 'Driver', meta: { filter: 'text' } }),
    col.accessor('vendor', { header: 'Vendor', meta: { filter: 'select' } }),
    col.accessor(v => DIRECTION_SHORT[v.direction], {
      id: 'dir', header: 'Arah', meta: { filter: 'select' },
      cell: ({ row: { original: v } }) => <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${DIR_CLS[v.direction]}`}>{DIRECTION_SHORT[v.direction]}</span>,
    }),
    col.accessor(v => MATERIAL_LABEL[v.material], { id: 'mat', header: 'Material', meta: { filter: 'select' } }),
    col.accessor(v => v.container || '-', { id: 'cont', header: 'Container', meta: { filter: 'text' } }),
    col.accessor(v => (v.dn ? `${v.dn}${v.trip ? ` · Rit ${v.trip}` : ''}` : '-'), { id: 'dn', header: 'DN / Rit', meta: { filter: 'text' } }),
    col.accessor(v => [v.chamber, v.dock].filter(Boolean).join(' · ') || '-', { id: 'dock', header: 'Chamber / Dock', meta: { filter: 'select' } }),
    col.accessor(v => DOCK_STATUS_LABEL[v.status], {
      id: 'status', header: 'Status', meta: { filter: 'select', selectOrder: DOCK_STATUSES.map(s => DOCK_STATUS_LABEL[s]) },
      sortingFn: (a, b) => DOCK_STATUSES.indexOf(a.original.status) - DOCK_STATUSES.indexOf(b.original.status),
      cell: ({ row: { original: v } }) => <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${DOCK_STATUS_BADGE_CLS[v.status]}`}>{DOCK_STATUS_LABEL[v.status]}</span>,
    }),
    col.accessor(v => `${hm(v.startAt)} - ${hm(v.doneAt)}`, { id: 'proc', header: 'Mulai - Selesai', meta: { className: 'tabular-nums' } }),
    col.accessor(v => minutesBetween(v.startAt, v.doneAt) ?? -1, {
      id: 'dur', header: 'Durasi Proses', meta: { filter: 'range', label: 'Durasi proses (menit)' },
      cell: ({ row: { original: v } }) => fmtDuration(minutesBetween(v.startAt, v.doneAt)),
    }),
    col.accessor(v => minutesBetween(v.registeredAt, v.departedAt) ?? -1, {
      id: 'tat', header: 'Total di Area', meta: { filter: 'range', label: 'Total di area (menit)' },
      cell: ({ row: { original: v } }) => fmtDuration(minutesBetween(v.registeredAt, v.departedAt)),
    }),
    col.accessor(v => v.totalKoli ?? -1, {
      id: 'koli', header: 'Total Koli', meta: { filter: 'range', align: 'right', label: 'Total koli' },
      cell: ({ row: { original: v } }) => (v.totalKoli === null
        ? <span className={(v.status === 'DONE' || v.status === 'DEPARTED') ? 'font-bold text-orange-700' : 'text-gray-400'}>{(v.status === 'DONE' || v.status === 'DEPARTED') ? 'belum diisi' : '-'}</span>
        : <span className="font-bold tabular-nums">{v.totalKoli.toLocaleString('id-ID')}</span>),
    }),
    col.accessor('photoCount', {
      header: 'Foto', meta: { filter: 'range', align: 'right' },
      cell: ({ row: { original: v } }) => <span className={v.gateMissing > 0 && v.status !== 'CANCELLED' ? 'font-bold text-orange-700' : ''} title={v.gateMissing > 0 ? `${v.gateMissing} foto gate belum ada` : undefined}>📷 {v.photoCount}{v.gateMissing > 0 && v.status !== 'CANCELLED' ? ` (−${v.gateMissing})` : ''}</span>,
    }),
    col.accessor(v => (v.planned ? 'Ada plan' : 'Tanpa plan'), {
      id: 'plan', header: 'Plan', meta: { filter: 'select' },
      cell: ({ row: { original: v } }) => (v.planned ? <span className="text-green-700 font-bold">✓ {v.planSlot?.slice(0, 5) || ''}</span> : <span className="text-gray-400">—</span>),
    }),
  ], []);
  const table = useDataTable({ data: rows, columns, getRowId: v => String(v.id) });
  return (
    <DataTable table={table} maxHeightClass="" tableClassName="w-full text-xs whitespace-nowrap"
      searchPlaceholder="Cari plat, driver, vendor, container..." emptyText="Belum ada kendaraan teregistrasi pada tanggal ini."
      rowClassName={row => (row.original.status === 'CANCELLED' ? 'opacity-50' : '')} />
  );
}

function PlanTable({ rows }: { rows: DockPlanRow[] }) {
  const columns = useMemo(() => [
    pcol.accessor(p => p.slot?.slice(0, 5) || '-', { id: 'slot', header: 'Slot', meta: { className: 'font-bold tabular-nums' } }),
    pcol.accessor('vendor', { header: 'Vendor', meta: { filter: 'select' } }),
    pcol.accessor(p => DIRECTION_SHORT[p.direction], { id: 'dir', header: 'Arah', meta: { filter: 'select' } }),
    pcol.accessor('container', { header: 'Container', meta: { filter: 'text' } }),
    pcol.accessor(p => `${p.dn}${p.trip ? ` · Rit ${p.trip}` : ''}`, { id: 'dn', header: 'DN / Rit', meta: { filter: 'text' } }),
    pcol.accessor(p => p.chamber || '-', { id: 'chamber', header: 'Chamber', meta: { filter: 'select' } }),
    pcol.accessor(p => PLAN_LABEL[p.status], {
      id: 'status', header: 'Status', meta: { filter: 'select' },
      cell: ({ row: { original: p } }) => <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${PLAN_CLS[p.status]}`}>{PLAN_LABEL[p.status]}</span>,
    }),
    pcol.accessor(p => p.vehicle || '-', { id: 'veh', header: 'Plat' }),
  ], []);
  const table = useDataTable({ data: rows, columns, getRowId: p => String(p.id) });
  return <DataTable table={table} maxHeightClass="" tableClassName="w-full text-xs whitespace-nowrap" searchPlaceholder="Cari vendor, container, DN..." emptyText="Tidak ada plan kedatangan pada tanggal ini." />;
}

export default function DockSection({ vehicles, plans, error }: { vehicles: DockVehicleRow[]; plans: DockPlanRow[]; error: string | null }) {
  const [dir, setDir] = useState<Dir>('LOADING');
  const vRows = useMemo(() => vehicles.filter(v => dir === 'ALL' || v.direction === dir), [vehicles, dir]);
  const pRows = useMemo(() => plans.filter(p => dir === 'ALL' || p.direction === dir), [plans, dir]);
  const s = useMemo(() => summarizeDock(vRows, pRows), [vRows, pRows]);
  const all = useMemo(() => summarizeDock(vehicles, plans), [vehicles, plans]);
  const pipeline = DOCK_STATUSES.filter(st => st !== 'CANCELLED');

  return (
    <>
      {error && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">❌ Data loading dock gagal dimuat: {error}</div>}
      <SegmentedTabs<Dir> className="mb-4" fullWidth={false} ariaLabel="Arah kendaraan" value={dir} onChange={setDir} items={[
        { key: 'LOADING', label: `🚚 Muat (${all.loading})`, activeClass: 'bg-orange-600 text-white' },
        { key: 'UNLOADING', label: `📦 Bongkar (${all.unloading})` },
        { key: 'ALL', label: `Semua (${all.total})`, activeClass: 'bg-slate-900 text-white' },
      ]} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <StatCard title="Kendaraan Teregistrasi" sub={`${s.onSite} masih di area${s.byStatus.CANCELLED ? ` · ${s.byStatus.CANCELLED} batal` : ''}`} value={`${s.total}`} color="#3182ce" />
        <StatCard title="Sedang Proses" sub="di dock / sedang bongkar-muat" value={`${s.byStatus.AT_DOCK + s.byStatus.IN_PROCESS}`} color="#d97706" />
        <StatCard title="Selesai" sub={`selesai proses + sudah keluar · ${s.totalKoli.toLocaleString('id-ID')} koli${s.koliMissing ? ` (${s.koliMissing} belum isi koli)` : ''}`} value={`${s.byStatus.DONE + s.byStatus.DEPARTED}`} total={`${s.total}`} pct={pctOf(s.byStatus.DONE + s.byStatus.DEPARTED, s.total)} color="#2f855a"
          note={s.gateIncomplete > 0 ? `${s.gateIncomplete} kendaraan foto gate belum lengkap` : undefined} />
        <StatCard title="Plan Kedatangan" sub={`${s.planPending} belum datang${s.planNoShow ? ` · ${s.planNoShow} tidak datang` : ''}`} value={`${s.planArrived}`} total={`${s.plans} plan`} pct={pctOf(s.planArrived, s.plans)} color="#6366f1" />
      </div>

      <div className="flex flex-wrap gap-1.5 mb-4">
        {pipeline.map(st => (
          <span key={st} className={`rounded-md px-2 py-1 text-[11px] font-bold ${DOCK_STATUS_BADGE_CLS[st]}`}>{DOCK_STATUS_LABEL[st]} <span className="tabular-nums">{s.byStatus[st]}</span></span>
        ))}
      </div>

      <Section title="Kendaraan Teregistrasi" actions={<Link href="/dock" className="text-xs font-bold underline">Buka Loading Dock →</Link>}>
        <Suspense fallback={<TableFallback />}><VehicleTable rows={vRows} /></Suspense>
      </Section>
      <Section title="Plan Kedatangan">
        <Suspense fallback={<TableFallback />}><PlanTable rows={pRows} /></Suspense>
      </Section>
    </>
  );
}
