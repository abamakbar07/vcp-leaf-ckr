/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { fetchOrders } from '@/lib/orders';
import { loadSkuMaster, type SkuMasterRow } from '@/lib/sku';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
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

// Tab utama = jenis pekerjaan, pilihan di bawahnya = satu bagian. Id bagian juga dipakai di URL (/admin#sku-master).
const GROUPS = [
  { key: 'master', title: 'Data master', items: [{ id: 'inventory-balance', label: 'Inventory Balance' }, { id: 'sku-master', label: 'SKU Master' }] },
  { key: 'order', title: 'Order', items: [{ id: 'import-order', label: 'Import Order' }, { id: 'master-orders', label: 'Master Order' }] },
  { key: 'scan', title: 'Data scan', items: [{ id: 'tracing', label: 'Tracing box' }, { id: 'query-scan', label: 'Query per tanggal' }, { id: 'export-scan', label: 'Export per PO' }] },
  { key: 'report', title: 'Laporan', items: [{ id: 'monitoring-report', label: 'Monitoring Bulanan' }, { id: 'share-links', label: 'Tautan laporan' }] },
] as const;
type Group = (typeof GROUPS)[number];
type SectionId = Group['items'][number]['id'];
const SECTION_IDS: SectionId[] = GROUPS.flatMap(g => g.items.map(i => i.id));
const groupOf = (id: SectionId): Group => GROUPS.find(g => g.items.some(i => i.id === id)) ?? GROUPS[0];

const onHashChange = (cb: () => void) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb); };
const readHash = () => window.location.hash.slice(1);
const serverHash = () => '';

export default function AdminPage() {
  const { notify, toast } = useToast();
  const [skuRows, setSkuRows] = useState<SkuMasterRow[]>([]);
  const [hasTypeColumn, setHasTypeColumn] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [sinceDays, setSinceDays] = useState<number | null>(60); // rentang order yang dimuat (null = semua)
  const [loading, setLoading] = useState(true);
  const [wantedSkus, setWantedSkus] = useState<string[]>([]); // SKU dari Import Order yang perlu didaftarkan

  // Bagian aktif mengikuti URL: tautan lama (#sku-master), refresh dan tombol Back tetap bekerja
  const hash = useSyncExternalStore(onHashChange, readHash, serverHash);
  const active = SECTION_IDS.find(id => id === hash) ?? SECTION_IDS[0];
  const group = groupOf(active);
  // Bagian yang pernah dibuka tetap terpasang (disembunyikan), supaya preview file / hasil pencarian / upload yang berjalan
  // tidak hilang saat pindah tab. Yang terakhir dibuka ada di ujung.
  const [opened, setOpened] = useState<SectionId[]>([]);
  if (opened[opened.length - 1] !== active) setOpened([...opened.filter(id => id !== active), active]);

  const go = (id: SectionId) => { if (id === active) return; window.location.hash = id; window.scrollTo(0, 0); };
  const goGroup = (key: Group['key']) => {
    const items: readonly { id: SectionId }[] = GROUPS.find(g => g.key === key)!.items;
    go([...opened].reverse().find(id => items.some(i => i.id === id)) ?? items[0].id);
  };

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

  const section = (id: SectionId) => {
    switch (id) {
      case 'inventory-balance': return <InventoryImportSection notify={notify} />;
      case 'sku-master': return <SkuMasterSection rows={skuRows} hasTypeColumn={hasTypeColumn} onSaved={loadSku} notify={notify} wanted={wantedSkus} onBackToOrder={() => { setWantedSkus([]); go('import-order'); }} />;
      case 'import-order': return <OrderImportSection skuMap={skuMap} onSaved={loadMaster} notify={notify} onAddSkus={lots => { setWantedSkus(lots); go('sku-master'); }} />;
      case 'master-orders': return <MasterOrdersSection orders={orders} skuMap={skuMap} sinceDays={sinceDays} onSinceDaysChange={setSinceDays} loading={loading} onReload={loadMaster} notify={notify} />;
      case 'tracing': return <MaterialTraceSection notify={notify} />;
      case 'query-scan': return <ScanQuerySection notify={notify} />;
      case 'export-scan': return <ExportSection orders={orders} notify={notify} />;
      case 'monitoring-report': return <MonthlyMonitoringReportSection orders={orders} notify={notify} />;
      case 'share-links': return <ShareLinksSection notify={notify} />;
    }
  };

  return (
    <PageContainer>
      {toast}
      <PageHeader title="Admin Panel" description="Data master, order, data scan, dan laporan." />
      <SegmentedTabs ariaLabel="Jenis pekerjaan" items={GROUPS.map(g => ({ key: g.key, label: g.title }))} value={group.key} onChange={goGroup} />
      <nav aria-label={`Bagian ${group.title}`} className="my-3 flex flex-wrap gap-2">
        {group.items.map(i => (
          <button key={i.id} type="button" aria-current={i.id === active ? 'page' : undefined} onClick={() => go(i.id)}
            className={`min-h-tap border px-3 text-note font-bold ${i.id === active ? 'border-ink bg-ink text-page' : 'border-mute bg-page text-ink hover:bg-soft'}`}>
            {i.label}
          </button>
        ))}
      </nav>
      <Suspense fallback={<div className="py-4 text-mute">Memuat halaman admin...</div>}>
        {SECTION_IDS.filter(id => opened.includes(id)).map(id => <div key={id} data-section={id} hidden={id !== active}>{section(id)}</div>)}
      </Suspense>
    </PageContainer>
  );
}
