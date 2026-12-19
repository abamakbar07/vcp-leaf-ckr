'use client';
// Modul DCC: Hitung (checker scan per lokasi), Dashboard (progress, akurasi, heatmap), Kelola (Admin).
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/lib/apiClient';
import { canAccessModule, type AuthenticatedUser } from '@/lib/auth/rbac';
import type { DccCountDetail, DccOverview } from '@/lib/dcc';
import { CountTab } from '@/components/dcc/CountTab';
import { DashboardTab } from '@/components/dcc/DashboardTab';
import { ManageTab } from '@/components/dcc/ManageTab';
import { fmtDate, fmtDateTime } from '@/components/dcc/ui';

type Tab = 'count' | 'dashboard' | 'manage';

export default function DccClient() {
  const { notify, toast } = useToast();
  const [user, setUser] = useState<AuthenticatedUser | null | undefined>(undefined);
  const [data, setData] = useState<DccOverview | null>(null);
  const [cycleId, setCycleId] = useState<string>('');
  const [tab, setTab] = useState<Tab | null>(null);
  const [active, setActive] = useState<DccCountDetail | null>(null);
  const [loading, setLoading] = useState(false);

  const canScan = !!user && canAccessModule(user.role, 'dccScan');
  const canPlan = !!user && canAccessModule(user.role, 'dccPlan');

  const load = useCallback(async (cycle?: string) => {
    setLoading(true);
    try {
      const d = await api<DccOverview>(`/api/dcc/overview${cycle ? `?cycle=${encodeURIComponent(cycle)}` : ''}`);
      setData(d);
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(r => r.json()).then(d => setUser(d.user ?? null)).catch(() => setUser(null));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const currentTab: Tab = tab ?? (canScan && !canPlan ? 'count' : 'dashboard');
  const tabs: { key: Tab; label: string }[] = [
    ...(canScan ? [{ key: 'count' as Tab, label: 'Hitung' }] : []),
    { key: 'dashboard', label: 'Dashboard' },
    ...(canPlan ? [{ key: 'manage' as Tab, label: 'Kelola' }] : []),
  ];

  const onCount = useCallback((locationId: string) => {
    if (!data?.cycle) return;
    api<{ resumed: boolean; count: DccCountDetail }>('/api/dcc/counts', { method: 'POST', json: { cycle_id: data.cycle.id, location_id: locationId } })
      .then(r => { setActive(r.count); setTab('count'); })
      .catch(e => notify((e as Error).message, 'error'));
  }, [data, notify]);

  const reload = useCallback(() => { void load(cycleId || undefined); }, [load, cycleId]);

  const ib = data?.ib;

  return (
    <PageContainer width="wide">
      {toast}
      <PageHeader
        title="DCC (Cycle Count)"
        description={data?.cycle ? `${data.cycle.name} · ${data.cycle.zone_groups.join(', ')} · ${data.cycle.status === 'OPEN' ? 'berjalan' : 'ditutup'}` : 'Cycle count harian per lokasi'}
        actions={
          <>
            {data && data.cycles.length > 1 && (
              <select aria-label="Pilih siklus" value={cycleId || String(data.cycle?.id ?? '')}
                onChange={e => { setCycleId(e.target.value); setActive(null); void load(e.target.value); }}
                className="min-h-10 rounded-md border border-gray-300 bg-white px-2 text-sm font-semibold">
                {data.cycles.map(c => <option key={c.id} value={c.id}>{c.name}{c.status === 'OPEN' ? '' : ' (ditutup)'}</option>)}
              </select>
            )}
            <button type="button" onClick={reload} disabled={loading} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 text-xs font-bold text-gray-800 hover:bg-gray-100 disabled:opacity-50">
              <RefreshCw size={14} aria-hidden className={loading ? 'animate-spin' : ''} /> Muat ulang
            </button>
          </>
        }
      />

      {ib && ib.needs_new && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
          Upload Inventory Balance terbaru dulu sebelum mulai DCC. IB yang aktif sekarang adalah IB lama sebelum modul DCC dipasang.
          {canAccessModule(user?.role ?? 'Security', 'admin') && <> <Link href="/admin" className="underline">Buka Admin Panel untuk upload IB</Link></>}
        </div>
      )}
      {ib && !ib.needs_new && ib.stale && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
          IB aktif per {fmtDate(ib.as_of_date)} belum diperbarui hari ini. Upload IB terbaru sebelum scan supaya barang yang sudah keluar tidak tercatat selisih.
        </div>
      )}
      {ib && !ib.needs_new && !ib.stale && (
        <p className="mb-3 text-xs text-gray-500">IB aktif per {fmtDate(ib.as_of_date)}, diupload {fmtDateTime(ib.finalized_at)}.</p>
      )}

      {user === undefined || !data ? (
        <div className="p-6 text-center text-gray-400">Memuat...</div>
      ) : (
        <>
          {tabs.length > 1 && !active && (
            <SegmentedTabs className="mb-3" fullWidth={false} ariaLabel="Menu DCC" items={tabs} value={currentTab} onChange={setTab} />
          )}
          {currentTab === 'count' && canScan && (
            <CountTab data={data} notify={notify} active={active} onActive={setActive} onChanged={reload} />
          )}
          {currentTab === 'dashboard' && <DashboardTab data={data} canScan={canScan} onCount={onCount} notify={notify} onChanged={reload} />}
          {currentTab === 'manage' && canPlan && <ManageTab data={data} notify={notify} onChanged={reload} />}
        </>
      )}
    </PageContainer>
  );
}
