'use client';
// Keterangan langsung di bawah input No. Kontainer: format benar / salah ketik / tertukar nopol.
import { checkContainer, prettyContainer } from '@/lib/dock/containerNo';

export default function ContainerHint({ value, size = 'sm' }: { value: string; size?: 'sm' | 'lg' }) {
  if (!value.trim()) return null;
  const c = checkContainer(value);
  const cls = size === 'lg' ? 'text-sm' : 'text-[11px]';
  if (c.ok) return <p className={`${cls} mt-1 font-bold text-green-700`}>✓ {prettyContainer(c.value || '')}</p>;
  return <p className={`${cls} mt-1 font-semibold ${c.code === 'check' ? 'text-orange-700' : 'text-red-700'}`}>⚠️ {c.error}</p>;
}
