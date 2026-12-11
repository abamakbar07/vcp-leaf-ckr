/* eslint-disable react-hooks/set-state-in-effect */
'use client';
// Dashboard multi-proses: ringkasan tanggal referensi, lalu sub-dashboard Inbound, Outbound (Order Preparation), Loading Dock.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { useToast } from '@/components/ui/Toast';
import { SegmentedTabs } from '@/components/ui/Tabs';
import OverviewSection, { type ProcessTab } from '@/components/dashboard/OverviewSection';
import OutboundSection from '@/components/dashboard/OutboundSection';
import InboundSection from '@/components/dashboard/InboundSection';
import DockSection from '@/components/dashboard/DockSection';
import { addDays, wibDate } from '@/config/dockTimeslot';
import { whOf } from '@/lib/db';
import { fetchDashboard, fetchOrderFilters, loadSkuMap, type DashboardData } from '@/lib/dashboardData';
import type { OpsOverview } from '@/lib/opsOverview';

type Tab = 'overview' | ProcessTab | 'other';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function fetchOps(date: string): Promise<OpsOverview> {
  const res = await fetch(`/api/dashboard/overview?date=${encodeURIComponent(date)}`, { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
  return body as OpsOverview;
}

const fmtDate = (ymd: string) => {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export default function DashboardPage() {
  const { notify, toast } = useToast();
  const [meta, setMeta] = useState<{ wh_id: string | null; arrival_date: string }[]>([]);
  const [skuMap, setSkuMap] = useState<Map<string, number>>(new Map());
  const [skuReady, setSkuReady] = useState(false);

  const [tab, setTab] = useState<Tab>('overview');
  const [wh, setWh] = useState('ALL');
  const [date, setDate] = useState('');
  const [today, setToday] = useState('');

  const [data, setData] = useState<DashboardData | null>(null);
  const [ops, setOps] = useState<OpsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);

  // Tanggal referensi default = hari ini (WIB). Diisi di effect supaya tidak ikut prerender.
  useEffect(() => { const t = wibDate(); setToday(t); setDate(d => d || t); }, []);

  // --- filter awal ---
  useEffect(() => {
    (async () => {
      try {
        const [m, s] = await Promise.all([fetchOrderFilters(), loadSkuMap()]);
        setMeta(m); setSkuMap(s);
      } catch (err) { notify(`❌ Gagal load filter: ${errMsg(err)}`, 'error'); }
      finally { setSkuReady(true); }
    })();
  }, [notify]);

  const whs = useMemo(() => Array.from(new Set(meta.map(whOf))).sort(), [meta]);
  const orderDates = useMemo(
    () => Array.from(new Set(meta.filter(m => wh === 'ALL' || whOf(m) === wh).map(m => m.arrival_date))).sort().reverse(),
    [meta, wh]
  );

  // --- load data ---
  const load = useCallback(async (silent = false) => {
    if (!date || !skuReady) return;
    if (!silent) setLoading(true);
    const [o, i] = await Promise.allSettled([fetchDashboard(date, wh, skuMap), fetchOps(date)]);
    if (o.status === 'fulfilled') setData(o.value); else if (!silent) notify(`❌ Gagal memuat data outbound: ${errMsg(o.reason)}`, 'error');
    if (i.status === 'fulfilled') setOps(i.value); else if (!silent) notify(`❌ Gagal memuat data inbound/dock: ${errMsg(i.reason)}`, 'error');
    setFetchedAt(new Date());
    if (!silent) setLoading(false);
  }, [date, wh, skuMap, skuReady, notify]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => load(true), 30000);
    return () => clearInterval(id);
  }, [auto, load]);

  // Data dari tanggal lain jangan ditampilkan sementara tanggal baru dimuat
  const outbound = data && data.date === date ? data : null;
  const opsNow = useMemo<OpsOverview | null>(() => {
    if (!ops || ops.date !== date) return null;
    if (wh === 'ALL') return ops;
    return { ...ops, inbound: { ...ops.inbound, docs: ops.inbound.docs.filter(d => d.wh === wh) } };
  }, [ops, date, wh]);

  const shift = (n: number) => date && setDate(addDays(date, n));

  return (
    <PageContainer width="wide">
      {toast}
      <PageHeader title="Dashboard Operasional" description="Ringkasan harian per tanggal referensi, lalu detail tiap proses: Inbound, Outbound (Order Preparation) dan Loading Dock." />

      {/* FILTER GLOBAL */}
      <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 mb-4">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 [&>*]:min-w-0">
          <div className="col-span-2"><label className={FIELD_LABEL}>Tanggal Referensi</label>
            <div className="flex gap-1">
              <button type="button" onClick={() => shift(-1)} className="min-h-10 px-3 rounded-md border border-gray-300 bg-white font-bold" aria-label="Hari sebelumnya">‹</button>
              <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={FIELD} />
              <button type="button" onClick={() => shift(1)} className="min-h-10 px-3 rounded-md border border-gray-300 bg-white font-bold" aria-label="Hari berikutnya">›</button>
            </div></div>
          <div><label className={FIELD_LABEL}>Lompat ke tanggal order</label>
            <select value={orderDates.includes(date) ? date : ''} onChange={e => e.target.value && setDate(e.target.value)} className={FIELD}>
              <option value="">-- pilih --</option>{orderDates.map(d => <option key={d} value={d}>{d}</option>)}
            </select></div>
          <div><label className={FIELD_LABEL}>Warehouse</label>
            <select value={wh} onChange={e => setWh(e.target.value)} className={FIELD}><option value="ALL">-- SEMUA --</option>{whs.map(w => <option key={w} value={w}>{w}</option>)}</select></div>
          <div className="flex items-end gap-2">
            <button type="button" onClick={() => today && setDate(today)} disabled={date === today} className="flex-1 min-h-10 rounded-md border border-slate-900 bg-white text-slate-900 font-bold text-xs disabled:opacity-50">Hari ini</button>
          </div>
          <div className="flex items-end gap-2">
            <button type="button" onClick={() => load()} disabled={loading} className="flex-1 min-h-10 rounded-md bg-slate-900 text-white font-bold text-xs hover:bg-slate-800 disabled:opacity-60">{loading ? '⏳' : '🔄 Refresh'}</button>
          </div>
        </div>
        <div className="flex flex-wrap justify-between items-center gap-2 mt-2 text-xs text-gray-600">
          <span className="font-bold text-gray-900">📅 {fmtDate(date)}{date && date === today && <span className="ml-1 rounded bg-green-100 px-1.5 text-green-800">hari ini</span>}</span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} className="w-4 h-4 accent-gray-900" /> Auto-refresh 30 detik
            </label>
            <span>{fetchedAt ? `Terakhir diperbarui ${fetchedAt.toLocaleTimeString('id-ID')}` : 'Memuat...'}</span>
          </div>
        </div>
        {wh !== 'ALL' && <p className="mt-1 text-[11px] text-gray-500">Filter warehouse berlaku untuk Inbound &amp; Outbound. Loading Dock selalu menampilkan semua kendaraan.</p>}
      </div>

      <SegmentedTabs<Tab> className="mb-4" ariaLabel="Proses" value={tab} onChange={setTab} size="lg" items={[
        { key: 'overview', label: '📊 Ringkasan', activeClass: 'bg-slate-900 text-white' },
        { key: 'inbound', label: '📦 Inbound' },
        { key: 'outbound', label: '🧺 Outbound (Order Prep)', activeClass: 'bg-orange-600 text-white' },
        { key: 'dock', label: '🚚 Loading Dock', activeClass: 'bg-green-700 text-white' },
        { key: 'other', label: '🧩 Lainnya', activeClass: 'bg-gray-500 text-white' },
      ]} />

      {tab === 'overview' && <OverviewSection outbound={outbound} ops={opsNow} onOpen={setTab} />}
      {tab === 'inbound' && <InboundSection docs={opsNow?.inbound.docs ?? []} error={opsNow?.inbound.error ?? null} />}
      {tab === 'outbound' && <OutboundSection data={outbound} date={date} wh={wh} whs={whs} skuMap={skuMap} notify={notify} />}
      {tab === 'dock' && <DockSection vehicles={opsNow?.dock.vehicles ?? []} plans={opsNow?.dock.plans ?? []} error={opsNow?.dock.error ?? null} />}
      {tab === 'other' && (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-500">
          🧩 Sub-dashboard proses lain akan ditambahkan di sini (future).
        </div>
      )}
    </PageContainer>
  );
}
