/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { fetchOrders } from '@/lib/orders';
import { loadSkuMaster, type SkuMasterRow } from '@/lib/sku';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { useToast } from '@/components/ui/Toast';
import SkuMasterSection from '@/components/admin/SkuMasterSection';
import OrderImportSection from '@/components/admin/OrderImportSection';
import ExportSection from '@/components/admin/ExportSection';
import ScanQuerySection from '@/components/admin/ScanQuerySection';
import ShareLinksSection from '@/components/admin/ShareLinksSection';
import MasterOrdersSection from '@/components/admin/MasterOrdersSection';
import InventoryImportSection from '@/components/admin/InventoryImportSection';
import MaterialTraceSection from '@/components/admin/MaterialTraceSection';
import MonthlyMonitoringReportSection from '@/components/admin/MonthlyMonitoringReportSection';

// Menu seksi, dikelompokkan menurut pekerjaan. Urutannya sama dengan urutan seksi di halaman.
const GROUPS = [
  { title: 'Data master', items: [{ id: 'inventory-balance', label: 'Inventory Balance' }, { id: 'sku-master', label: 'SKU Master' }] },
  { title: 'Order', items: [{ id: 'import-order', label: 'Import Order' }, { id: 'master-orders', label: 'Master Order' }] },
  { title: 'Data scan', items: [{ id: 'tracing', label: 'Tracing' }, { id: 'query-scan', label: 'Query' }, { id: 'export-scan', label: 'Export' }] },
  { title: 'Laporan', items: [{ id: 'monitoring-report', label: 'Monitoring Bulanan' }, { id: 'share-links', label: 'Tautan' }] },
] as const;

function GroupLinks({ onPick }: { onPick?: () => void }) {
  return GROUPS.map(g => (
    <div key={g.title}>
      <p className="text-note font-semibold text-mute lg:text-xs">{g.title}</p>
      <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:flex lg:gap-x-4">
        {g.items.map(s => (
          <li key={s.id}>
            <a href={`#${s.id}`} onClick={onPick}
              className="flex min-h-tap items-center border-b border-line text-body font-bold text-ink hover:border-ink lg:min-h-8 lg:whitespace-nowrap lg:border-b-2 lg:border-transparent lg:text-note">
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  ));
}

/** Menempel di atas: tombol "Menu bagian" di HP / tablet, deretan kelompok di layar lebar */
function SectionNav() {
  const [open, setOpen] = useState(false);
  return (
    <nav aria-label="Bagian Admin Panel" className="sticky top-[var(--app-header-h)] z-40 -mx-3 mb-4 border-b border-line bg-page px-3 sm:-mx-4 sm:px-4"
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <div className="hidden justify-between gap-x-6 py-1.5 lg:flex"><GroupLinks /></div>
      <div className="lg:hidden">
        <button type="button" aria-expanded={open} aria-controls="admin-menu" onClick={() => setOpen(o => !o)}
          className="flex min-h-12 w-full items-center justify-between gap-2 text-body font-extrabold text-ink">
          Menu bagian
          <ChevronDown size={20} strokeWidth={3} aria-hidden className={open ? 'rotate-180' : ''} />
        </button>
        {open && (
          <div id="admin-menu" className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] space-y-3 overflow-y-auto border-t border-line border-b-[3px] border-b-ink bg-page px-3 pt-3 pb-4 sm:px-4">
            <GroupLinks onPick={() => setOpen(false)} />
          </div>
        )}
      </div>
    </nav>
  );
}

// scroll-mt: judul seksi tidak tertutup bar navigasi + menu seksi yang menempel
const sectionCls = 'scroll-mt-[calc(var(--app-header-h)_+_4rem)]';

export default function AdminPage() {
  const { notify, toast } = useToast();
  const [skuRows, setSkuRows] = useState<SkuMasterRow[]>([]);
  const [hasTypeColumn, setHasTypeColumn] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [sinceDays, setSinceDays] = useState<number | null>(60); // rentang order yang dimuat (null = semua)
  const [loading, setLoading] = useState(true);

  const skuMap = useMemo(() => new Map(skuRows.map(r => [r.lot_code, r.std_net_weight_kg] as const)), [skuRows]);

  const loadSku = useCallback(async () => {
    try {
      const { rows, hasTypeColumn: has } = await loadSkuMaster();
      setSkuRows(rows); setHasTypeColumn(has);
    } catch (err: any) { notify(`❌ Gagal load SKU Master: ${err.message}`, 'error'); }
  }, [notify]);

  const loadMaster = useCallback(async () => {
    setLoading(true);
    try { setOrders(await fetchOrders(sinceDays)); }
    catch (err: any) { notify(`❌ Gagal load master data: ${err.message}`, 'error'); }
    finally { setLoading(false); }
  }, [notify, sinceDays]);

  useEffect(() => { loadSku(); }, [loadSku]);
  useEffect(() => { loadMaster(); }, [loadMaster]);

  return (
    <PageContainer>
      {toast}
      <PageHeader title="Admin Panel" description="Data master, order, data scan, dan laporan." />
      <SectionNav />
      <Suspense fallback={<div className="py-4 text-mute">Memuat halaman admin...</div>}>
        <div id="inventory-balance" className={sectionCls}><InventoryImportSection notify={notify} /></div>
        <div id="sku-master" className={sectionCls}><SkuMasterSection rows={skuRows} hasTypeColumn={hasTypeColumn} onSaved={loadSku} notify={notify} /></div>
        <div id="import-order" className={sectionCls}><OrderImportSection skuMap={skuMap} onSaved={loadMaster} notify={notify} /></div>
        <div id="master-orders" className={sectionCls}><MasterOrdersSection orders={orders} skuMap={skuMap} sinceDays={sinceDays} onSinceDaysChange={setSinceDays} loading={loading} onReload={loadMaster} notify={notify} /></div>
        <div id="tracing" className={sectionCls}><MaterialTraceSection notify={notify} /></div>
        <div id="query-scan" className={sectionCls}><ScanQuerySection notify={notify} /></div>
        <div id="export-scan" className={sectionCls}><ExportSection orders={orders} notify={notify} /></div>
        <div id="monitoring-report" className={sectionCls}><MonthlyMonitoringReportSection orders={orders} notify={notify} /></div>
        <div id="share-links" className={sectionCls}><ShareLinksSection notify={notify} /></div>
      </Suspense>
    </PageContainer>
  );
}
