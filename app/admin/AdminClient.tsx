/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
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

// Navigasi cepat antar seksi (halaman admin panjang, terutama di HP)
const SECTIONS = [
  { id: 'inventory-balance', label: 'Inventory Balance' },
  { id: 'tracing', label: 'Tracing Material' },
  { id: 'sku-master', label: 'SKU Master' },
  { id: 'import-order', label: 'Import Order' },
  { id: 'export-scan', label: 'Export Scan Log' },
  { id: 'query-scan', label: 'Query Data Scan' },
  { id: 'monitoring-report', label: 'Report Monitoring Bulanan' },
  { id: 'share-links', label: 'Tautan Laporan' },
  { id: 'master-orders', label: 'Master Order' },
] as const;

function SectionNav() {
  return (
    <nav aria-label="Admin sections"
      className="sticky top-[var(--app-header-h)] z-30 -mx-3 mb-3 flex gap-1.5 overflow-x-auto border-b border-gray-200 bg-gray-50/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4">
      {SECTIONS.map(s => (
        <a key={s.id} href={`#${s.id}`}
          className="flex min-h-9 shrink-0 items-center rounded-full border border-gray-300 bg-white px-3 text-xs font-bold text-gray-700 hover:bg-gray-100">
          {s.label}
        </a>
      ))}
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
      <PageHeader title="Admin Panel" description="Inventory balance, tracing material, SKU master, import order, export scan log, query data scan, report monitoring bulanan & link report evidence." />
      <SectionNav />
      <Suspense fallback={<div className="p-4 text-gray-400">Memuat halaman admin...</div>}>
        <div id="inventory-balance" className={sectionCls}><InventoryImportSection notify={notify} /></div>
        <div id="tracing" className={sectionCls}><MaterialTraceSection notify={notify} /></div>
        <div id="sku-master" className={sectionCls}><SkuMasterSection rows={skuRows} hasTypeColumn={hasTypeColumn} onSaved={loadSku} notify={notify} /></div>
        <div id="import-order" className={sectionCls}><OrderImportSection skuMap={skuMap} onSaved={loadMaster} notify={notify} /></div>
        <div id="export-scan" className={sectionCls}><ExportSection orders={orders} notify={notify} /></div>
        <div id="query-scan" className={sectionCls}><ScanQuerySection notify={notify} /></div>
        <div id="monitoring-report" className={sectionCls}><MonthlyMonitoringReportSection orders={orders} notify={notify} /></div>
        <div id="share-links" className={sectionCls}><ShareLinksSection notify={notify} /></div>
        <div id="master-orders" className={sectionCls}><MasterOrdersSection orders={orders} skuMap={skuMap} sinceDays={sinceDays} onSinceDaysChange={setSinceDays} loading={loading} onReload={loadMaster} notify={notify} /></div>
      </Suspense>
    </PageContainer>
  );
}