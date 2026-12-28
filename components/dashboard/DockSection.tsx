'use client';
// Sub-dashboard Loading Dock: kendaraan yang sudah registrasi (muat & bongkar) + status plan kedatangan.
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { Notice, StatusChip, type ChipTone } from '@/components/ui/status';
import { DOCK_TONE } from '@/components/dashboard/tones';
import { CarryOver, Section, StatCard, TableFallback, pctOf } from '@/components/dashboard/StatCard';
import {
  DIRECTION_SHORT, DOCK_STATUSES, DOCK_STATUS_LABEL, MATERIAL_LABEL, type Direction,
} from '@/config/dockTimeslot';
import { fmtDuration, minutesBetween, summarizeDock, type DockPlanRow, type DockVehicleRow } from '@/lib/opsOverview';

type Dir = 'ALL' | Direction;
const col = createColumnHelper<DockVehicleRow>();
const pcol = createColumnHelper<DockPlanRow>();
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '-');
const PLAN_LABEL: Record<DockPlanRow['status'], string> = { ARRIVED: 'SUDAH DATANG', PENDING: 'BELUM DATANG', NO_SHOW: 'TIDAK DATANG' };
const PLAN_TONE: Record<DockPlanRow['status'], ChipTone> = { ARRIVED: 'success', PENDING: 'neutral', NO_SHOW: 'error' };

function VehicleTable({ rows, loading }: { rows: DockVehicleRow[]; loading: boolean }) {
  const columns = useMemo(() => [
    col.accessor('queueNo', {
      header: 'Antrian', meta: { filter: 'text', className: 'font-bold' },
      cell: ({ row: { original: v } }) => <span>{v.queueNo}{v.carryOver && <CarryOver date={v.date} title={`Registrasi ${v.date}`} />}</span>,
    }),
    col.accessor(v => hm(v.registeredAt), { id: 'reg', header: 'Registrasi', meta: { className: 'tabular-nums' } }),
    col.accessor('vehicle', { header: 'Plat', meta: { filter: 'text', className: 'font-extrabold' } }),
    col.accessor('driver', { header: 'Driver', meta: { filter: 'text' } }),
    col.accessor('vendor', { header: 'Vendor', meta: { filter: 'select' } }),
    col.accessor(v => DIRECTION_SHORT[v.direction], {
      id: 'dir', header: 'Arah', meta: { filter: 'select', className: 'font-bold' },
    }),
    col.accessor(v => MATERIAL_LABEL[v.material], { id: 'mat', header: 'Material', meta: { filter: 'select' } }),
    col.accessor(v => v.container || '-', { id: 'cont', header: 'Container', meta: { filter: 'text' } }),
    col.accessor(v => (v.dn ? `${v.dn}${v.trip ? ` · Rit ${v.trip}` : ''}` : '-'), { id: 'dn', header: 'DN / Rit', meta: { filter: 'text' } }),
    col.accessor(v => [v.chamber, v.dock].filter(Boolean).join(' · ') || '-', { id: 'dock', header: 'Chamber / Dock', meta: { filter: 'select' } }),
    col.accessor(v => DOCK_STATUS_LABEL[v.status], {
      id: 'status', header: 'Status', meta: { filter: 'select', selectOrder: DOCK_STATUSES.map(s => DOCK_STATUS_LABEL[s]) },
      sortingFn: (a, b) => DOCK_STATUSES.indexOf(a.original.status) - DOCK_STATUSES.indexOf(b.original.status),
      cell: ({ row: { original: v } }) => <StatusChip tone={DOCK_TONE[v.status]}>{DOCK_STATUS_LABEL[v.status]}</StatusChip>,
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
        ? <span className={(v.status === 'DONE' || v.status === 'DEPARTED') ? 'font-bold text-warn-ink' : 'text-mute'}>{(v.status === 'DONE' || v.status === 'DEPARTED') ? 'belum diisi' : '-'}</span>
        : <span className="font-bold tabular-nums">{v.totalKoli.toLocaleString('id-ID')}</span>),
    }),
    col.accessor('photoCount', {
      header: 'Foto', meta: { filter: 'range', align: 'right' },
      cell: ({ row: { original: v } }) => <span className={v.gateMissing > 0 && v.status !== 'CANCELLED' ? 'font-bold text-warn-ink' : ''} title={v.gateMissing > 0 ? `${v.gateMissing} foto gate belum ada` : undefined}>{v.photoCount}{v.gateMissing > 0 && v.status !== 'CANCELLED' ? ` (gate kurang ${v.gateMissing})` : ''}</span>,
    }),
    col.accessor(v => (v.planned ? 'Ada plan' : 'Tanpa plan'), {
      id: 'plan', header: 'Plan', meta: { filter: 'select' },
      cell: ({ row: { original: v } }) => (v.planned ? <span className="inline-flex items-center gap-1 font-bold tabular-nums"><Check size={16} strokeWidth={3} aria-hidden className="text-ok-ink" />{v.planSlot?.slice(0, 5) || 'Ada'}</span> : <span className="text-mute">Tanpa plan</span>),
    }),
  ], []);
  const table = useDataTable({ data: rows, columns, getRowId: v => String(v.id) });
  return (
    <DataTable table={table} maxHeightClass="" tableClassName="w-full text-note whitespace-nowrap" loading={loading}
      searchPlaceholder="Cari plat, driver, vendor, container..." emptyText="Belum ada kendaraan teregistrasi pada tanggal ini."
      rowClassName={row => (row.original.status === 'CANCELLED' ? 'text-mute line-through' : '')} />
  );
}

function PlanTable({ rows, loading }: { rows: DockPlanRow[]; loading: boolean }) {
  const columns = useMemo(() => [
    pcol.accessor(p => p.slot?.slice(0, 5) || '-', { id: 'slot', header: 'Slot', meta: { className: 'font-bold tabular-nums' } }),
    pcol.accessor('vendor', { header: 'Vendor', meta: { filter: 'select' } }),
    pcol.accessor(p => DIRECTION_SHORT[p.direction], { id: 'dir', header: 'Arah', meta: { filter: 'select' } }),
    pcol.accessor('container', { header: 'Container', meta: { filter: 'text' } }),
    pcol.accessor(p => `${p.dn}${p.trip ? ` · Rit ${p.trip}` : ''}`, { id: 'dn', header: 'DN / Rit', meta: { filter: 'text' } }),
    pcol.accessor(p => p.chamber || '-', { id: 'chamber', header: 'Chamber', meta: { filter: 'select' } }),
    pcol.accessor(p => PLAN_LABEL[p.status], {
      id: 'status', header: 'Status', meta: { filter: 'select' },
      cell: ({ row: { original: p } }) => <StatusChip tone={PLAN_TONE[p.status]}>{PLAN_LABEL[p.status]}</StatusChip>,
    }),
    pcol.accessor(p => p.vehicle || '-', { id: 'veh', header: 'Plat' }),
  ], []);
  const table = useDataTable({ data: rows, columns, getRowId: p => String(p.id) });
  return <DataTable table={table} maxHeightClass="" tableClassName="w-full text-note whitespace-nowrap" loading={loading} searchPlaceholder="Cari vendor, container, DN..." emptyText="Tidak ada plan kedatangan pada tanggal ini." />;
}

export default function DockSection({ vehicles, plans, error, ready, loading }: { vehicles: DockVehicleRow[]; plans: DockPlanRow[]; error: string | null; ready: boolean; loading: boolean }) {
  const [dir, setDir] = useState<Dir>('LOADING');
  const vRows = useMemo(() => vehicles.filter(v => dir === 'ALL' || v.direction === dir), [vehicles, dir]);
  const pRows = useMemo(() => plans.filter(p => dir === 'ALL' || p.direction === dir), [plans, dir]);
  const s = useMemo(() => summarizeDock(vRows, pRows), [vRows, pRows]);
  const all = useMemo(() => summarizeDock(vehicles, plans), [vehicles, plans]);
  const pipeline = DOCK_STATUSES.filter(st => st !== 'CANCELLED');

  return (
    <>
      {error && <Notice tone="error" className="mb-5">Data loading dock gagal dimuat: {error}</Notice>}
      <SegmentedTabs<Dir> className="mb-5" fullWidth={false} ariaLabel="Arah kendaraan" value={dir} onChange={setDir} items={[
        { key: 'LOADING', label: `Muat (${all.loading})` },
        { key: 'UNLOADING', label: `Bongkar (${all.unloading})` },
        { key: 'ALL', label: `Semua (${all.total})` },
      ]} />

      <div className="mb-6 grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
        <StatCard ready={ready} title="Kendaraan Teregistrasi" sub={`${s.onSite} masih di area${s.byStatus.CANCELLED ? ` · ${s.byStatus.CANCELLED} batal` : ''}`} value={`${s.total}`} />
        <StatCard ready={ready} title="Sedang Proses" sub="di dock / sedang bongkar-muat" value={`${s.byStatus.AT_DOCK + s.byStatus.IN_PROCESS}`} />
        <StatCard ready={ready} title="Selesai" sub={`selesai proses + sudah keluar · ${s.totalKoli.toLocaleString('id-ID')} koli${s.koliMissing ? ` (${s.koliMissing} belum isi koli)` : ''}`} value={`${s.byStatus.DONE + s.byStatus.DEPARTED}`} total={`${s.total}`} pct={pctOf(s.byStatus.DONE + s.byStatus.DEPARTED, s.total)}
          note={s.gateIncomplete > 0 ? `${s.gateIncomplete} kendaraan foto gate belum lengkap` : undefined} />
        <StatCard ready={ready} title="Plan Kedatangan" sub={`${s.planPending} belum datang${s.planNoShow ? ` · ${s.planNoShow} tidak datang` : ''}`} value={`${s.planArrived}`} total={`${s.plans} plan`} pct={pctOf(s.planArrived, s.plans)} />
      </div>

      {ready && (
        <dl className="mb-8 grid grid-cols-3 border-y border-line sm:grid-cols-6">
          {pipeline.map(st => (
            <div key={st} className="flex min-w-0 flex-col-reverse justify-end px-2 py-2">
              <dt className="text-note text-mute">{DOCK_STATUS_LABEL[st]}</dt>
              <dd className="text-title font-extrabold tabular-nums">{s.byStatus[st]}</dd>
            </div>
          ))}
        </dl>
      )}

      <Section title="Kendaraan teregistrasi" actions={<Link href="/dock" className="inline-flex min-h-tap items-center text-note font-bold underline underline-offset-4">Buka Loading Dock</Link>}>
        <Suspense fallback={<TableFallback />}><VehicleTable rows={vRows} loading={!ready && loading} /></Suspense>
      </Section>
      <Section title="Plan kedatangan">
        <Suspense fallback={<TableFallback />}><PlanTable rows={pRows} loading={!ready && loading} /></Suspense>
      </Section>
    </>
  );
}
