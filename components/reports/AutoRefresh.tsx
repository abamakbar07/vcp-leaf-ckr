'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { BTN_SECONDARY } from '@/components/ui/styles';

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
      className={`${BTN_SECONDARY} report-no-print`}
    >
      <RefreshCw size={16} aria-hidden className={pending ? 'animate-spin' : ''} />{pending ? 'Memuat...' : 'Muat ulang'}
      {at && !pending && <span className="font-normal text-mute">· {at}</span>}
    </button>
  );
}
