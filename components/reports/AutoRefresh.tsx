'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

// Muat ulang data report tiap N detik selama tab terlihat (foto baru ikut tampil tanpa generate ulang link)
export default function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [at, setAt] = useState<string>('');

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      startTransition(() => router.refresh());
      setAt(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    };
    const id = setInterval(refresh, seconds * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', refresh); };
  }, [router, seconds]);

  return (
    <button
      type="button"
      onClick={() => { startTransition(() => router.refresh()); setAt(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })); }}
      className="inline-flex items-center gap-1 px-3 min-h-9 rounded-md border border-gray-300 bg-white text-xs font-bold text-gray-700"
    >
      {pending ? '⏳ Memuat...' : '🔄 Muat ulang'}
      {at && !pending && <span className="font-normal text-gray-500">· {at}</span>}
    </button>
  );
}
