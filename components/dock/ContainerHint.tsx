'use client';
// Keterangan langsung di bawah input No. Kontainer: format benar / salah ketik / tertukar nopol.
import { StatusWord } from '@/components/dcc/ui';
import { checkContainer, prettyContainer } from '@/lib/dock/containerNo';

export default function ContainerHint({ value, size = 'sm' }: { value: string; size?: 'sm' | 'lg' }) {
  if (!value.trim()) return null;
  const c = checkContainer(value);
  const cls = size === 'lg' ? '!text-body' : '';
  return <div aria-live="polite"><StatusWord tone={c.ok ? 'success' : c.code === 'check' ? 'warning' : 'error'} className={`mt-1 ${cls}`}>{c.ok ? prettyContainer(c.value || '') : c.error}</StatusWord></div>;
}
