'use client';
import { useCallback, useRef, useState } from 'react';
import { STATUS_BLOCK, StatusIcon, plainText } from './status';

export type ToastType = 'success' | 'error' | 'warning';

// Toast ringan untuk halaman admin & dashboard
export function useToast() {
  const [t, setT] = useState<{ msg: string; type: ToastType } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string, type: ToastType = 'success') => {
    setT({ msg, type });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setT(null), 5000);
  }, []);

  const toast = t ? (
    <div
      onClick={() => setT(null)}
      role={t.type === 'error' ? 'alert' : 'status'}
      className={`fixed inset-x-3 bottom-4 z-[900] flex cursor-pointer sm:left-auto sm:max-w-md items-center gap-3 border-2 border-page p-4 text-body font-bold shadow-2xl ${STATUS_BLOCK[t.type]}`}
    >
      <StatusIcon tone={t.type} size={28} />
      <span className="min-w-0 whitespace-pre-line break-words">{plainText(t.msg)}</span>
    </div>
  ) : null;

  return { notify, toast };
}