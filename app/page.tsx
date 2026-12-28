import { Suspense } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight, Boxes, ChevronRight, ClipboardCheck, ClipboardPen, FileText, LayoutDashboard, PackageOpen, ScanBarcode, Settings, Thermometer,
  Truck, Users, type LucideIcon,
} from 'lucide-react';
import { getCurrentUser } from '@/lib/auth/session';
import { canAccessModule, type AppModule } from '@/lib/auth/rbac';
import { PageContainer } from '@/components/ui/Page';
import { Notice } from '@/components/ui/status';
import { ACT_PRIMARY, SECTION_TITLE } from '@/components/ui/styles';

interface MenuLink {
  label: string;
  hint: string;
  href: string;
  icon: LucideIcon;
  module: AppModule;
}

const MENU: { title: string; links: MenuLink[] }[] = [
  {
    title: 'Operasional',
    links: [
      { label: 'Scanner', hint: 'Picking, monitoring, loading', href: '/scanner', icon: ScanBarcode, module: 'operational' },
      { label: 'Inbound', hint: 'Terima container dan DN', href: '/inbound', icon: PackageOpen, module: 'operational' },
      { label: 'Inventory', hint: 'Stok, stock card, lokasi', href: '/inventory', icon: Boxes, module: 'operational' },
      { label: 'Surat Jalan', hint: 'Buat dan cetak', href: '/tools/surat-jalan', icon: FileText, module: 'operational' },
      { label: 'Loading Dock', hint: 'Antrian, foto gate, bongkar dan muat', href: '/dock', icon: Truck, module: 'dock' },
      { label: 'Registrasi Driver', hint: 'Form kedatangan armada', href: '/dock/register', icon: ClipboardPen, module: 'dock' },
      { label: 'DCC', hint: 'Cycle count harian per lokasi', href: '/dcc', icon: ClipboardCheck, module: 'dcc' },
      { label: 'Moving', hint: 'Pindah box antar lokasi', href: '/moving', icon: ArrowLeftRight, module: 'moving' },
    ],
  },
  {
    title: 'Pantauan dan administrasi',
    links: [
      { label: 'Dashboard', hint: 'Progres inbound, outbound, dock', href: '/dashboard', icon: LayoutDashboard, module: 'dashboard' },
      { label: 'Admin Panel', hint: 'Impor order dan SKU, IB, tracing', href: '/admin', icon: Settings, module: 'admin' },
      { label: 'Users', hint: 'Akun, role, dan PIN', href: '/admin/users', icon: Users, module: 'users' },
      { label: 'Hioki Tools', hint: 'Data suhu dan kelembapan', href: '/tools/hioki', icon: Thermometer, module: 'hioki' },
    ],
  },
];

function MenuRow({ link }: { link: MenuLink }) {
  const Icon = link.icon;
  return (
    <li className="border-b border-line">
      <Link href={link.href} className="flex min-h-act items-center gap-3 py-2 pr-1 hover:bg-soft">
        <Icon size={24} aria-hidden className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-lead font-extrabold">{link.label}</span>
          <span className="block text-note text-mute">{link.hint}</span>
        </span>
        <ChevronRight size={20} aria-hidden className="shrink-0 text-mute" />
      </Link>
    </li>
  );
}

async function LandingContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  const canOpen = (l: MenuLink) => !!user && canAccessModule(user.role, l.module);
  const locked = MENU.flatMap(g => g.links).filter(l => !canOpen(l)).map(l => l.label);

  return (
    <>
      {params.error === 'access_denied' && (
        <Notice tone="warning" className="mb-4">
          Akses ditolak: role Anda tidak punya izin membuka menu itu.
        </Notice>
      )}

      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-title font-extrabold tracking-tight sm:text-head">{user ? user.full_name : 'ASSA VCP'}</h1>
          <p className="mt-0.5 text-note text-mute">{user ? `Role ${user.role}` : 'Operasional gudang: scan, inbound, dock, dan laporan.'}</p>
        </div>
        {user && (
          <Link href="/profile" className="inline-flex min-h-tap items-center gap-1 text-note font-bold underline underline-offset-4">
            Profil dan PIN
          </Link>
        )}
      </header>

      {!user && <Link href="/login" className={`${ACT_PRIMARY} mb-8 sm:max-w-sm`}>Masuk</Link>}

      {MENU.map(group => {
        const links = group.links.filter(canOpen);
        if (links.length === 0) return null;
        return (
          <section key={group.title} className="mb-8">
            <h2 className={SECTION_TITLE}>{group.title}</h2>
            <ul className="grid gap-x-10 sm:grid-cols-2">
              {links.map(l => <MenuRow key={l.href} link={l} />)}
            </ul>
          </section>
        );
      })}

      {locked.length > 0 && (
        <p className="text-note text-mute">
          {user ? `Tidak tersedia untuk role ${user.role}` : 'Setelah masuk, sesuai role'}: {locked.join(', ')}.
        </p>
      )}
    </>
  );
}

export default function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <PageContainer className="sm:pt-8">
      <Suspense fallback={<p className="py-8 text-center text-note text-mute">Memuat menu...</p>}>
        <LandingContent searchParams={searchParams} />
      </Suspense>
    </PageContainer>
  );
}
