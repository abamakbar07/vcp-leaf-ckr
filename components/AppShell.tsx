'use client';
// Bingkai aplikasi di root layout: memilih navigasi & footer berdasarkan route (lib/navigation.ts -> shellModeFor).
// Header & footer dirender terpisah dari {children} dan masing-masing dibungkus <Suspense> di layout,
// karena usePathname bisa suspend di route dinamis (/r/[token]) saat cacheComponents aktif.
import { usePathname } from 'next/navigation';
import { AppNav } from '@/components/AppNav';
import { AppFooter } from '@/components/AppFooter';
import { compactTitleFor, shellModeFor } from '@/lib/navigation';

export function AppShellHeader() {
  const pathname = usePathname();
  const mode = shellModeFor(pathname);
  if (mode === 'none') return null;
  return <AppNav mode={mode} title={mode === 'compact' ? compactTitleFor(pathname) : undefined} />;
}

export function AppShellFooter() {
  const pathname = usePathname();
  return shellModeFor(pathname) === 'full' ? <AppFooter /> : null;
}
