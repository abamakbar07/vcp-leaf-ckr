'use client';
// User Management (khusus Administrator): tambah, edit, reset PIN, buka kunci, dan hapus akun.
// Semua data lewat /api/admin/users*; aturan akses yang sebenarnya dicek di server (canManageTargetUser).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import Modal from '@/components/scanner/Modal';
import { ACT, ACT_PRIMARY, ACT_SECONDARY, BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import { CheckLabel, Flag, LINK_BTN, Notice, ROW, ROW_BTN, ROW_BTN_DANGER, Section, TABLE, TABLE_BOX, THEAD } from './ui';
import { api } from '@/lib/apiClient';
import { copyText } from '@/lib/clipboard';
import { ALL_ROLES, type UserRole } from '@/lib/auth/rbac';

interface ManagedUser {
  id: string;
  user_id: string;
  full_name: string;
  role: UserRole;
  is_super_user: boolean;
  must_change_pin: boolean;
  is_active: boolean;
  failed_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_by: string | null;
  created_at: string;
}

interface AuditEntry {
  id: string;
  actor_user_id: string | null;
  target_user_id: string | null;
  event_type: string;
  details: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}

interface Me { id: string; user_id: string; is_super_user: boolean }

interface UsersResponse { users: ManagedUser[]; auditLogs: AuditEntry[]; me: Me }

type Row = ManagedUser & { locked: boolean };

type Dialog =
  | { kind: 'add' }
  | { kind: 'edit'; user: Row }
  | { kind: 'reset'; user: Row }
  | { kind: 'delete'; user: Row }
  | null;

interface OneTimeCredential { user_id: string; full_name: string; pin: string; action: string }

type Notify = (msg: string, type?: ToastType) => void;

const ROLE_DESC: Record<UserRole, string> = {
  Administrator: 'semua akses + kelola pengguna',
  Admin: 'Operasional + Dashboard + Admin Panel',
  Management: 'Dashboard saja',
  Checker: 'Operasional + Dashboard',
  FD: 'Operasional + Dashboard',
  Security: 'Loading Dock saja',
};

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-';

function RoleSelect({ id, value, onChange, disabled }: { id: string; value: UserRole; onChange: (r: UserRole) => void; disabled?: boolean }) {
  return (
    <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value as UserRole)} className={`${FIELD} disabled:bg-soft disabled:text-mute`}>
      {ALL_ROLES.map(r => <option key={r} value={r}>{r} ({ROLE_DESC[r]})</option>)}
    </select>
  );
}

function StatusBadge({ u }: { u: Row }) {
  if (!u.is_active) return <Flag tone="error">Nonaktif</Flag>;
  if (u.locked) return <Flag tone="warning" title={`Terkunci sampai ${fmtDateTime(u.locked_until)}`}>Terkunci</Flag>;
  return <Flag tone="success">Aktif</Flag>;
}

// ---------------------------------------------------------------------------------------------------
// Dialog: tambah user

function AddUserModal({ onClose, onCreated, notify }: {
  onClose: () => void;
  onCreated: (cred: OneTimeCredential) => void;
  notify: Notify;
}) {
  const [userId, setUserId] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('FD');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<{ user: ManagedUser; oneTimePin: string }>('/api/admin/users', {
        method: 'POST',
        json: { user_id: userId.trim(), full_name: fullName.trim(), role },
      });
      onCreated({ user_id: res.user.user_id, full_name: res.user.full_name, pin: res.oneTimePin, action: 'Akun baru dibuat' });
    } catch (err) {
      notify(errMsg(err), 'error');
      setSaving(false);
    }
  }

  return (
    <Modal title="Tambah pengguna" onClose={saving ? undefined : onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={FIELD_LABEL} htmlFor="new-user-id">User ID (untuk login)</label>
          <input id="new-user-id" required autoFocus value={userId} onChange={e => setUserId(e.target.value)}
            pattern="[a-zA-Z0-9._\-]{2,32}" title="2–32 karakter: huruf, angka, . _ -"
            placeholder="mis. Bagas" autoComplete="off" className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="new-full-name">Nama lengkap</label>
          <input id="new-full-name" required minLength={2} maxLength={80} value={fullName} onChange={e => setFullName(e.target.value)}
            placeholder="mis. Bagas Pratama" autoComplete="off" className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="new-role">Role</label>
          <RoleSelect id="new-role" value={role} onChange={setRole} />
        </div>
        <p className="text-note text-mute">PIN sementara 6 digit dibuat otomatis dan hanya tampil sekali. Pengguna wajib membuat PIN sendiri saat login pertama.</p>
        <div className="grid grid-cols-[1fr_2fr] gap-2.5 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className={ACT_SECONDARY}>Batal</button>
          <button type="submit" disabled={saving} className={ACT_PRIMARY}>{saving ? 'Membuat...' : 'Buat akun dan PIN'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------
// Dialog: edit nama / role / status aktif

function EditUserModal({ user, isSelf, onClose, onSaved, notify }: {
  user: Row;
  isSelf: boolean;
  onClose: () => void;
  onSaved: () => void;
  notify: Notify;
}) {
  const [fullName, setFullName] = useState(user.full_name);
  const [role, setRole] = useState<UserRole>(user.role);
  const [isActive, setIsActive] = useState(user.is_active);
  const [saving, setSaving] = useState(false);

  const patch: Record<string, unknown> = {};
  if (fullName.trim() !== user.full_name) patch.full_name = fullName.trim();
  if (role !== user.role) patch.role = role;
  if (isActive !== user.is_active) patch.is_active = isActive;
  const changed = Object.keys(patch).length > 0;
  const signsOut = patch.role !== undefined || patch.is_active === false;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!changed) return onClose();
    setSaving(true);
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'PATCH', json: patch });
      notify(`${user.user_id} diperbarui.`);
      onSaved();
    } catch (err) {
      notify(errMsg(err), 'error');
      setSaving(false);
    }
  }

  return (
    <Modal title={<>Ubah pengguna <span className="font-mono">{user.user_id}</span></>} onClose={saving ? undefined : onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={FIELD_LABEL} htmlFor="edit-full-name">Nama lengkap</label>
          <input id="edit-full-name" required minLength={2} maxLength={80} value={fullName} onChange={e => setFullName(e.target.value)} className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="edit-role">Role</label>
          <RoleSelect id="edit-role" value={role} onChange={setRole} disabled={isSelf} />
          {isSelf && <p className="mt-1 text-note text-mute">Role akun sendiri tidak bisa diubah.</p>}
        </div>
        <CheckLabel checked={isActive} disabled={isSelf} onChange={setIsActive}>Akun aktif (bisa login)</CheckLabel>
        {signsOut && (
          <Notice tone="warning">Kalau disimpan, <strong>{user.user_id}</strong> langsung keluar dari semua perangkat.</Notice>
        )}
        <div className="grid grid-cols-[1fr_2fr] gap-2.5 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className={ACT_SECONDARY}>Batal</button>
          <button type="submit" disabled={saving || !changed} className={ACT_PRIMARY}>{saving ? 'Menyimpan...' : 'Simpan'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------
// Dialog: konfirmasi reset PIN

function ResetPinModal({ user, onClose, onDone, notify }: {
  user: Row;
  onClose: () => void;
  onDone: (cred: OneTimeCredential) => void;
  notify: Notify;
}) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      const res = await api<{ user_id: string; full_name: string; oneTimePin: string }>(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        json: { action: 'reset_pin' },
      });
      onDone({ user_id: res.user_id, full_name: res.full_name, pin: res.oneTimePin, action: 'PIN direset' });
    } catch (err) {
      notify(errMsg(err), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title="Reset PIN" onClose={busy ? undefined : onClose}>
      <p className="text-body text-ink">
        Buat PIN sementara baru untuk <b>{user.full_name}</b> (<span className="font-mono">{user.user_id}</span>)?
        PIN lama tidak berlaku lagi, akun keluar dari semua perangkat, dan pengguna wajib membuat PIN baru saat login berikutnya.
      </p>
      <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2.5">
        <button type="button" onClick={onClose} disabled={busy} className={ACT_SECONDARY}>Batal</button>
        <button type="button" onClick={confirm} disabled={busy} className={ACT_PRIMARY}>
          {busy ? 'Memproses...' : 'Reset PIN'}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------
// Dialog: hapus permanen (ketik User ID untuk konfirmasi)

function DeleteUserModal({ user, onClose, onDeleted, notify }: {
  user: Row;
  onClose: () => void;
  onDeleted: () => void;
  notify: Notify;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const confirmed = typed.trim() === user.user_id;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      notify(`${user.user_id} dihapus.`);
      onDeleted();
    } catch (err) {
      notify(errMsg(err), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title="Hapus pengguna" onClose={busy ? undefined : onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-body text-ink">
          Hapus permanen <b>{user.full_name}</b> (<span className="font-mono">{user.user_id}</span>, {user.role})?
          Akun dan sesinya hilang dan tidak bisa dikembalikan. Riwayat scan dan laporan tetap menyimpan namanya sebagai teks.
        </p>
        {user.is_active && (
          <Notice tone="neutral">Untuk memblokir tanpa menghapus, pakai <b>Ubah → Akun aktif</b>.</Notice>
        )}
        <div>
          <label className={FIELD_LABEL} htmlFor="delete-confirm">
            Ketik <span className="font-mono font-extrabold text-ink">{user.user_id}</span> untuk konfirmasi
          </label>
          <input id="delete-confirm" autoFocus autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} className={FIELD} />
        </div>
        <div className="grid grid-cols-[1fr_2fr] gap-2.5 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className={ACT_SECONDARY}>Batal</button>
          <button type="submit" disabled={busy || !confirmed} className={`${ACT} bg-bad text-on-status`}>{busy ? 'Menghapus...' : 'Hapus permanen'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------
// PIN sementara (hanya tampil sekali)

function CredentialBanner({ cred, onDismiss, notify }: { cred: OneTimeCredential; onDismiss: () => void; notify: Notify }) {
  async function copy() {
    const ok = await copyText(`User ID: ${cred.user_id}\nTemporary PIN: ${cred.pin}`);
    notify(ok ? 'User ID dan PIN disalin.' : 'Gagal menyalin. Catat PIN secara manual.', ok ? 'success' : 'warning');
  }

  return (
    <div role="status" className="mb-5 border-2 border-ink bg-page p-4">
      <p className="text-note font-bold text-warn-ink">{cred.action} · hanya tampil sekali</p>
      <p className="mt-1 text-lead font-extrabold text-ink">{cred.full_name} (<span className="font-mono">{cred.user_id}</span>)</p>
      <p className="my-3 font-mono text-count font-bold tracking-[0.2em] text-ink">{cred.pin}</p>
      <p className="mb-3 text-note text-mute">Berikan PIN sementara ini langsung ke pengguna. Pengguna membuat PIN sendiri saat login pertama.</p>
      <div className="flex gap-2">
        <button type="button" onClick={copy} className={BTN_PRIMARY}><Copy size={16} aria-hidden /> Salin</button>
        <button type="button" onClick={onDismiss} className={BTN_SECONDARY}>Selesai</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------

export default function UserManagementSection({ notify }: { notify: Notify }) {
  const [users, setUsers] = useState<Row[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [credential, setCredential] = useState<OneTimeCredential | null>(null);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<UsersResponse>('/api/admin/users');
      const now = Date.now();
      setUsers(data.users.map(u => ({ ...u, locked: !!u.locked_until && new Date(u.locked_until).getTime() > now })));
      setAuditLogs(data.auditLogs);
      setMe(data.me);
      setLoadError(null);
    } catch (err) {
      setLoadError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Muat data sekali saat halaman dibuka (setState terjadi setelah fetch selesai)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter(u =>
      (roleFilter === 'ALL' || u.role === roleFilter) &&
      (!q || u.user_id.toLowerCase().includes(q) || u.full_name.toLowerCase().includes(q))
    );
  }, [users, search, roleFilter]);

  const closeAndReload = () => { setDialog(null); load(); };
  const showCredential = (cred: OneTimeCredential) => { setCredential(cred); closeAndReload(); };

  async function unlock(u: Row) {
    setUnlockingId(u.id);
    try {
      await api(`/api/admin/users/${u.id}`, { method: 'PATCH', json: { action: 'unlock' } });
      notify(`Kunci ${u.user_id} dibuka.`);
      await load();
    } catch (err) {
      notify(errMsg(err), 'error');
    } finally {
      setUnlockingId(null);
    }
  }

  // Satu susunan data untuk tabel (layar lebar) dan daftar (HP)
  const view = (u: Row) => {
    const isSelf = me?.id === u.id;
    // Server tetap menolak; di sini hanya supaya tombol yang tidak berlaku tidak bisa diklik
    const manageable = !!me && (!u.is_super_user || me.is_super_user);
    const lockedReason = manageable ? undefined : 'Hanya Super User yang bisa mengubah akun ini';
    return {
      marks: (u.is_super_user || isSelf) && (
        <span className="font-sans text-note font-semibold text-mute"> ({[u.is_super_user && 'Super User', isSelf && 'Anda'].filter(Boolean).join(', ')})</span>
      ),
      pin: u.must_change_pin ? 'Sementara' : 'Pribadi',
      lastLogin: u.last_login_at ? fmtDateTime(u.last_login_at) : 'Belum pernah',
      actions: (
        <>
          {u.locked && (
            <button type="button" onClick={() => unlock(u)} disabled={!manageable || unlockingId === u.id} title={lockedReason} className={ROW_BTN}>
              {unlockingId === u.id ? 'Membuka...' : 'Buka kunci'}
            </button>
          )}
          <button type="button" onClick={() => setDialog({ kind: 'edit', user: u })} disabled={!manageable} title={lockedReason} className={ROW_BTN}>Ubah</button>
          <button type="button" onClick={() => setDialog({ kind: 'reset', user: u })} disabled={!manageable} title={lockedReason} className={ROW_BTN}>Reset PIN</button>
          <button type="button" onClick={() => setDialog({ kind: 'delete', user: u })} disabled={!manageable || isSelf}
            title={isSelf ? 'Akun sendiri tidak bisa dihapus' : lockedReason} className={ROW_BTN_DANGER}>Hapus</button>
        </>
      ),
    };
  };
  const emptyText = loading ? 'Memuat pengguna...' : filtered.length === 0 ? 'Tidak ada pengguna yang cocok.' : null;

  return (
    <>
      {credential && <CredentialBanner cred={credential} onDismiss={() => setCredential(null)} notify={notify} />}

      <Section title={loading ? 'Pengguna' : `Pengguna (${users.length})`}
        actions={<button type="button" onClick={() => setDialog({ kind: 'add' })} className={BTN_PRIMARY}><Plus size={16} aria-hidden /> Tambah pengguna</button>}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari User ID atau nama"
            aria-label="Cari pengguna" className={`${FIELD} min-w-[180px] flex-1 !w-auto`} />
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value as 'ALL' | UserRole)} aria-label="Saring menurut role" className={`${FIELD} sm:!w-auto`}>
            <option value="ALL">Semua role ({users.length})</option>
            {ALL_ROLES.map(r => <option key={r} value={r}>{r} ({users.filter(u => u.role === r).length})</option>)}
          </select>
        </div>

        {loadError && (
          <Notice tone="error" role="alert" className="mb-3">
            <strong>Gagal memuat pengguna:</strong> {loadError} <button type="button" onClick={load} className={LINK_BTN}>Coba lagi</button>
          </Notice>
        )}

        {emptyText && !loadError && <p className="border-y border-line py-6 text-center text-note text-mute">{emptyText}</p>}

        {!emptyText && (
          <ul className="border-b border-line lg:hidden">
            {filtered.map(u => {
              const v = view(u);
              return (
                <li key={u.id} className="border-t border-line py-3 text-note">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 break-words text-body font-extrabold text-ink">{u.full_name}</p>
                    <StatusBadge u={u} />
                  </div>
                  <p className="break-words text-ink"><span className="font-mono font-bold">{u.user_id}</span>{v.marks} · {u.role}</p>
                  <p className="text-mute">PIN {v.pin.toLowerCase()} · login terakhir {v.lastLogin}</p>
                  <div className="mt-2 flex flex-wrap gap-2">{v.actions}</div>
                </li>
              );
            })}
          </ul>
        )}

        {!emptyText && (
          <div className={`${TABLE_BOX} max-lg:hidden`}>
            <table className={TABLE}>
              <thead className={THEAD}>
                <tr><th>User ID</th><th>Nama</th><th>Role</th><th>Status</th><th>PIN</th><th>Login terakhir</th><th className="!text-right">Aksi</th></tr>
              </thead>
              <tbody>
                {filtered.map(u => {
                  const v = view(u);
                  return (
                    <tr key={u.id} className={`${ROW} hover:bg-soft`}>
                      <td className="font-mono font-bold text-ink">{u.user_id}{v.marks}</td>
                      <td className="whitespace-normal font-semibold text-ink">{u.full_name}</td>
                      <td>{u.role}</td>
                      <td><StatusBadge u={u} /></td>
                      <td>{v.pin}</td>
                      <td className="text-mute">{v.lastLogin}</td>
                      <td><div className="flex justify-end gap-1.5">{v.actions}</div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Audit log" note="50 kejadian login dan perubahan akun terakhir.">
        <div className="max-h-80 overflow-y-auto border-y border-line text-note">
          {auditLogs.length === 0 && !loading && <p className="py-4 text-mute">Belum ada kejadian.</p>}
          {auditLogs.map(log => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line px-2 py-1.5 last:border-b-0">
              <span className="min-w-0 break-words"><span className="font-mono font-bold text-ink">{log.event_type}</span>{' '}
                {log.actor_user_id || 'SYSTEM'}{log.target_user_id && <> → {log.target_user_id}</>}</span>
              <span className="text-mute">{fmtDateTime(log.created_at)} · {log.ip_address || 'n/a'}</span>
            </div>
          ))}
        </div>
      </Section>

      {dialog?.kind === 'add' && <AddUserModal onClose={() => setDialog(null)} onCreated={showCredential} notify={notify} />}
      {dialog?.kind === 'edit' && (
        <EditUserModal user={dialog.user} isSelf={me?.id === dialog.user.id} onClose={() => setDialog(null)} onSaved={closeAndReload} notify={notify} />
      )}
      {dialog?.kind === 'reset' && <ResetPinModal user={dialog.user} onClose={() => setDialog(null)} onDone={showCredential} notify={notify} />}
      {dialog?.kind === 'delete' && <DeleteUserModal user={dialog.user} onClose={() => setDialog(null)} onDeleted={closeAndReload} notify={notify} />}
    </>
  );
}
