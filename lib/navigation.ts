// Satu sumber daftar menu aplikasi: dipakai AppNav (bar desktop + drawer mobile) dan AppShell.
// Hak akses tetap dari lib/auth/rbac.ts (canAccessModule); file ini hanya menentukan tampilan menu.
import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight, Boxes, CalendarClock, ClipboardCheck, FileText, House, LayoutDashboard, Mail, PackageOpen, ScanBarcode, Settings, Thermometer, Truck, Users,
} from 'lucide-react';
import { canAccessModule, type AppModule, type AuthenticatedUser } from '@/lib/auth/rbac';

export type NavGroup = 'main' | 'operations' | 'admin' | 'tools';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
  /** Modul RBAC yang dibutuhkan; null = publik (tampil juga saat belum login) */
  module: AppModule | null;
  /** Tidak ditampilkan di bar desktop (mis. Home: sudah diwakili logo) */
  drawerOnly?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Beranda', icon: House, group: 'main', module: null, drawerOnly: true },
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'main', module: 'dashboard' },
  { href: '/scanner', label: 'Scanner', icon: ScanBarcode, group: 'operations', module: 'operational' },
  { href: '/inbound', label: 'Inbound', icon: PackageOpen, group: 'operations', module: 'operational' },
  { href: '/inventory', label: 'Inventory', icon: Boxes, group: 'operations', module: 'operational' },
  { href: '/dock', label: 'Loading Dock', icon: Truck, group: 'operations', module: 'dock' },
  { href: '/dcc', label: 'DCC', icon: ClipboardCheck, group: 'operations', module: 'dcc' },
  { href: '/moving', label: 'Moving', icon: ArrowLeftRight, group: 'operations', module: 'moving' },
  { href: '/admin', label: 'Admin Panel', icon: Settings, group: 'admin', module: 'admin' },
  { href: '/admin/users', label: 'Users', icon: Users, group: 'admin', module: 'users' },
  { href: '/tools/surat-jalan', label: 'Surat Jalan', icon: FileText, group: 'tools', module: 'operational' },
  { href: '/tools/order-email', label: 'Order Email', icon: Mail, group: 'tools', module: 'admin' },
  { href: '/tools/inbound-plan', label: 'Planning Inbound', icon: CalendarClock, group: 'tools', module: 'admin' },
  { href: '/tools/hioki', label: 'Hioki Tools', icon: Thermometer, group: 'tools', module: null },
];

export const NAV_GROUP_LABEL: Record<NavGroup, string> = {
  main: 'Menu',
  operations: 'Operasional',
  admin: 'Administrasi',
  tools: 'Alat bantu',
};

export const NAV_GROUP_ORDER: NavGroup[] = ['main', 'operations', 'admin', 'tools'];

export function visibleNavItems(user: AuthenticatedUser | null): NavItem[] {
  return NAV_ITEMS.filter(item => item.module === null || (!!user && canAccessModule(user.role, item.module)));
}

function matchesHref(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isNavActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (!matchesHref(pathname, href)) return false;
  // Menu yang lebih spesifik menang (mis. /admin/users tidak ikut menyalakan Admin Panel)
  return !NAV_ITEMS.some(i => i.href.startsWith(`${href}/`) && matchesHref(pathname, i.href));
}

/**
 * Jenis "bingkai" aplikasi per route:
 * - full    : bar navigasi standar + footer
 * - compact : bar tipis untuk layar RF/scan (judul + menu drawer), tanpa footer
 * - none    : halaman publik mandiri (report evidence, form driver), tanpa navigasi aplikasi
 */
export type ShellMode = 'full' | 'compact' | 'none';

const NO_SHELL_PREFIXES = ['/r/', '/dock/register', '/dock/e/'];
const COMPACT_SHELL: Record<string, string> = { '/scanner': 'RF Scanner' };

export function shellModeFor(pathname: string): ShellMode {
  if (NO_SHELL_PREFIXES.some(p => pathname === p.replace(/\/$/, '') || pathname.startsWith(p))) return 'none';
  if (Object.keys(COMPACT_SHELL).some(p => isNavActive(pathname, p))) return 'compact';
  return 'full';
}

export function compactTitleFor(pathname: string): string {
  const key = Object.keys(COMPACT_SHELL).find(p => isNavActive(pathname, p));
  return key ? COMPACT_SHELL[key] : '';
}
