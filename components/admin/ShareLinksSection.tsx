'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import type { ToastType } from '@/components/ui/Toast';
import { fmtDateTime, fmtEta } from '@/config/reportShare';

interface LinkRow {
  id: string; scope: 'order' | 'dispatch' | 'dock'; po_number: string | null; arrival_time: string | null; dispatch_id: number | null;
  dock_arrival_id: number | null;
  created_at: string; created_by: string; revoked_at: string | null; view_count: number; last_viewed_at: string | null; url: string;
}

const col = createColumnHelper<LinkRow>();
const titleOf = (l: LinkRow) =>
  l.scope === 'order' ? `PO ${l.po_number}` : l.scope === 'dock' ? `Dock #${l.dock_arrival_id}` : `Armada #${l.dispatch_id}`;
const subOf = (l: LinkRow) =>
  l.scope === 'order' ? `RIT ${fmtEta(l.arrival_time)}` : l.scope === 'dock' ? 'kedatangan loading dock' : 'per armada';
const target = titleOf;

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
    const what = l.scope === 'order' ? `PO ${l.po_number} (RIT ${fmtEta(l.arrival_time)})` : `${titleOf(l)} (${subOf(l)})`;
    if (!confirm(`Cabut tautan laporan ${what}?\n\nTautan yang sudah dibagikan di WhatsApp tidak bisa dibuka lagi. Pembuatan laporan berikutnya akan membuat tautan baru.`)) return;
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

  const columns = useMemo(() => [
    col.accessor(target, {
      id: 'target', header: 'Untuk', meta: { filter: 'text' },
      cell: ({ row: { original: l } }) => (
        <>
          <div className="font-bold">{target(l)}</div>
          <div className="text-gray-500">{subOf(l)} · <a href={l.url} target="_blank" rel="noopener noreferrer" className="underline">buka</a></div>
        </>
      ),
    }),
    col.accessor(l => (l.scope === 'order' ? 'Per PO' : l.scope === 'dock' ? 'Loading dock' : 'Per armada'), { id: 'scope', header: 'Jenis', meta: { filter: 'select' } }),
    col.accessor('created_at', {
      header: 'Dibuat', sortDescFirst: true,
      cell: ({ row: { original: l } }) => <>{fmtDateTime(l.created_at)}<div className="text-gray-500">{l.created_by}</div></>,
    }),
    col.accessor('created_by', { header: 'Pembuat', meta: { filter: 'select' } }),
    col.accessor('view_count', {
      header: 'Dilihat', meta: { filter: 'range', className: 'tabular-nums' },
      cell: ({ row: { original: l } }) => <>{l.view_count}×{l.last_viewed_at && <div className="text-gray-500">{fmtDateTime(l.last_viewed_at)}</div>}</>,
    }),
    col.accessor(l => (l.revoked_at ? 'Dicabut' : 'Aktif'), {
      id: 'status', header: 'Status', meta: { filter: 'select' },
      cell: ({ row: { original: l } }) => (l.revoked_at ? <span className="text-red-700 font-bold">Dicabut {fmtDateTime(l.revoked_at)}</span> : <span className="text-green-700 font-bold">Aktif</span>),
    }),
    col.display({
      id: 'aksi', header: 'Aksi', meta: { align: 'center' }, enableHiding: false,
      cell: ({ row: { original: l } }) => !l.revoked_at && (
        <button type="button" onClick={() => revoke(l)} disabled={busyId === l.id}
          className="px-3 min-h-9 rounded-md bg-red-600 text-white font-bold disabled:opacity-60">{busyId === l.id ? '⏳' : 'Cabut'}</button>
      ),
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [busyId, q, showRevoked]);
  const table = useDataTable({ data: links, columns, getRowId: l => l.id, initialVisibility: { scope: false, created_by: false } });

  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-4">
      <h2 className="font-bold text-base text-gray-900 mb-1">Tautan Laporan Bukti Publik</h2>
      <p className="text-xs text-gray-500 mb-3">Tautan yang dibagikan ke WhatsApp (bisa dibuka tanpa login). Cabut tautan kalau tersebar ke pihak yang tidak berhak.</p>

      <form className="flex flex-wrap gap-2 mb-3" onSubmit={e => { e.preventDefault(); load(q, showRevoked); }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari No. PO / ID armada / ID dock di database (maks 200 link terbaru)"
          className="flex-1 min-w-[180px] min-h-10 border border-gray-300 rounded-md px-3 font-semibold" />
        <label className="flex items-center gap-2 text-xs font-semibold text-gray-600">
          <input type="checkbox" checked={showRevoked} onChange={e => { setShowRevoked(e.target.checked); load(q, e.target.checked); }} className="w-4 h-4 accent-gray-900" />
          Tampilkan yang sudah dicabut
        </label>
        <button type="submit" disabled={loading} className="px-4 min-h-10 rounded-md bg-amber-600 text-white text-xs font-bold disabled:opacity-60">{loading ? '⏳' : '🔍 Cari'}</button>
      </form>

      <DataTable
        table={table}
        loading={loading && links.length === 0}
        maxHeightClass="max-h-80"
        searchPlaceholder="Saring hasil di bawah..."
        emptyText="Belum ada link."
        rowClassName={() => 'align-top'}
      />
    </section>
  );
}
