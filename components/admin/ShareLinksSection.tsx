'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { BTN_PRIMARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import { CheckLabel, Flag, ROW_BTN_DANGER, Section } from './ui';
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
          <div className="text-mute">{subOf(l)} · <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-tap min-w-tap items-center font-bold text-ink underline underline-offset-4 lg:min-h-0">buka</a></div>
        </>
      ),
    }),
    col.accessor(l => (l.scope === 'order' ? 'Per PO' : l.scope === 'dock' ? 'Loading dock' : 'Per armada'), { id: 'scope', header: 'Jenis', meta: { filter: 'select' } }),
    col.accessor('created_at', {
      header: 'Dibuat', sortDescFirst: true,
      cell: ({ row: { original: l } }) => <>{fmtDateTime(l.created_at)}<div className="text-mute">{l.created_by}</div></>,
    }),
    col.accessor('created_by', { header: 'Pembuat', meta: { filter: 'select' } }),
    col.accessor('view_count', {
      header: 'Dilihat', meta: { filter: 'range', className: 'tabular-nums' },
      cell: ({ row: { original: l } }) => <>{l.view_count}×{l.last_viewed_at && <div className="text-mute">{fmtDateTime(l.last_viewed_at)}</div>}</>,
    }),
    col.accessor(l => (l.revoked_at ? 'Dicabut' : 'Aktif'), {
      id: 'status', header: 'Status', meta: { filter: 'select' },
      cell: ({ row: { original: l } }) => (l.revoked_at ? <Flag tone="error">Dicabut {fmtDateTime(l.revoked_at)}</Flag> : <Flag tone="success">Aktif</Flag>),
    }),
    col.display({
      id: 'aksi', header: 'Aksi', meta: { align: 'center' }, enableHiding: false,
      cell: ({ row: { original: l } }) => !l.revoked_at && (
        <button type="button" onClick={() => revoke(l)} disabled={busyId === l.id} className={ROW_BTN_DANGER}>{busyId === l.id ? 'Mencabut...' : 'Cabut'}</button>
      ),
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [busyId, q, showRevoked]);
  const table = useDataTable({ data: links, columns, getRowId: l => l.id, initialVisibility: { scope: false, created_by: false } });

  return (
    <Section title="Tautan Laporan Bukti Publik" note="Dibagikan ke WhatsApp dan bisa dibuka tanpa login. Cabut tautan kalau tersebar ke pihak yang tidak berhak.">
      <form className="mb-3 flex flex-wrap items-end gap-x-3 gap-y-1" onSubmit={e => { e.preventDefault(); load(q, showRevoked); }}>
        <div className="min-w-0 flex-1 basis-60">
          <label className={FIELD_LABEL} htmlFor="sl-q">Cari di database (maks 200 tautan terbaru)</label>
          <input id="sl-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari No. PO / ID armada / ID dock" className={FIELD} />
        </div>
        <button type="submit" disabled={loading} className={`${BTN_PRIMARY} max-sm:w-full`}><Search size={16} aria-hidden /> {loading ? 'Mencari...' : 'Cari'}</button>
        <CheckLabel checked={showRevoked} onChange={on => { setShowRevoked(on); load(q, on); }}>Tampilkan yang sudah dicabut</CheckLabel>
      </form>

      <DataTable
        table={table}
        loading={loading && links.length === 0}
        maxHeightClass="max-h-80"
        searchPlaceholder="Saring hasil di bawah..."
        emptyText="Belum ada link."
        rowClassName={() => 'align-top'}
      />
    </Section>
  );
}
