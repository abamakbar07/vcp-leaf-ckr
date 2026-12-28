'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PinInput } from '@/components/auth/PinInput';
import { Notice } from '@/components/ui/status';
import { ACT_PRIMARY, FIELD_LABEL, FIELD_LG } from '@/components/ui/styles';
import { authMessage } from '@/lib/auth/messages';

/**
 * Hanya path internal ("/x"). Nilai di-resolve seperti browser (tab/newline dibuang, "\" jadi "/"), lalu origin
 * harus tetap sama. Pathname hasil "//host" (mis. dari "/.//host") juga ditolak karena akan jadi URL eksternal lagi.
 * Memakai window: panggil hanya dari event handler, bukan saat render (halaman ini juga dirender di server).
 */
function safeRedirect(value: string | null): string | null {
  if (!value || !value.startsWith('/')) return null;
  try {
    const { origin } = window.location;
    const url = new URL(value, origin);
    if (url.origin !== origin || url.pathname.startsWith('//')) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mode = searchParams.get('mode');
  const redirectParam = searchParams.get('redirect');

  const [step, setStep] = useState<'login' | 'change-pin'>(
    mode === 'change-pin' ? 'change-pin' : 'login'
  );
  const [userId, setUserId] = useState('');
  const [pin, setPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode === 'change-pin') setStep('change-pin');
  }, [mode]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, pin }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(authMessage(data.error, 'Gagal masuk. Coba lagi.'));
        setPin('');
        return;
      }

      if (data.user?.must_change_pin) {
        setCurrentPin(pin);
        setStep('change-pin');
        return;
      }

      const destination =
        safeRedirect(redirectParam) ?? (data.redirectTo || '/');
      router.push(destination);
      router.refresh();
    } catch {
      setError('Tidak ada koneksi. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleChangePin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!/^\d{6}$/.test(newPin)) {
      setError('PIN baru harus 6 angka.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('PIN baru dan ulangannya tidak sama.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/session', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'change_pin',
          currentPin,
          newPin,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(authMessage(data.error, 'Gagal menyimpan PIN.'));
        return;
      }

      router.push(safeRedirect(redirectParam) ?? '/');
      router.refresh();
    } catch {
      setError('Tidak ada koneksi. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8 sm:py-12">
      <h1 className="mb-1 text-head font-extrabold tracking-tight">{step === 'login' ? 'Masuk' : 'Buat PIN baru'}</h1>
      <p className="mb-5 text-note text-mute">
        {step === 'login'
          ? 'ASSA VCP. Pakai User ID dan PIN 6 angka.'
          : 'PIN Anda masih PIN awal atau baru direset. Buat PIN sendiri sebelum lanjut.'}
      </p>

      {error && <Notice tone="error" className="mb-4">{error}</Notice>}

      {step === 'login' ? (
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="user-id" className={FIELD_LABEL}>User ID</label>
            <input
              id="user-id"
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className={`${FIELD_LG} text-lead`}
            />
          </div>

          <PinInput id="pin" label="PIN (6 angka)" autoComplete="current-password" pattern="\d{6}" value={pin} onChange={setPin} />

          <button type="submit" disabled={submitting || !userId || pin.length !== 6} className={ACT_PRIMARY}>
            {submitting ? 'Memeriksa...' : 'Masuk'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleChangePin} className="space-y-4">
          <PinInput id="current-pin" label="PIN sekarang / sementara" value={currentPin} onChange={setCurrentPin} />
          <PinInput id="new-pin" label="PIN baru (6 angka)" value={newPin} onChange={setNewPin} />
          <PinInput id="confirm-pin" label="Ulangi PIN baru" value={confirmPin} onChange={setConfirmPin} />

          <button type="submit" disabled={submitting || newPin.length !== 6 || confirmPin.length !== 6} className={ACT_PRIMARY}>
            {submitting ? 'Menyimpan...' : 'Simpan PIN dan lanjut'}
          </button>
        </form>
      )}
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-note text-mute">Memuat...</div>}>
      <LoginFormContent />
    </Suspense>
  );
}