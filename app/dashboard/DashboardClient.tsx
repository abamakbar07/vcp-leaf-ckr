/* eslint-disable react-hooks/set-state-in-effect */
'use client';
// Dashboard multi-proses: ringkasan tanggal referensi, lalu sub-dashboard Inbound, Outbound (Order Preparation), Loading Dock.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { BTN_SECONDARY, CHECK_ROW, FIELD } from '@/components/ui/styles';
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

type Tab = 'overview' | ProcessTab;

const ICON_BTN = 'inline-flex min-h-tap min-w-tap shrink-0 items-center justify-center';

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
  const [more, setMore] = useState(false);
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

  // Belum pernah selesai memuat, atau sedang memuat: bedakan dari "gagal"
  const pending = loading || !fetchedAt;

  const shift = (n: number) => date && setDate(addDays(date, n));

  return (
    <PageContainer width="wide">
      {toast}
      <PageHeader className="!mb-2" title="Dashboard" />

      {/* FILTER: di HP hanya tanggal, gudang, muat ulang; sisanya di balik tombol "Lainnya" */}
      <div className="mb-3 border-b border-line pb-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-0 gap-1 max-sm:w-full">
            <button type="button" onClick={() => shift(-1)} className={`${ICON_BTN} border border-mute`} aria-label="Hari sebelumnya"><ChevronLeft size={22} aria-hidden /></button>
            <input type="date" aria-label="Tanggal referensi" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={`${FIELD} min-w-0 max-sm:flex-1 sm:w-40`} />
            <button type="button" onClick={() => shift(1)} className={`${ICON_BTN} border border-mute`} aria-label="Hari berikutnya"><ChevronRight size={22} aria-hidden /></button>
            <button type="button" onClick={() => load()} disabled={loading} className={`${ICON_BTN} bg-ink text-page disabled:opacity-60`} aria-label="Muat ulang" title="Muat ulang">
              <RefreshCw size={20} aria-hidden className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
          <div className="flex min-w-0 gap-2 max-sm:w-full">
            <select aria-label="Gudang" value={wh} onChange={e => setWh(e.target.value)} className={`${FIELD} min-w-0 max-sm:flex-1 sm:w-44`}><option value="ALL">Semua WH</option>{whs.map(w => <option key={w} value={w}>{w}</option>)}</select>
            <button type="button" onClick={() => today && setDate(today)} disabled={date === today} className={`${BTN_SECONDARY} shrink-0`}>Hari ini</button>
            <button type="button" onClick={() => setMore(v => !v)} aria-expanded={more} aria-controls="dash-more" className={`${BTN_SECONDARY} shrink-0 lg:hidden`}>
              Lainnya <ChevronDown size={16} aria-hidden className={more ? 'rotate-180' : ''} />
            </button>
          </div>
          <div id="dash-more" className={`${more ? 'flex' : 'hidden'} flex-wrap items-center gap-x-4 gap-y-2 max-sm:w-full lg:flex`}>
            <select aria-label="Lompat ke tanggal order" value={orderDates.includes(date) ? date : ''} onChange={e => e.target.value && setDate(e.target.value)} className={`${FIELD} max-sm:w-full sm:w-56`}>
              <option value="">Lompat ke tanggal order</option>{orderDates.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
            <label className={CHECK_ROW}>
              <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} className="h-5 w-5 accent-ink" /> Muat otomatis tiap 30 detik
            </label>
          </div>
        </div>
        <p className="mt-2 text-note text-mute">
          <span className="font-bold text-ink">{fmtDate(date)}{date && date === today && ' (hari ini)'}</span>
          {' · '}{fetchedAt ? `Terakhir diperbarui ${fetchedAt.toLocaleTimeString('id-ID')}` : 'Memuat...'}
        </p>
        {wh !== 'ALL' && <p className="text-note text-mute">Filter gudang berlaku untuk Inbound dan Outbound. Loading Dock selalu menampilkan semua kendaraan.</p>}
      </div>

      <SegmentedTabs<Tab> className="mb-5" ariaLabel="Proses" value={tab} onChange={setTab} size="lg" items={[
        { key: 'overview', label: 'Ringkasan' },
        { key: 'inbound', label: 'Inbound' },
        { key: 'outbound', label: 'Outbound' },
        { key: 'dock', label: 'Loading Dock' },
      ]} />

      {tab === 'overview' && <OverviewSection outbound={outbound} ops={opsNow} loading={pending} onOpen={setTab} />}
      {tab === 'inbound' && <InboundSection docs={opsNow?.inbound.docs ?? []} error={opsNow?.inbound.error ?? null} ready={!!opsNow} loading={pending} />}
      {tab === 'outbound' && <OutboundSection data={outbound} date={date} wh={wh} whs={whs} skuMap={skuMap} loading={pending} notify={notify} />}
      {tab === 'dock' && <DockSection vehicles={opsNow?.dock.vehicles ?? []} plans={opsNow?.dock.plans ?? []} error={opsNow?.dock.error ?? null} ready={!!opsNow} loading={pending} />}
    </PageContainer>
  );
}
