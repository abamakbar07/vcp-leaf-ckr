'use client';
// Ringkasan sekilas semua proses pada tanggal referensi: yang perlu ditindak dulu, lalu Inbound, Outbound, Loading Dock.
import { useMemo, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Attention, pctOf, type AttentionItem } from '@/components/dashboard/StatCard';
import { Meter } from '@/components/ui/status';
import { buildAlerts, summarizeOutbound, type DashboardData } from '@/lib/dashboardData';
import { summarizeDock, summarizeInbound, type OpsOverview } from '@/lib/opsOverview';

export type ProcessTab = 'inbound' | 'outbound' | 'dock';

function Bar({ label, value, total, unit }: { label: string; value: number; total: number; unit: string }) {
  const p = pctOf(value, total);
  return (
    <div className="border-b border-line py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-note font-semibold">{label}</span>
        <strong className="text-body tabular-nums">{p}%</strong>
      </div>
      <Meter value={p} total={100} className="my-1 h-2" />
      <div className="text-note text-mute tabular-nums">{+value.toFixed(1)} / {+total.toFixed(1)} {unit}</div>
    </div>
  );
}

function ProcessPanel({ title, headline, sub, ready, loading, onOpen, children }: {
  title: string; headline: ReactNode; sub: ReactNode; ready: boolean; loading: boolean; onOpen: () => void; children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <button type="button" onClick={onOpen} className="flex min-h-tap w-full items-center justify-between gap-2 border-b-[3px] border-ink text-left hover:bg-soft">
        <h2 className="text-lead font-extrabold">{title}</h2>
        <span className="inline-flex items-center text-note font-bold">Detail <ChevronRight size={18} aria-hidden /></span>
      </button>
      {ready ? (
        <>
          <div className="mt-2 text-head font-extrabold tabular-nums">{headline}</div>
          <div className="mb-1 text-note text-mute">{sub}</div>
          {children}
        </>
      ) : <p className="py-3 text-note font-semibold text-mute">{loading ? 'Memuat data...' : 'Data belum termuat.'}</p>}
    </section>
  );
}

const Unit = ({ children }: { children: ReactNode }) => <span className="text-body font-semibold text-mute">{children}</span>;

export default function OverviewSection({ outbound, ops, loading, onOpen }: { outbound: DashboardData | null; ops: OpsOverview | null; loading: boolean; onOpen: (t: ProcessTab) => void }) {
  const out = useMemo(() => summarizeOutbound(outbound?.rows ?? [], outbound?.rits ?? []), [outbound]);
  const inb = useMemo(() => summarizeInbound(ops?.inbound.docs ?? []), [ops]);
  const dockAll = useMemo(() => summarizeDock(ops?.dock.vehicles ?? [], ops?.dock.plans ?? []), [ops]);
  const dockLoad = useMemo(() => summarizeDock((ops?.dock.vehicles ?? []).filter(v => v.direction === 'LOADING'), (ops?.dock.plans ?? []).filter(p => p.direction === 'LOADING')), [ops]);
  const pick = outbound?.picking;

  // Peringatan gabungan: outbound (aturan lama) + inbound + loading dock
  const alerts = useMemo(() => {
    const list: AttentionItem[] = [];
    if (outbound) buildAlerts(outbound).forEach(a => list.push({ ...a, area: 'Outbound' }));
    if (ops?.inbound.error) list.push({ level: 'error', area: 'Inbound', text: `Data gagal dimuat → ${ops.inbound.error}` });
    (ops?.inbound.docs ?? []).filter(d => d.exceptionBoxes > 0).forEach(d => list.push({ level: 'warning', area: 'Inbound', text: `${d.container || d.asnNo} DN ${d.dn || '-'}: ${d.exceptionBoxes} box exception` }));
    if (inb.carryOver > 0) list.push({ level: 'warning', area: 'Inbound', text: `${inb.carryOver} dokumen dari hari sebelumnya masih OPEN` });
    if (ops?.dock.error) list.push({ level: 'error', area: 'Loading Dock', text: `Data gagal dimuat → ${ops.dock.error}` });
    if (dockAll.gateIncomplete > 0) list.push({ level: 'warning', area: 'Loading Dock', text: `${dockAll.gateIncomplete} kendaraan di area dengan foto gate belum lengkap` });
    if (dockAll.planNoShow > 0) list.push({ level: 'warning', area: 'Loading Dock', text: `${dockAll.planNoShow} plan kedatangan tidak datang` });
    return list.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  }, [outbound, ops, inb, dockAll]);

  return (
    <>
      <Attention items={alerts} ready={!!outbound && !!ops} loading={loading} />

      <div className="grid grid-cols-1 gap-x-8 gap-y-8 md:grid-cols-3">
        <ProcessPanel title="Inbound" ready={!!ops} loading={loading} onOpen={() => onOpen('inbound')}
          headline={<>{inb.docs} <Unit>dokumen</Unit></>}
          sub={`${inb.open} OPEN · ${inb.closed} CLOSED${inb.exceptionBoxes ? ` · ${inb.exceptionBoxes} box exception` : ''}`}>
          <Bar label="Qty ter-scan" value={inb.scannedCt} total={inb.expected} unit="CT" />
          <Bar label="Dokumen scan lengkap" value={inb.complete} total={inb.docs} unit="dok" />
          <Bar label="Received di WMS" value={inb.receivedBoxes} total={inb.scannedBoxes} unit="box" />
        </ProcessPanel>

        <ProcessPanel title="Outbound · Order Preparation" ready={!!outbound} loading={loading} onOpen={() => onOpen('outbound')}
          headline={<>{out.rit} <Unit>RIT</Unit> · {out.po} <Unit>PO</Unit></>}
          sub={`Target ${+out.target.toFixed(1)} CT · ${out.ritLoaded}/${out.rit} RIT sudah loaded`}>
          <Bar label="Picking" value={pick?.fulfilled ?? 0} total={pick?.target ?? 0} unit="CT" />
          <Bar label="RIT grouping + QC selesai" value={Math.min(out.ritGrouping, out.ritQc)} total={out.rit} unit="RIT" />
          <Bar label="RIT monitoring scan lengkap" value={out.ritScanned} total={out.rit} unit="RIT" />
          <Bar label="RIT loaded" value={out.ritLoaded} total={out.rit} unit="RIT" />
        </ProcessPanel>

        <ProcessPanel title="Loading Dock" ready={!!ops} loading={loading} onOpen={() => onOpen('dock')}
          headline={<>{dockAll.total} <Unit>kendaraan</Unit></>}
          sub={`${dockAll.loading} muat · ${dockAll.unloading} bongkar · ${dockAll.onSite} masih di area`}>
          <Bar label="Muat selesai" value={dockLoad.byStatus.DONE + dockLoad.byStatus.DEPARTED} total={dockLoad.total} unit="kend." />
          <Bar label="Semua selesai / keluar" value={dockAll.byStatus.DONE + dockAll.byStatus.DEPARTED} total={dockAll.total} unit="kend." />
          <Bar label="Plan sudah datang" value={dockAll.planArrived} total={dockAll.plans} unit="plan" />
        </ProcessPanel>
      </div>
    </>
  );
}
