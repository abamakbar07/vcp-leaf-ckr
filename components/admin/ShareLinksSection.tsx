'use client';
import { useCallback, useEffect, useState } from 'react';
import type { ToastType } from '@/components/ui/Toast';
import { fmtDateTime, fmtEta } from '@/config/reportShare';

interface LinkRow {
  id: string; scope: 'order' | 'dispatch'; po_number: string | null; arrival_time: string | null; dispatch_id: number | null;
  created_at: string; created_by: string; revoked_at: string | null; view_count: number; last_viewed_at: string | null; url: string;
}

// Daftar link report evidence publik + revoke (Admin / Administrator)
export default function ShareLinksSection({ notify }: { notify: (msg: string, type?: ToastType) => void }) {
  const [q, setQ] = useState('');
  const [showRevoked, setShowRevoked] = useState(false);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (term: string, all: boolean) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/share/links?${new URLSearchParams({ q: term, status: all ? 'all' : 'active' })}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Gagal memuat');
      setLinks(j.links || []);
    } catch (e) {
      notify(`❌ Gagal memuat link report: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setLoading(false); }
  }, [notify]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load('', false); }, [load]);

  const revoke = async (l: LinkRow) => {
    const what = l.scope === 'order' ? `PO ${l.po_number} (RIT ${fmtEta(l.arrival_time)})` : `armada #${l.dispatch_id}`;
    if (!confirm(`Cabut link report ${what}?\n\nLink yang sudah dibagikan di WhatsApp tidak bisa dibuka lagi. Generate berikutnya akan membuat link baru.`)) return;
    setBusyId(l.id);
    try {
      const res = await fetch(`/api/reports/share/${l.id}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
      notify('✅ Link dicabut.', 'success');
      load(q, showRevoked);
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusyId(null); }
  };

  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-4">
      <h2 className="font-bold text-base text-gray-900 mb-1">Link Report Evidence Publik</h2>
      <p className="text-xs text-gray-500 mb-3">Link yang dibagikan ke WhatsApp (bisa dibuka tanpa login). Cabut link kalau tersebar ke pihak yang tidak berhak.</p>

      <form className="flex flex-wrap gap-2 mb-3" onSubmit={e => { e.preventDefault(); load(q, showRevoked); }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari No. PO / ID armada"
          className="flex-1 min-w-[180px] min-h-10 border border-gray-300 rounded-md px-3 font-semibold" />
        <label className="flex items-center gap-2 text-xs font-semibold text-gray-600">
          <input type="checkbox" checked={showRevoked} onChange={e => { setShowRevoked(e.target.checked); load(q, e.target.checked); }} className="w-4 h-4 accent-gray-900" />
          Tampilkan yang sudah dicabut
        </label>
        <button type="submit" disabled={loading} className="px-4 min-h-10 rounded-md bg-amber-600 text-white text-xs font-bold disabled:opacity-60">{loading ? '⏳' : '🔍 Cari'}</button>
      </form>

      <div className="max-h-80 overflow-auto border border-gray-200 rounded-md">
        <table className="w-full text-xs">
          <thead className="bg-gray-900 text-white sticky top-0">
            <tr>
              <th className="p-2 text-left">Untuk</th><th className="p-2 text-left">Dibuat</th>
              <th className="p-2 text-left">Dilihat</th><th className="p-2 text-left">Status</th><th className="p-2 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {links.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-gray-500">{loading ? 'Memuat...' : 'Belum ada link.'}</td></tr>}
            {links.map(l => (
              <tr key={l.id} className="border-b align-top">
                <td className="p-2">
                  <div className="font-bold">{l.scope === 'order' ? `PO ${l.po_number}` : `Armada #${l.dispatch_id}`}</div>
                  <div className="text-gray-500">{l.scope === 'order' ? `RIT ${fmtEta(l.arrival_time)}` : 'per armada'} · <a href={l.url} target="_blank" rel="noopener noreferrer" className="underline">buka</a></div>
                </td>
                <td className="p-2">{fmtDateTime(l.created_at)}<div className="text-gray-500">{l.created_by}</div></td>
                <td className="p-2 tabular-nums">{l.view_count}×{l.last_viewed_at && <div className="text-gray-500">{fmtDateTime(l.last_viewed_at)}</div>}</td>
                <td className="p-2">{l.revoked_at ? <span className="text-red-700 font-bold">Dicabut {fmtDateTime(l.revoked_at)}</span> : <span className="text-green-700 font-bold">Aktif</span>}</td>
                <td className="p-2 text-center">
                  {!l.revoked_at && (
                    <button type="button" onClick={() => revoke(l)} disabled={busyId === l.id}
                      className="px-3 min-h-9 rounded-md bg-red-600 text-white font-bold disabled:opacity-60">{busyId === l.id ? '⏳' : 'Cabut'}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
