'use client';
// Ringkasan sekilas semua proses pada tanggal referensi: Inbound, Outbound (Order Preparation), Loading Dock.
import { useMemo, type ReactNode } from 'react';
import { pctOf } from '@/components/dashboard/StatCard';
import { buildAlerts, summarizeOutbound, type Alert, type DashboardData } from '@/lib/dashboardData';
import { summarizeDock, summarizeInbound, type OpsOverview } from '@/lib/opsOverview';

export type ProcessTab = 'inbound' | 'outbound' | 'dock';

function Bar({ label, value, total, unit, color }: { label: string; value: number; total: number; unit: string; color: string }) {
  const p = pctOf(value, total);
  return (
    <div>
      <div className="flex justify-between text-[11px] text-gray-600"><span>{label}</span><span className="tabular-nums"><strong className="text-gray-900">{+value.toFixed(1)}</strong> / {+total.toFixed(1)} {unit} · <strong style={{ color }}>{p}%</strong></span></div>
      <div className="bg-gray-200 rounded h-1.5 overflow-hidden mt-0.5"><div className="h-full" style={{ width: `${Math.min(100, p)}%`, backgroundColor: color }} /></div>
    </div>
  );
}

function ProcessCard({ icon, title, headline, sub, color, onOpen, children }: {
  icon: string; title: string; headline: ReactNode; sub: ReactNode; color: string; onOpen: () => void; children: ReactNode;
}) {
  return (
    <button type="button" onClick={onOpen} className="text-left bg-white rounded-lg border border-gray-200 shadow-sm p-4 hover:border-gray-400 hover:shadow transition" style={{ borderTop: `4px solid ${color}` }}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase text-gray-500">{icon} {title}</span>
        <span className="text-[11px] font-bold underline text-gray-600">Detail →</span>
      </div>
      <div className="mt-1 text-2xl font-extrabold text-gray-900 tabular-nums">{headline}</div>
      <div className="text-[11px] text-gray-500 mb-3">{sub}</div>
      <div className="space-y-2">{children}</div>
    </button>
  );
}

export default function OverviewSection({ outbound, ops, onOpen }: { outbound: DashboardData | null; ops: OpsOverview | null; onOpen: (t: ProcessTab) => void }) {
  const out = useMemo(() => summarizeOutbound(outbound?.rows ?? [], outbound?.rits ?? []), [outbound]);
  const inb = useMemo(() => summarizeInbound(ops?.inbound.docs ?? []), [ops]);
  const dockAll = useMemo(() => summarizeDock(ops?.dock.vehicles ?? [], ops?.dock.plans ?? []), [ops]);
  const dockLoad = useMemo(() => summarizeDock((ops?.dock.vehicles ?? []).filter(v => v.direction === 'LOADING'), (ops?.dock.plans ?? []).filter(p => p.direction === 'LOADING')), [ops]);
  const pick = outbound?.picking;

  // Peringatan gabungan: outbound (aturan lama) + inbound + loading dock
  const alerts = useMemo(() => {
    const list: (Alert & { area: string })[] = [];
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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <ProcessCard icon="📦" title="Inbound" color="#3182ce" onOpen={() => onOpen('inbound')}
          headline={<>{inb.docs} <span className="text-sm font-semibold text-gray-500">dokumen</span></>}
          sub={`${inb.open} OPEN · ${inb.closed} CLOSED${inb.exceptionBoxes ? ` · ${inb.exceptionBoxes} box exception` : ''}`}>
          <Bar label="Qty ter-scan" value={inb.scannedCt} total={inb.expected} unit="CT" color="#3182ce" />
          <Bar label="Dokumen scan lengkap" value={inb.complete} total={inb.docs} unit="dok" color="#0e7490" />
          <Bar label="Received di WMS" value={inb.receivedBoxes} total={inb.scannedBoxes} unit="box" color="#2f855a" />
        </ProcessCard>

        <ProcessCard icon="🧺" title="Outbound · Order Preparation" color="#dd6b20" onOpen={() => onOpen('outbound')}
          headline={<>{out.rit} <span className="text-sm font-semibold text-gray-500">RIT</span> · {out.po} <span className="text-sm font-semibold text-gray-500">PO</span></>}
          sub={`Target ${+out.target.toFixed(1)} CT · ${out.ritLoaded}/${out.rit} RIT sudah loaded`}>
          <Bar label="Picking" value={pick?.fulfilled ?? 0} total={pick?.target ?? 0} unit="CT" color="#3182ce" />
          <Bar label="RIT grouping + QC selesai" value={Math.min(out.ritGrouping, out.ritQc)} total={out.rit} unit="RIT" color="#6366f1" />
          <Bar label="RIT monitoring scan lengkap" value={out.ritScanned} total={out.rit} unit="RIT" color="var(--ink)" />
          <Bar label="RIT loaded" value={out.ritLoaded} total={out.rit} unit="RIT" color="#dd6b20" />
        </ProcessCard>

        <ProcessCard icon="🚚" title="Loading Dock" color="#2f855a" onOpen={() => onOpen('dock')}
          headline={<>{dockAll.total} <span className="text-sm font-semibold text-gray-500">kendaraan</span></>}
          sub={`${dockAll.loading} muat · ${dockAll.unloading} bongkar · ${dockAll.onSite} masih di area`}>
          <Bar label="Muat selesai" value={dockLoad.byStatus.DONE + dockLoad.byStatus.DEPARTED} total={dockLoad.total} unit="kend." color="#dd6b20" />
          <Bar label="Semua selesai / keluar" value={dockAll.byStatus.DONE + dockAll.byStatus.DEPARTED} total={dockAll.total} unit="kend." color="#2f855a" />
          <Bar label="Plan sudah datang" value={dockAll.planArrived} total={dockAll.plans} unit="plan" color="#6366f1" />
        </ProcessCard>
      </div>

      <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
        <h2 className="font-bold text-gray-900 mb-2">⚠️ Perlu Perhatian {alerts.length > 0 && <span className="ml-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-xs">{alerts.length}</span>}</h2>
        {alerts.length === 0 ? <p className="text-green-700 font-semibold text-xs">✅ Tidak ada hal yang perlu perhatian pada tanggal ini.</p> : (
          <ul className="space-y-1 max-h-64 overflow-auto">
            {alerts.map((a, i) => (
              <li key={i} className={`text-xs font-semibold px-2 py-1.5 rounded-md ${a.level === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
                {a.level === 'error' ? '🔴' : '🟠'} <span className="rounded bg-white/70 px-1 text-[10px] font-bold uppercase">{a.area}</span> {a.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="rounded-lg border border-dashed border-gray-300 p-3 text-xs text-gray-500 mb-4">
        🧩 Proses lain (mis. inventory / stock opname) akan ditambahkan sebagai sub-dashboard berikutnya.
      </div>
    </>
  );
}
