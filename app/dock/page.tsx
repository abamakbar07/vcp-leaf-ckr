'use client';
// Timeslot Loading Dock: kedatangan armada (Security/Checker), planning & rekap (Admin).
import { useEffect, useState } from 'react';
import { AppNav } from '@/components/AppNav';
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

  return (
    <div className="max-w-6xl mx-auto p-3 sm:p-4 bg-gray-50 min-h-screen text-sm">
      <AppNav />
      {toast}

      <div className="flex flex-wrap items-center justify-between gap-2 my-3">
        <div>
          <h1 className="text-lg font-extrabold">Timeslot Loading Dock</h1>
          <p className="text-xs text-gray-500">Registrasi armada → evidence gate (security) → bongkar/muat → report WhatsApp</p>
        </div>
        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-md px-2 py-1">
          <span className="text-[11px] text-gray-500">Form driver (QR pos security):</span>
          <a href="/dock/register" target="_blank" rel="noopener noreferrer" className="text-xs font-bold underline break-all">{registerUrl}</a>
          <button type="button" onClick={async () => notify((await copyText(registerUrl)) ? '✅ Link form driver tersalin.' : '❌ Gagal menyalin', 'success')}
            className="min-h-8 px-2 rounded border border-gray-300 text-[11px] font-bold">Salin</button>
        </div>
      </div>

      {user === undefined && <div className="p-6 text-center text-gray-400">Memuat...</div>}
      {user !== undefined && !canDock && (
        <div className="p-6 text-center bg-white rounded-lg border border-gray-200 text-gray-600">Role Anda tidak memiliki akses ke modul Loading Dock.</div>
      )}

      {canDock && (
        <>
          {tabs.length > 1 && (
            <div className="flex gap-1 mb-3 border-b border-gray-200">
              {tabs.map(([k, label]) => (
                <button key={k} type="button" onClick={() => setTab(k)}
                  className={`px-4 min-h-10 text-xs font-bold rounded-t-md border-b-2 ${tab === k ? 'border-gray-900 text-gray-900 bg-white' : 'border-transparent text-gray-500'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {tab === 'arrivals' && <ArrivalsTab isAdmin={isAdmin} notify={notify} />}
          {tab === 'plan' && isAdmin && <PlanSection notify={notify} />}
          {tab === 'recap' && isAdmin && <DockRecap notify={notify} />}
        </>
      )}
    </div>
  );
}
