/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { fetchOrders } from '@/lib/orders';
import { loadSkuMaster, type SkuMasterRow } from '@/lib/sku';
import { AppNav } from '@/components/AppNav';
import { useToast } from '@/components/ui/Toast';
import SkuMasterSection from '@/components/admin/SkuMasterSection';
import OrderImportSection from '@/components/admin/OrderImportSection';
import ExportSection from '@/components/admin/ExportSection';
import ShareLinksSection from '@/components/admin/ShareLinksSection';
import MasterOrdersSection from '@/components/admin/MasterOrdersSection';
import InventoryImportSection from '@/components/admin/InventoryImportSection';

export default function AdminPage() {
  const { notify, toast } = useToast();
  const [skuRows, setSkuRows] = useState<SkuMasterRow[]>([]);
  const [hasTypeColumn, setHasTypeColumn] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [sinceDays, setSinceDays] = useState<number | null>(60); // rentang order yang dimuat (null = semua)
  const [loading, setLoading] = useState(true);
  const [checker, setChecker] = useState('');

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

  useEffect(() => { setChecker(localStorage.getItem('hms_checker_name') || ''); loadSku(); }, [loadSku]);
  useEffect(() => { loadMaster(); }, [loadMaster]);

  return (
    <div className="w-full max-w-6xl mx-auto p-3 sm:p-4 bg-gray-50 min-h-screen text-sm">
      <AppNav />
      {toast}
      <Suspense fallback={<div className="p-4 text-gray-400">Memuat halaman admin...</div>}>
        <InventoryImportSection checker={checker} notify={notify} />
        <SkuMasterSection rows={skuRows} hasTypeColumn={hasTypeColumn} onSaved={loadSku} notify={notify} />
        <OrderImportSection skuMap={skuMap} onSaved={loadMaster} notify={notify} />
        <ExportSection orders={orders} notify={notify} />
        <ShareLinksSection notify={notify} />
        <MasterOrdersSection orders={orders} sinceDays={sinceDays} onSinceDaysChange={setSinceDays} loading={loading} onReload={loadMaster} notify={notify} />
      </Suspense>
    </div>
  );
}