'use client';
// Sub-dashboard Outbound (Order Preparation): picking, grouping, QC, monitoring scan, loading & foto dispatch.
// Progres grouping/QC/scan/loaded dihitung per RIT (armada), bukan per PO.
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { Notice } from '@/components/ui/status';
import { BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import PoTable from '@/components/dashboard/PoTable';
import LotTable from '@/components/dashboard/LotTable';
import RitTable from '@/components/dashboard/RitTable';
import ShipmentExportPanel from '@/components/dashboard/ShipmentExportPanel';
import MonitoringReportPanel from '@/components/dashboard/MonitoringReportPanel';
import SfpWeighingPanel from '@/components/dashboard/SfpWeighingPanel';
import { Attention, Section, StatCard, TableFallback, pctOf } from '@/components/dashboard/StatCard';
import { buildAlerts, summarizeOutbound, type DashboardData } from '@/lib/dashboardData';
import { exportDashboardExcel } from '@/lib/dashboardExport';

interface Props {
  data: DashboardData | null;
  date: string;
  wh: string;
  whs: string[];
  skuMap: Map<string, number>;
  loading: boolean;
  notify: (msg: string, type?: ToastType) => void;
}

export default function OutboundSection({ data, date, wh, whs, skuMap, loading, notify }: Props) {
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
      <Attention items={alerts} ready={!!data} loading={loading} />

      <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="w-full sm:w-56"><label htmlFor="dash-rit" className={FIELD_LABEL}>RIT (PO dan armada)</label>
          <select id="dash-rit" value={rit} onChange={e => setRit(e.target.value)} className={FIELD}>
            <option value="ALL">Semua RIT</option>{ritOptions.map(r => <option key={r} value={r}>{r}</option>)}
          </select></div>
        {data && <span className="text-note text-mute sm:pb-3">{sum.rit} RIT · {sum.po} PO pada tanggal ini</span>}
      </div>

      {/* SCORECARD (per RIT) */}
      <div className="mb-2 grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard ready={!!data} title="1. Picking (per tanggal)" sub={p?.hasData ? `${p.boxes} box scan${p.manual > 0 ? ` + ${p.manual} CT manual` : ''}` : 'belum ada scan picking'} value={`${p?.fulfilled ?? 0}`} total={`${p?.target ?? 0} CT`}
          pct={pctOf(p?.fulfilled ?? 0, p?.target ?? 0)} note={p && p.fumExpired > 0 ? `${p.fumExpired} box fumigasi > ${data?.ib.limit} hr` : p && p.extra > 0.05 ? `+${p.extra} CT lebih/di luar order` : undefined} />
        <StatCard ready={!!data} title="2. Grouping" sub="RIT selesai (semua PO)" value={`${sum.ritGrouping}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritGrouping, sum.rit)} />
        <StatCard ready={!!data} title="3. QC" sub="RIT selesai (semua PO)" value={`${sum.ritQc}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritQc, sum.rit)} />
        <StatCard ready={!!data} title="4. Monitoring Scan" sub={`${+sum.scanned.toFixed(1)} / ${+sum.target.toFixed(1)} CT`} value={`${sum.ritScanned}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritScanned, sum.rit)} />
        <StatCard ready={!!data} title="5. Loaded" sub={`${+sum.loaded.toFixed(1)} / ${+sum.target.toFixed(1)} CT`} value={`${sum.ritLoaded}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritLoaded, sum.rit)} />
        <StatCard ready={!!data} title="6. Foto Dispatch" sub="RIT lengkap 4/4" value={`${sum.ritPhotoFull}`} total={`${sum.rit} RIT`} pct={pctOf(sum.ritPhotoFull, sum.rit)}
          note={sum.rit > 0 && sum.ritLoaded > sum.ritPhotoFull ? `${sum.ritLoaded - sum.ritPhotoFull} RIT loaded, foto belum lengkap` : undefined} />
      </div>
      <p className="mb-5 text-note text-mute">Dihitung per RIT: RIT selesai kalau semua PO di dalamnya sudah selesai pada tahap itu{data && ` (${ritNote(sum.ritLoaded)} sudah loaded)`}.</p>

      {/* STATUS INVENTORY BALANCE */}
      {data && (
        <Notice tone={!data.ib.hasSnapshot ? 'warning' : data.ib.stale ? 'error' : 'info'} className="mb-8 !py-0">
          <span className="flex flex-wrap items-center justify-between gap-x-4">
            <span className="py-2">
              {!data.ib.hasSnapshot ? 'IB belum di-upload: pengecekan umur fumigasi tidak aktif'
                : `IB per ${data.ib.asOf?.split('-').reverse().join('-')} · batas fumigasi ${data.ib.limit} hari sampai tanggal pengiriman${data.ib.stale ? ` · ${data.ib.days} hari tidak di-update` : ''}`}
            </span>
            <Link href="/inventory" className="inline-flex min-h-tap items-center font-bold underline underline-offset-4">Lihat stok IB</Link>
          </span>
        </Notice>
      )}

      {/* PER RIT / ARMADA */}
      <Section title="Progres per RIT dan armada">
        <Suspense fallback={<TableFallback />}><RitTable rits={ritRows} activeRit={rit} loading={!data && loading} notify={notify} /></Suspense>
      </Section>

      {/* PO TRACKER */}
      <Section
        title="Status per PO" hint="Tekan nomor PO untuk detail LOT dan laporan."
        actions={<button type="button" onClick={doExport} disabled={exporting} className={BTN_SECONDARY}><Download size={16} aria-hidden />{exporting ? 'Menyiapkan...' : 'Export Excel lengkap'}</button>}
      >
        <Suspense fallback={<TableFallback />}><PoTable rows={rows} loading={!data && loading} notify={notify} /></Suspense>
      </Section>

      {/* PER LOT */}
      <Section title="Rekonsiliasi per LOT (semua RIT)"
        hint="Target order, hasil Picking, scan Monitoring, dan Loaded. Picking dan Monitoring adalah data terpisah, jadi selisih di sini hanya pembanding.">
        <Suspense fallback={<TableFallback />}><LotTable lots={data?.lots ?? []} pickingHasData={!!p?.hasData} loading={!data && loading} /></Suspense>
      </Section>

      {/* PENIMBANGAN BOX SFP (preparation) */}
      <SfpWeighingPanel notify={notify} />

      {/* REPORT MONITORING TERPADU + ZIP FOTO (tanggal / WH / RIT dashboard) */}
      <MonitoringReportPanel date={date} wh={wh} rit={rit} notify={notify} />

      {/* EXPORT REKAP PENGIRIMAN (rentang tanggal) */}
      <ShipmentExportPanel defaultDate={date} whs={whs} defaultWh={wh} notify={notify} />
    </>
  );
}
