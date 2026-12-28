'use client';
// Modul DCC: Hitung (checker scan per lokasi), Dashboard (progress, akurasi, heatmap), Kelola (Admin).
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { StatusIcon } from '@/components/ui/status';
import { BTN_SECONDARY, FIELD } from '@/components/ui/styles';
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

  const ibNote = ib && (ib.needs_new ? (
    <div role="alert" className="mb-3 flex gap-3 bg-bad p-3 text-body font-bold text-on-status">
      <StatusIcon tone="error" size={26} />
      <span>
        Upload Inventory Balance terbaru dulu sebelum mulai DCC. IB yang aktif sekarang adalah IB lama sebelum modul DCC dipasang.
        {canAccessModule(user?.role ?? 'Security', 'admin') && <> <Link href="/admin" className="inline-flex min-h-tap items-center underline underline-offset-4">Buka Admin Panel untuk upload IB</Link></>}
      </span>
    </div>
  ) : ib.stale ? (
    <div className="mb-3 flex gap-3 bg-warn p-3 text-body font-semibold text-on-gold">
      <StatusIcon tone="warning" size={26} />
      <span>IB aktif per {fmtDate(ib.as_of_date)} belum diperbarui hari ini. Upload IB terbaru sebelum scan supaya barang yang sudah keluar tidak tercatat selisih.</span>
    </div>
  ) : <p className="mb-3 text-note text-mute">IB aktif per {fmtDate(ib.as_of_date)}, diupload {fmtDateTime(ib.finalized_at)}.</p>);

  // Layar hitung: tanpa judul & tab, supaya hasil scan dan kolom scan terlihat tanpa menggulir. Peringatan IB pindah ke bawahnya.
  const inCountTab = currentTab === 'count' && canScan;
  const counting = !!active && inCountTab;

  return (
    <PageContainer width="wide" className={counting ? '!px-0 !pt-0' : ''}>
      {toast}
      {!counting && <PageHeader
        title="DCC (Cycle Count)"
        description={data?.cycle ? `${data.cycle.name} · ${data.cycle.zone_groups.join(', ')} · ${data.cycle.status === 'OPEN' ? 'berjalan' : 'ditutup'}` : 'Cycle count harian per lokasi'}
        actions={
          <>
            {data && data.cycles.length > 1 && (
              <select aria-label="Pilih siklus" value={cycleId || String(data.cycle?.id ?? '')}
                onChange={e => { setCycleId(e.target.value); setActive(null); void load(e.target.value); }}
                className={`${FIELD} min-w-0 flex-1 sm:w-auto sm:flex-none`}>
                {data.cycles.map(c => <option key={c.id} value={c.id}>{c.name}{c.status === 'OPEN' ? '' : ' (ditutup)'}</option>)}
              </select>
            )}
            <button type="button" onClick={reload} disabled={loading} className={BTN_SECONDARY}>
              <RefreshCw size={18} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} /> Muat ulang
            </button>
          </>
        }
      />}

      {!counting && ibNote}

      {user === undefined || !data ? (
        <div className="py-10 text-center text-body text-mute">{user !== undefined && !loading ? 'Data belum bisa dimuat. Tekan Muat ulang.' : 'Memuat...'}</div>
      ) : (
        <>
          {tabs.length > 1 && !counting && <SegmentedTabs className="mb-4" ariaLabel="Menu DCC" items={tabs} value={currentTab} onChange={setTab} />}
          {inCountTab && (
            <div className={counting ? '' : 'max-sm:-mx-3'}>
              <CountTab data={data} notify={notify} active={active} onActive={setActive} onChanged={reload} />
            </div>
          )}
          {currentTab === 'dashboard' && <DashboardTab data={data} canScan={canScan} onCount={onCount} notify={notify} onChanged={reload} />}
          {currentTab === 'manage' && canPlan && <ManageTab data={data} notify={notify} onChanged={reload} />}
        </>
      )}
      {counting && <div className="px-3 pt-4 sm:px-4">{ibNote}</div>}
    </PageContainer>
  );
}
