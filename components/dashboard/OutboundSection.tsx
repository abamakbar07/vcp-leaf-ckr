'use client';
// Sub-dashboard Outbound (Order Preparation): picking, grouping, QC, monitoring scan, loading & foto dispatch.
// Progres grouping/QC/scan/loaded dihitung per RIT (armada), bukan per PO.
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import PoTable from '@/components/dashboard/PoTable';
import LotTable from '@/components/dashboard/LotTable';
import RitTable from '@/components/dashboard/RitTable';
import ShipmentExportPanel from '@/components/dashboard/ShipmentExportPanel';
import MonitoringReportPanel from '@/components/dashboard/MonitoringReportPanel';
import SfpWeighingPanel from '@/components/dashboard/SfpWeighingPanel';
import { Section, StatCard, TableFallback, pctOf } from '@/components/dashboard/StatCard';
import { buildAlerts, summarizeOutbound, type DashboardData } from '@/lib/dashboardData';
import { exportDashboardExcel } from '@/lib/dashboardExport';

interface Props {
  data: DashboardData | null;
  date: string;
  wh: string;
  whs: string[];
  skuMap: Map<string, number>;
  notify: (msg: string, type?: ToastType) => void;
}

export default function OutboundSection({ data, date, wh, whs, skuMap, notify }: Props) {
  const [rit, setRit] = useState('ALL');
  const [exporting, setExporting] = useState(false);

  // RIT pilihan tidak ada lagi (ganti tanggal / WH) -> kembali ke semua RIT
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (data && rit !== 'ALL' && !data.rits.some(r => r.rit === rit)) setRit('ALL'); }, [data, rit]);

  const rows = useMemo(() => (data ? data.rows.filter(r => rit === 'ALL' || r.rit === rit) : []), [data, rit]);
  const ritRows = useMemo(() => (data ? data.rits.filter(r => rit === 'ALL' || r.rit === rit) : []), [data, rit]);
  const alerts = useMemo(() => (data ? buildAlerts(data) : []), [data]);
  const sum = useMemo(() => summarizeOutbound(rows, ritRows), [rows, ritRows]);
  const ritOptions = useMemo(() => Array.from(new Set(data?.rits.map(r => r.rit) ?? [])), [data]);

  const doExport = async () => {
    if (!data || rows.length === 0) return notify('⚠️ Tidak ada data untuk diexport!', 'warning');
    setExporting(true);
    notify('⏳ Mengambil & merangkum data master...', 'warning');
    try { await exportDashboardExcel(data, rows, rit, skuMap); notify('✅ Laporan lengkap berhasil diunduh!', 'success'); }
    catch (err) { notify(`❌ Gagal export detail: ${err instanceof Error ? err.message : err}`, 'error'); }
    finally { setExporting(false); }
  };

  const p = data?.picking;
  const ritNote = (n: number) => `${n}/${sum.rit} RIT`;

  return (
    <>
      <div className="flex flex-wrap items-end gap-2 mb-4">
        <div className="min-w-[180px]"><label className={FIELD_LABEL}>RIT (PO &amp; Armada)</label>
          <select value={rit} onChange={e => setRit(e.target.value)} className={FIELD}>
            <option value="ALL">-- SEMUA RIT --</option>{ritOptions.map(r => <option key={r} value={r}>{r}</option>)}
          </select></div>
        <span className="text-xs text-gray-500 pb-2">{sum.rit} RIT · {sum.po} PO pada tanggal ini</span>
      </div>

      {/* STATUS INVENTORY BALANCE */}
      {data && (
        <div className={`rounded-lg border px-3 py-2 mb-4 text-xs flex flex-wrap justify-between gap-2 ${!data.ib.hasSnapshot ? 'bg-amber-50 border-amber-200 text-amber-900' : data.ib.stale ? 'bg-red-50 border-red-200 text-red-800' : 'bg-green-50 border-green-200 text-green-900'}`}>
          <span className="font-semibold">
            {!data.ib.hasSnapshot ? '📦 IB belum di-upload: pengecekan umur fumigasi tidak aktif'
              : `📦 IB per ${data.ib.asOf?.split('-').reverse().join('-')} · batas fumigasi ${data.ib.limit} hari sampai tanggal pengiriman${data.ib.stale ? ` · ⚠️ ${data.ib.days} hari tidak di-update` : ''}`}
          </span>
          <Link href="/inventory" className="font-bold underline">Lihat stok IB →</Link>
        </div>
      )}

      {/* SCORECARD (per RIT) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        <StatCard title="1. Picking (per tanggal)" sub={p?.hasData ? `${p.boxes} box scan${p.manual > 0 ? ` + ${p.manual} CT manual` : ''}` : 'belum ada scan picking'} value={`${p?.fulfilled ?? 0}`} total={`${p?.target ?? 0} CT`}
          pct={pctOf(p?.fulfilled ?? 0, p?.target ?? 0)} color="#3182ce" note={p && p.fumExpired > 0 ? `${p.fumExpired} box fumigasi > ${data?.ib.limit} hr` : p && p.extra > 0.05 ? `+${p.extra} CT lebih/di luar order` : undefined} />
        <StatCard title="2. Grouping" sub="RIT selesai (semua PO)" value={`${sum.ritGrouping}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritGrouping, sum.rit)} color="#0e7490" />
        <StatCard title="3. QC" sub="RIT selesai (semua PO)" value={`${sum.ritQc}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritQc, sum.rit)} color="#6366f1" />
        <StatCard title="4. Monitoring Scan" sub={`${+sum.scanned.toFixed(1)} / ${+sum.target.toFixed(1)} CT`} value={`${sum.ritScanned}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritScanned, sum.rit)} color="var(--ink)" />
        <StatCard title="5. Loaded" sub={`${+sum.loaded.toFixed(1)} / ${+sum.target.toFixed(1)} CT`} value={`${sum.ritLoaded}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritLoaded, sum.rit)} color="#dd6b20" />
        <StatCard title="6. Foto Dispatch" sub="RIT lengkap 4/4" value={`${sum.ritPhotoFull}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritPhotoFull, sum.rit)} color="#2f855a"
          note={sum.rit > 0 && sum.ritLoaded > sum.ritPhotoFull ? `${sum.ritLoaded - sum.ritPhotoFull} RIT loaded, foto belum lengkap` : undefined} />
      </div>
      <p className="-mt-2 mb-4 text-[11px] text-gray-500">Scorecard dihitung per RIT: RIT dihitung selesai kalau semua PO di dalamnya sudah selesai pada tahap itu ({ritNote(sum.ritLoaded)} sudah loaded).</p>

      {/* PERLU PERHATIAN */}
      <Section title={<>⚠️ Perlu Perhatian {alerts.length > 0 && <span className="ml-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-xs">{alerts.length}</span>}</>}>
        {alerts.length === 0 ? <p className="text-green-700 font-semibold text-xs">✅ Tidak ada hal yang perlu perhatian pada tanggal ini.</p> : (
          <ul className="space-y-1 max-h-48 overflow-auto">
            {alerts.map((a, i) => (
              <li key={i} className={`text-xs font-semibold px-2 py-1.5 rounded-md ${a.level === 'error' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>{a.level === 'error' ? '🔴' : '🟠'} {a.text}</li>
            ))}
          </ul>
        )}
      </Section>

      {/* PER RIT / ARMADA */}
      <Section title="Progres per RIT & Armada">
        <Suspense fallback={<TableFallback />}><RitTable rits={ritRows} activeRit={rit} notify={notify} /></Suspense>
      </Section>

      {/* PO TRACKER */}
      <Section
        title={<>Live Status PO Tracker <span className="text-xs font-normal text-gray-500">(klik baris untuk detail LOT)</span></>}
        actions={<button onClick={doExport} disabled={exporting} className="px-3 min-h-10 rounded-md bg-green-700 text-white text-xs font-bold disabled:opacity-60">{exporting ? '⏳ Menyiapkan...' : '📥 Export Excel Lengkap'}</button>}
      >
        <Suspense fallback={<TableFallback />}><PoTable rows={rows} notify={notify} /></Suspense>
      </Section>

      {/* REPORT MONITORING TERPADU + ZIP FOTO (tanggal / WH / RIT dashboard) */}
      <MonitoringReportPanel date={date} wh={wh} rit={rit} notify={notify} />

      {/* EXPORT REKAP PENGIRIMAN (rentang tanggal) */}
      <ShipmentExportPanel defaultDate={date} whs={whs} defaultWh={wh} notify={notify} />

      {/* PENIMBANGAN BOX SFP (preparation) */}
      <SfpWeighingPanel notify={notify} />

      {/* PER LOT */}
      <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
        <h2 className="font-bold text-gray-900 mb-0.5">Rekonsiliasi per LOT <span className="text-xs font-normal text-gray-500">(level tanggal, semua RIT)</span></h2>
        <p className="text-xs text-gray-500 mb-2">Target order vs hasil Picking vs scan Monitoring vs Loaded. Picking dan Monitoring adalah data terpisah, jadi selisih di sini hanya sebagai pembanding.</p>
        <Suspense fallback={<TableFallback />}><LotTable lots={data?.lots ?? []} pickingHasData={!!p?.hasData} /></Suspense>
      </section>
    </>
  );
}
