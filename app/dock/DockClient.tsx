'use client';
// Timeslot Loading Dock: kedatangan armada (Security/Checker), planning & rekap (Admin).
import { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { canAccessModule, type AuthenticatedUser } from '@/lib/auth/rbac';
import { copyText } from '@/lib/clipboard';
import ArrivalsTab from '@/components/dock/ArrivalsTab';
import PlanSection from '@/components/dock/PlanSection';
import DockRecap from '@/components/dock/DockRecap';

type Tab = 'arrivals' | 'plan' | 'recap';

export default function DockPage() {
  const { notify, toast } = useToast();
  const [user, setUser] = useState<AuthenticatedUser | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('arrivals');
  const [registerUrl, setRegisterUrl] = useState('/dock/register');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRegisterUrl(`${window.location.origin}/dock/register`);
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(r => r.json()).then(d => setUser(d.user ?? null)).catch(() => setUser(null));
  }, []);

  const canDock = !!user && canAccessModule(user.role, 'dock');
  const isAdmin = !!user && canAccessModule(user.role, 'dockPlan');

  const tabs: [Tab, string][] = [['arrivals', '🚚 Kedatangan'], ...(isAdmin ? [['plan', '🗓️ Planning'], ['recap', '📋 Rekap']] as [Tab, string][] : [])];

  // Link form driver: di HP cukup tombol Buka + Salin; URL lengkap tampil di layar lebar
  const driverLink = (
    <div className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-2 py-1.5 sm:w-auto">
      <span className="shrink-0 text-[11px] text-gray-500">Form driver<span className="hidden sm:inline"> (QR pos security)</span>:</span>
      <a href="/dock/register" target="_blank" rel="noopener noreferrer" className="hidden min-w-0 truncate text-xs font-bold underline md:inline">{registerUrl}</a>
      <span className="ml-auto flex shrink-0 gap-1.5">
        <a href="/dock/register" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 rounded-md border border-gray-300 px-2 text-[11px] font-bold md:hidden">
          <ExternalLink size={13} aria-hidden /> Buka
        </a>
        <button type="button" onClick={async () => notify((await copyText(registerUrl)) ? '✅ Link form driver tersalin.' : '❌ Gagal menyalin', 'success')}
          className="inline-flex min-h-9 items-center gap-1 rounded-md border border-gray-300 px-2 text-[11px] font-bold hover:bg-gray-100">
          <Copy size={13} aria-hidden /> Salin
        </button>
      </span>
    </div>
  );

  return (
    <PageContainer>
      {toast}

      <PageHeader
        title="Timeslot Loading Dock"
        description="Registrasi armada → evidence gate (security) → bongkar/muat → report WhatsApp"
        actions={driverLink}
      />

      {user === undefined && <div className="p-6 text-center text-gray-400">Memuat...</div>}
      {user !== undefined && !canDock && (
        <div className="p-6 text-center bg-white rounded-lg border border-gray-200 text-gray-600">Role Anda tidak memiliki akses ke modul Loading Dock.</div>
      )}

      {canDock && (
        <>
          {tabs.length > 1 && (
            <SegmentedTabs className="mb-3" ariaLabel="Menu loading dock"
              items={tabs.map(([key, label]) => ({ key, label }))} value={tab} onChange={setTab} />
          )}
          {tab === 'arrivals' && <ArrivalsTab isAdmin={isAdmin} notify={notify} />}
          {tab === 'plan' && isAdmin && <PlanSection notify={notify} />}
          {tab === 'recap' && isAdmin && <DockRecap notify={notify} />}
        </>
      )}
    </PageContainer>
  );
}
