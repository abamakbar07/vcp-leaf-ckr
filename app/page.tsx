import { Suspense } from 'react';
import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth/session';
import { canAccessModule } from '@/lib/auth/rbac';
import { PageContainer } from '@/components/ui/Page';

async function LandingContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);

  const modules = [
    {
      key: 'operational',
      title: 'Operational Tools',
      description: 'Barcode Picking, Monitoring & Loading (Scanner), Inbound Container/DN Receiving, Inventory Control, and Surat Jalan.',
      links: [
        { label: 'Scanner & Picking', href: '/scanner' },
        { label: 'Inbound', href: '/inbound' },
        { label: 'Inventory', href: '/inventory' },
        { label: 'Surat Jalan', href: '/tools/surat-jalan' },
      ],
      authorized: user ? canAccessModule(user.role, 'operational') : false,
      publicAccess: false,
    },
    {
      key: 'dock',
      title: 'Timeslot Loading Dock',
      description: 'Registrasi kedatangan armada, foto evidence gate & bongkar/muat, planning chamber/dock, dan report WhatsApp.',
      links: [
        { label: 'Buka Loading Dock', href: '/dock' },
        { label: 'Form Registrasi Driver', href: '/dock/register' },
      ],
      authorized: user ? canAccessModule(user.role, 'dock') : false,
      publicAccess: false,
    },
    {
      key: 'dcc',
      title: 'DCC (Cycle Count)',
      description: 'Cycle count harian per lokasi: scan SN, progress siklus, akurasi, heatmap denah gudang, dan export detail untuk rekonsiliasi.',
      links: [{ label: 'Buka DCC', href: '/dcc' }],
      authorized: user ? canAccessModule(user.role, 'dcc') : false,
      publicAccess: false,
    },
    {
      key: 'moving',
      title: 'Moving',
      description: 'Pindah box antar lokasi dengan scan per SN: mengikuti plan admin atau manual, peringatan kalau beda dari plan, dan report rekap Excel.',
      links: [{ label: 'Buka Moving', href: '/moving' }],
      authorized: user ? canAccessModule(user.role, 'moving') : false,
      publicAccess: false,
    },
    {
      key: 'dashboard',
      title: 'Dashboard',
      description: 'Warehouse performance KPIs, PO/Lot/RIT tracking, and operational monitoring.',
      links: [{ label: 'Open Dashboard', href: '/dashboard' }],
      authorized: user ? canAccessModule(user.role, 'dashboard') : false,
      publicAccess: false,
    },
    {
      key: 'admin',
      title: 'Admin Panel',
      description: 'SKU/Order imports, inventory balance, material tracing, report links, plus user & PIN management for Administrators.',
      links: [
        { label: 'Open Admin Panel', href: '/admin' },
        ...(user && canAccessModule(user.role, 'users') ? [{ label: 'User Management', href: '/admin/users' }] : []),
      ],
      authorized: user ? canAccessModule(user.role, 'admin') : false,
      publicAccess: false,
    },
    {
      key: 'hioki',
      title: 'Hioki Tools',
      description: 'Publicly accessible temperature and humidity logger collection and reporting utilities.',
      links: [{ label: 'Launch Hioki Tools', href: '/tools/hioki' }],
      authorized: true,
      publicAccess: true,
    },
  ];

  return (
    <>
      {params.error === 'access_denied' && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
          Access denied: Your assigned role does not have permission to open that module.
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div>
            <span className="inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              ASSA LOGISTICS (VCP)
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Operational Tools & Warehouse Management Utilities
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Centralized warehouse execution, real-time monitoring, inventory control, and
              environmental logging platform.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {user ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 md:text-right">
                <p className="text-xs text-slate-500">Authenticated Operator</p>
                <p className="text-sm font-bold text-slate-900">
                  {user.full_name}{' '}
                  <span className="ml-1 rounded bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-white">
                    {user.role}
                  </span>
                </p>
                <Link
                  href="/profile"
                  className="mt-1 inline-block text-xs font-medium text-slate-600 underline hover:text-slate-900"
                >
                  Manage Profile & PIN
                </Link>
              </div>
            ) : (
              <Link
                href="/login"
                className="rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
              >
                Sign In with User ID & PIN
              </Link>
            )}
          </div>
        </div>
      </section>

      <section className="mt-6 grid gap-4 sm:mt-8 sm:grid-cols-2 sm:gap-6">
        {modules.map((mod) => (
          <div
            key={mod.key}
            className={`flex flex-col justify-between rounded-2xl border p-5 transition sm:p-6 ${
              mod.authorized
                ? 'border-slate-200 bg-white shadow-sm'
                : 'border-slate-200/70 bg-slate-50/70 opacity-75'
            }`}
          >
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">{mod.title}</h2>
                {mod.publicAccess ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Public Access
                  </span>
                ) : mod.authorized ? (
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
                    Authorized
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    {user ? 'Restricted Role' : 'Login Required'}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm text-slate-600">{mod.description}</p>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              {mod.authorized ? (
                mod.links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {link.label}
                  </Link>
                ))
              ) : !user ? (
                <Link
                  href="/login"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Sign In to Access
                </Link>
              ) : (
                <span className="text-xs font-medium text-slate-500">
                  Not available for {user.role} role
                </span>
              )}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

export default function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <PageContainer width="wide" className="sm:pt-8">
      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            Loading ASSA LOGISTICS (VCP) workspace...
          </div>
        }
      >
        <LandingContent searchParams={searchParams} />
      </Suspense>
    </PageContainer>
  );
}