'use client';
// Timeslot Loading Dock: kedatangan armada (Security/Checker), planning & rekap (Admin).
import { useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { BTN_SECONDARY } from '@/components/ui/styles';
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

  const tabs: [Tab, string][] = [['arrivals', 'Kedatangan'], ...(isAdmin ? [['plan', 'Planning'], ['recap', 'Rekap']] as [Tab, string][] : [])];

  // Link form driver
  const driverLink = (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
      <span className="text-note text-mute">Form driver<span className="hidden sm:inline"> (QR pos security)</span></span>
      <span className="ml-auto flex shrink-0 gap-2">
        <a href="/dock/register" target="_blank" rel="noopener noreferrer" className={BTN_SECONDARY}><ExternalLink size={18} aria-hidden /> Buka</a>
        <button type="button" title={registerUrl} onClick={async () => notify((await copyText(registerUrl)) ? '✅ Link form driver tersalin.' : '❌ Gagal menyalin', 'success')}
          className={BTN_SECONDARY}><Copy size={18} aria-hidden /> Salin link</button>
      </span>
    </div>
  );

  return (
    <PageContainer>
      {toast}

      <PageHeader
        title="Timeslot Loading Dock"
        description={<span className="max-sm:hidden">Registrasi armada, evidence gate (security), bongkar/muat, lalu report WhatsApp</span>}
        actions={driverLink}
      />

      {user === undefined && <div className="py-10 text-center text-body text-mute">Memuat...</div>}
      {user !== undefined && !canDock && (
        <div className="border-t-[3px] border-ink py-6 text-body">Role Anda tidak memiliki akses ke modul Loading Dock.</div>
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
