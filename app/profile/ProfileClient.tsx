'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { PinInput } from '@/components/auth/PinInput';
import { Notice } from '@/components/ui/status';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD_LABEL, FIELD_LG, SECTION_TITLE } from '@/components/ui/styles';
import { authMessage } from '@/lib/auth/messages';
import type { AuthenticatedUser } from '@/lib/auth/rbac';

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [fullName, setFullName] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!data.user) {
          router.push('/login');
          return;
        }
        setUser(data.user);
        setFullName(data.user.full_name);
      });
  }, [router]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const res = await fetch('/api/auth/session', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'update_profile', fullName }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setMessage({ type: 'err', text: authMessage(data.error, 'Gagal menyimpan nama.') });
      return;
    }
    setMessage({ type: 'ok', text: 'Nama tersimpan.' });
    router.refresh();
  }

  async function handleChangePin(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (newPin !== confirmPin) {
      setMessage({ type: 'err', text: 'PIN baru dan ulangannya tidak sama.' });
      return;
    }
    setSaving(true);
    const res = await fetch('/api/auth/session', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'change_pin', currentPin, newPin }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setMessage({ type: 'err', text: authMessage(data.error, 'Gagal mengganti PIN.') });
      return;
    }
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setMessage({ type: 'ok', text: 'PIN sudah diganti.' });
  }

  if (!user) return <PageContainer width="narrow"><p className="py-8 text-center text-note text-mute">Memuat profil...</p></PageContainer>;

  return (
    // Logout tersedia di menu user (bar navigasi / drawer)
    <PageContainer width="narrow" className="space-y-6">
      <PageHeader className="!mb-4" title="Profil dan PIN" />

      {message && <Notice tone={message.type === 'ok' ? 'success' : 'error'}>{message.text}</Notice>}

      <section>
        <h2 className={SECTION_TITLE}>Akun</h2>
        <dl className="grid grid-cols-3 gap-x-4 border-b border-line py-3">
          <div className="min-w-0"><dt className="text-note text-mute">User ID</dt><dd className="break-words text-body font-bold">{user.user_id}</dd></div>
          <div className="min-w-0"><dt className="text-note text-mute">Role</dt><dd className="break-words text-body font-bold">{user.role}</dd></div>
          <div className="min-w-0"><dt className="text-note text-mute">Status akun</dt><dd className="text-body font-bold">{user.is_active ? 'Aktif' : 'Nonaktif'}</dd></div>
        </dl>

        <form onSubmit={handleSaveProfile} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="full-name" className={FIELD_LABEL}>Nama lengkap</label>
            <input
              id="full-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={`${FIELD_LG} text-body`}
            />
          </div>
          <button type="submit" disabled={saving} className={`${BTN_SECONDARY} min-h-12 px-5`}>Simpan nama</button>
        </form>
      </section>

      <section>
        <h2 className={SECTION_TITLE}>Ganti PIN</h2>
        <form onSubmit={handleChangePin} className="mt-4 grid gap-4 sm:grid-cols-3">
          <PinInput id="current-pin" label="PIN sekarang" value={currentPin} onChange={setCurrentPin} />
          <PinInput id="new-pin" label="PIN baru (6 angka)" value={newPin} onChange={setNewPin} />
          <PinInput id="confirm-pin" label="Ulangi PIN baru" value={confirmPin} onChange={setConfirmPin} />
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={saving || currentPin.length !== 6 || newPin.length !== 6 || confirmPin.length !== 6}
              className={`${BTN_PRIMARY} min-h-12 px-5 max-sm:w-full`}
            >
              Ganti PIN
            </button>
          </div>
        </form>
      </section>
    </PageContainer>
  );
}
