'use client';
// User Management (khusus Administrator): tambah, edit, reset PIN, buka kunci, dan hapus akun.
// Semua data lewat /api/admin/users*; aturan akses yang sebenarnya dicek di server (canManageTargetUser).
import { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/scanner/Modal';
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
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
  Administrator: 'Full access + user management',
  Admin: 'Ops + Dashboard + Admin Panel',
  Management: 'Dashboard only',
  Checker: 'Operational + Dashboard',
  FD: 'Operational + Dashboard',
  Security: 'Loading Dock only',
};

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-';

function RoleSelect({ value, onChange, disabled }: { value: UserRole; onChange: (r: UserRole) => void; disabled?: boolean }) {
  return (
    <select value={value} disabled={disabled} onChange={e => onChange(e.target.value as UserRole)} className={`${FIELD} disabled:bg-gray-100`}>
      {ALL_ROLES.map(r => <option key={r} value={r}>{r} ({ROLE_DESC[r]})</option>)}
    </select>
  );
}

function StatusBadge({ u }: { u: Row }) {
  if (!u.is_active) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">Inactive</span>;
  if (u.locked) {
    return (
      <span title={`Locked until ${fmtDateTime(u.locked_until)}`} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
        Locked
      </span>
    );
  }
  return <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">Active</span>;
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
      onCreated({ user_id: res.user.user_id, full_name: res.user.full_name, pin: res.oneTimePin, action: 'New account created' });
    } catch (err) {
      notify(errMsg(err), 'error');
      setSaving(false);
    }
  }

  return (
    <Modal title="Add user" onClose={saving ? undefined : onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={FIELD_LABEL} htmlFor="new-user-id">User ID (login name)</label>
          <input id="new-user-id" required autoFocus value={userId} onChange={e => setUserId(e.target.value)}
            pattern="[a-zA-Z0-9._\-]{2,32}" title="2–32 characters: letters, numbers, . _ -"
            placeholder="e.g. Bagas" autoComplete="off" className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="new-full-name">Full name</label>
          <input id="new-full-name" required minLength={2} maxLength={80} value={fullName} onChange={e => setFullName(e.target.value)}
            placeholder="e.g. Bagas Pratama" autoComplete="off" className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="new-role">Role</label>
          <RoleSelect value={role} onChange={setRole} />
        </div>
        <p className="text-xs text-gray-500">A temporary 6-digit PIN is generated and shown once. The user must set their own PIN at first login.</p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>Cancel</button>
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>{saving ? 'Creating…' : 'Create user & PIN'}</button>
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
      notify(`${user.user_id} updated.`);
      onSaved();
    } catch (err) {
      notify(errMsg(err), 'error');
      setSaving(false);
    }
  }

  return (
    <Modal title={<>Edit user <span className="font-mono">{user.user_id}</span></>} onClose={saving ? undefined : onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={FIELD_LABEL} htmlFor="edit-full-name">Full name</label>
          <input id="edit-full-name" required minLength={2} maxLength={80} value={fullName} onChange={e => setFullName(e.target.value)} className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="edit-role">Role</label>
          <RoleSelect value={role} onChange={setRole} disabled={isSelf} />
          {isSelf && <p className="mt-1 text-xs text-gray-500">You cannot change your own role.</p>}
        </div>
        <label className={`flex items-center gap-2 text-sm font-semibold ${isSelf ? 'text-gray-400' : 'text-gray-800'}`}>
          <input type="checkbox" checked={isActive} disabled={isSelf} onChange={e => setIsActive(e.target.checked)} className="h-4 w-4 accent-blue-600" />
          Account active (can sign in)
        </label>
        {signsOut && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
            Saving will sign {user.user_id} out of all devices.
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>Cancel</button>
          <button type="submit" disabled={saving || !changed} className={BTN_PRIMARY}>{saving ? 'Saving…' : 'Save changes'}</button>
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
      onDone({ user_id: res.user_id, full_name: res.full_name, pin: res.oneTimePin, action: 'PIN reset' });
    } catch (err) {
      notify(errMsg(err), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title="Reset PIN" accent="border-amber-500" onClose={busy ? undefined : onClose}>
      <p className="text-sm text-gray-700">
        Generate a new temporary PIN for <b>{user.full_name}</b> (<span className="font-mono">{user.user_id}</span>)?
        Their current PIN stops working, they are signed out of all devices, and they must set a new PIN at next login.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>Cancel</button>
        <button type="button" onClick={confirm} disabled={busy} className={`${BTN_PRIMARY} !bg-amber-600 hover:!bg-amber-700`}>
          {busy ? 'Resetting…' : 'Reset PIN'}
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
      notify(`${user.user_id} deleted.`);
      onDeleted();
    } catch (err) {
      notify(errMsg(err), 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title="Delete user" accent="border-red-600" onClose={busy ? undefined : onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-gray-700">
          Permanently delete <b>{user.full_name}</b> (<span className="font-mono">{user.user_id}</span>, {user.role})?
          The account and its sessions are removed and cannot be restored. Past scan and report records keep the name as text.
        </p>
        {user.is_active && (
          <p className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600">
            To block access but keep the account, use <b>Edit → Account active</b> instead.
          </p>
        )}
        <div>
          <label className={FIELD_LABEL} htmlFor="delete-confirm">
            Type <span className="font-mono text-gray-900">{user.user_id}</span> to confirm
          </label>
          <input id="delete-confirm" autoFocus autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} className={FIELD} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>Cancel</button>
          <button type="submit" disabled={busy || !confirmed} className={BTN_DANGER}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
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
    notify(ok ? 'User ID & PIN copied.' : 'Copy failed. Write the PIN down manually.', ok ? 'success' : 'warning');
  }

  return (
    <div role="status" className="mb-4 rounded-lg border-2 border-amber-400 bg-amber-50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="rounded bg-amber-200 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-900">
            {cred.action} · shown once only
          </span>
          <p className="mt-2 font-bold text-gray-900">{cred.full_name} (<span className="font-mono">{cred.user_id}</span>)</p>
          <p className="mt-0.5 text-xs text-gray-600">Give this temporary PIN to the user privately. They will set their own PIN at first login.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-mono text-xl font-bold tracking-[0.35em] text-gray-900">{cred.pin}</span>
            <button type="button" onClick={copy} className={BTN_SECONDARY}>Copy</button>
          </div>
        </div>
        <button type="button" onClick={onDismiss} className={BTN_SECONDARY}>Done</button>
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
      notify(`${u.user_id} unlocked.`);
      await load();
    } catch (err) {
      notify(errMsg(err), 'error');
    } finally {
      setUnlockingId(null);
    }
  }

  return (
    <>
      {credential && <CredentialBanner cred={credential} onDismiss={() => setCredential(null)} notify={notify} />}

      <section className="mb-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search User ID or name…"
            aria-label="Search users" className={`${FIELD} min-w-[180px] flex-1 !w-auto`} />
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value as 'ALL' | UserRole)} aria-label="Filter by role" className={`${FIELD} !w-auto`}>
            <option value="ALL">All roles ({users.length})</option>
            {ALL_ROLES.map(r => <option key={r} value={r}>{r} ({users.filter(u => u.role === r).length})</option>)}
          </select>
          <button type="button" onClick={() => setDialog({ kind: 'add' })} className={BTN_PRIMARY}>+ Add user</button>
        </div>

        {loadError && <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{loadError}</p>}

        <div className="overflow-x-auto rounded-md border border-gray-200">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-bold uppercase text-gray-500">
              <tr>
                <th className="px-3 py-2">User ID</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">PIN</th>
                <th className="px-3 py-2">Last login</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-400">Loading users…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-400">No users match.</td></tr>
              ) : filtered.map(u => {
                const isSelf = me?.id === u.id;
                // Server tetap menolak; di sini hanya supaya tombol yang tidak berlaku tidak bisa diklik
                const manageable = !!me && (!u.is_super_user || me.is_super_user);
                const lockedReason = manageable ? undefined : 'Only a Super User can modify this account';
                return (
                  <tr key={u.id} className={u.is_active ? 'hover:bg-gray-50' : 'bg-gray-50/60 text-gray-500'}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono font-bold text-gray-900">
                      {u.user_id}
                      {u.is_super_user && <span className="ml-1.5 rounded bg-purple-100 px-1.5 py-0.5 font-sans text-[10px] font-bold text-purple-800">SUPER</span>}
                      {isSelf && <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 font-sans text-[10px] font-bold text-blue-800">YOU</span>}
                    </td>
                    <td className="px-3 py-2 font-semibold text-gray-800">{u.full_name}</td>
                    <td className="whitespace-nowrap px-3 py-2">{u.role}</td>
                    <td className="whitespace-nowrap px-3 py-2"><StatusBadge u={u} /></td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-600">{u.must_change_pin ? 'Temporary' : 'Personal'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-500">{u.last_login_at ? fmtDateTime(u.last_login_at) : 'Never'}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <div className="flex justify-end gap-1.5">
                        {u.locked && (
                          <button type="button" onClick={() => unlock(u)} disabled={!manageable || unlockingId === u.id} title={lockedReason}
                            className={`${BTN_SECONDARY} !min-h-8 !px-2.5`}>{unlockingId === u.id ? '…' : 'Unlock'}</button>
                        )}
                        <button type="button" onClick={() => setDialog({ kind: 'edit', user: u })} disabled={!manageable} title={lockedReason}
                          className={`${BTN_SECONDARY} !min-h-8 !px-2.5`}>Edit</button>
                        <button type="button" onClick={() => setDialog({ kind: 'reset', user: u })} disabled={!manageable} title={lockedReason}
                          className={`${BTN_SECONDARY} !min-h-8 !px-2.5`}>Reset PIN</button>
                        <button type="button" onClick={() => setDialog({ kind: 'delete', user: u })} disabled={!manageable || isSelf}
                          title={isSelf ? 'You cannot delete your own account' : lockedReason}
                          className={`${BTN_SECONDARY} !min-h-8 !px-2.5 !text-red-700 hover:!bg-red-50`}>Delete</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="mb-1 text-base font-bold text-gray-900">Audit log</h2>
        <p className="mb-3 text-xs text-gray-500">Latest 50 sign-in and account events.</p>
        <div className="max-h-72 divide-y divide-gray-100 overflow-y-auto text-xs">
          {auditLogs.length === 0 && !loading && <p className="py-2 text-gray-400">No events yet.</p>}
          {auditLogs.map(log => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-[11px] font-bold text-gray-800">{log.event_type}</span>{' '}
                <span className="font-semibold text-gray-900">{log.actor_user_id || 'SYSTEM'}</span>
                {log.target_user_id && <span className="text-gray-600"> → {log.target_user_id}</span>}
              </div>
              <span className="text-[11px] text-gray-400">{fmtDateTime(log.created_at)} · {log.ip_address || 'n/a'}</span>
            </div>
          ))}
        </div>
      </section>

      {dialog?.kind === 'add' && <AddUserModal onClose={() => setDialog(null)} onCreated={showCredential} notify={notify} />}
      {dialog?.kind === 'edit' && (
        <EditUserModal user={dialog.user} isSelf={me?.id === dialog.user.id} onClose={() => setDialog(null)} onSaved={closeAndReload} notify={notify} />
      )}
      {dialog?.kind === 'reset' && <ResetPinModal user={dialog.user} onClose={() => setDialog(null)} onDone={showCredential} notify={notify} />}
      {dialog?.kind === 'delete' && <DeleteUserModal user={dialog.user} onClose={() => setDialog(null)} onDeleted={closeAndReload} notify={notify} />}
    </>
  );
}
