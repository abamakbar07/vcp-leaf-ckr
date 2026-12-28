/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { hasActiveFilter, useDataTable } from '@/components/ui/DataTable';
import { whOf } from '@/lib/db';
import { countOrderGroups, deleteOrderGroups, fetchItemStats } from '@/lib/orders';
import { BTN_DANGER, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import { ROW_BTN, ROW_BTN_DANGER, Section } from './ui';
import OrderEditModal from './OrderEditModal';

interface Props {
  orders: any[];
  skuMap: Map<string, number>; // lot_code -> std net kg (validasi edit material)
  sinceDays: number | null; // rentang yang dimuat (null = semua)
  onSinceDaysChange: (d: number | null) => void;
  loading: boolean;
  onReload: () => void;
  notify: (msg: string, type?: ToastType) => void;
}

const PAGE_SIZE = 50;
const col = createColumnHelper<any>();
const SCOPES: { label: string; value: number | null }[] = [
  { label: '30 hari', value: 30 }, { label: '60 hari', value: 60 }, { label: '180 hari', value: 180 }, { label: 'Semua', value: null },
];

export default function MasterOrdersSection({ orders, skuMap, sinceDays, onSinceDaysChange, loading, onReload, notify }: Props) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [stats, setStats] = useState<Map<string, { lots: number; ct: number }>>(new Map());
  const [statsLoading, setStatsLoading] = useState(false);

  const columns = useMemo(() => [
    col.accessor(o => whOf(o), { id: 'wh', header: 'WHID', meta: { filter: 'select', className: 'font-bold' } }),
    col.accessor(o => String(o.po_number ?? ''), { id: 'po', header: 'PO Number', meta: { filter: 'text', className: 'font-bold' } }),
    col.accessor(o => o.blend_code || '', { id: 'blend', header: 'Blend', meta: { filter: 'select' }, cell: c => c.getValue() || '-' }),
    col.accessor(o => o.arrival_date || '', { id: 'date', header: 'Arrival Date', meta: { filter: 'select' }, sortDescFirst: true, cell: c => c.getValue() || '-' }),
    col.accessor(o => o.arrival_time || '', { id: 'rit', header: 'RIT', meta: { filter: 'select' }, cell: c => c.getValue() || '-' }),
    // Total LOT & CT hanya dimuat untuk baris di halaman yang tampil, jadi tidak bisa di-sort / filter
    col.display({
      id: 'lots', header: 'Total LOT', meta: { className: 'font-bold' },
      cell: ({ row: { original: o } }) => { const st = stats.get(`${o.po_number}___${o.arrival_time}`); return st ? `${st.lots} LOT` : statsLoading ? '…' : '0 LOT'; },
    }),
    col.display({
      id: 'ct', header: 'Target CT',
      cell: ({ row: { original: o } }) => { const st = stats.get(`${o.po_number}___${o.arrival_time}`); return st ? +st.ct.toFixed(2) : statsLoading ? '…' : 0; },
    }),
    col.display({
      id: 'aksi', header: 'Aksi', meta: { align: 'center' }, enableHiding: false,
      cell: ({ row: { original: o } }) => (
        <div className="flex justify-center gap-1.5">
          <button type="button" onClick={() => setEditing(o)} disabled={busy} className={ROW_BTN}>Edit</button>
          <button type="button" onClick={() => deleteOne(o)} disabled={busy} className={ROW_BTN_DANGER}><Trash2 size={16} aria-hidden /> Hapus 1 PO</button>
        </div>
      ),
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [stats, statsLoading, busy]);

  const table = useDataTable({
    data: orders, columns, pageSize: PAGE_SIZE,
    getRowId: o => `${o.po_number}___${o.arrival_time}`,
    initialSorting: [{ id: 'date', desc: true }, { id: 'rit', desc: false }],
  });
  const filteredModel = table.getFilteredRowModel();
  const filtered = useMemo(() => filteredModel.rows.map(r => r.original), [filteredModel]);
  const pageModel = table.getRowModel();
  const pageRows = useMemo(() => pageModel.rows.map(r => r.original), [pageModel]);
  // Kunci berupa string supaya fetch hanya jalan saat isi halaman benar-benar berubah
  const pageKey = pageModel.rows.map(r => r.id).join('|');

  // Item order hanya diambil untuk PO yang sedang tampil di halaman ini
  useEffect(() => {
    if (pageRows.length === 0) return;
    let cancelled = false;
    setStatsLoading(true);
    fetchItemStats(pageRows)
      .then(m => { if (!cancelled) setStats(prev => new Map([...prev, ...m])); })
      .catch(err => { if (!cancelled) notify(`❌ Gagal load item order: ${err.message}`, 'error'); })
      .finally(() => { if (!cancelled) setStatsLoading(false); });
    return () => { cancelled = true; };
  // orders ikut sebagai dependency: setelah reload (stats dikosongkan) halaman yang sama dimuat ulang
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, orders, notify]);

  const resetStatsAndReload = () => { setStats(new Map()); onReload(); };

  const deleteOne = async (o: any) => {
    if (!confirm(`Yakin ingin menghapus PO [${o.po_number}] (RIT: ${o.arrival_time}) beserta seluruh LOT, log scan, dan monitoring terkait?`)) return;
    setBusy(true);
    try {
      await deleteOrderGroups([{ rit: o.arrival_time, pos: [o.po_number] }]);
      notify(`🗑️ PO [${o.po_number}] berhasil dihapus utuh!`, 'success');
      resetStatsAndReload();
    } catch (err: any) { notify(`❌ Delete error: ${err.message}`, 'error'); }
    finally { setBusy(false); }
  };

  const bulkDelete = async () => {
    if (filtered.length === 0) return notify('⚠️ Tidak ada data untuk dihapus dengan filter ini.', 'warning');
    const byRit = new Map<string, string[]>();
    filtered.forEach(o => { byRit.set(o.arrival_time, [...(byRit.get(o.arrival_time) || []), o.po_number]); });
    const groups = Array.from(byRit, ([rit, pos]) => ({ rit, pos }));

    setBusy(true);
    try {
      const n = await countOrderGroups(groups);
      const typed = prompt([
        'PERINGATAN! Data ini akan dihapus permanen:',
        `- ${n.orders.toLocaleString('id-ID')} PO`,
        `- ${n.scans.toLocaleString('id-ID')} data scan`,
        'beserta LOT dan monitoring terkait.',
        ...(hasActiveFilter(table) ? [] : ['Tidak ada filter: SELURUH PO yang dimuat ikut terhapus.']),
        'Ketik HAPUS untuk melanjutkan:',
      ].join('\n'));
      if (typed === null) return;
      if (typed.trim() !== 'HAPUS') return notify('⚠️ Tidak ada yang dihapus. Ketik HAPUS (huruf besar) untuk menghapus.', 'warning');

      notify('⏳ Sedang menghapus data secara massal...', 'warning');
      await deleteOrderGroups(groups);
      notify(`🗑️ ${n.orders.toLocaleString('id-ID')} PO berhasil dihapus massal!`, 'success');
      resetStatsAndReload();
    } catch (err: any) { notify(`❌ Error Hapus Massal: ${err.message}`, 'error'); resetStatsAndReload(); }
    finally { setBusy(false); }
  };

  return (
    <Section title="Master Order"
      note={<>{orders.length} PO dimuat{sinceDays !== null && ` (${sinceDays} hari terakhir + order mendatang)`}. Saring WH / tanggal / RIT / blend lewat tombol <strong>Filter kolom</strong>.</>}
      actions={
        <button type="button" onClick={resetStatsAndReload} disabled={loading} className={BTN_SECONDARY}><RefreshCw size={16} aria-hidden /> {loading ? 'Memuat...' : 'Refresh'}</button>
      }>
      <div className="mb-3 w-full sm:w-56">
        <label className={FIELD_LABEL} htmlFor="mo-scope">Rentang data dimuat</label>
        <select id="mo-scope" value={sinceDays === null ? 'ALL' : String(sinceDays)} onChange={e => onSinceDaysChange(e.target.value === 'ALL' ? null : Number(e.target.value))} className={FIELD}>
          {SCOPES.map(s => <option key={s.label} value={s.value === null ? 'ALL' : String(s.value)}>{s.value === null ? 'Semua riwayat' : `${s.label} terakhir`}</option>)}
        </select>
      </div>

      <DataTable
        table={table}
        loading={loading}
        loadingText="Memuat master order..."
        maxHeightClass="max-h-[55vh]"
        tableClassName="w-full text-xs sm:text-note whitespace-nowrap"
        searchPlaceholder="Cari PO / blend / tanggal... (101412213 AA60R)"
        emptyText="Tidak ada data sesuai filter."
        defaultShowFilters
      />

      {/* Dipisah dari tombol lain: menghapus semua PO yang lolos filter */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3">
        <p className="min-w-0 flex-1 basis-60 text-note text-mute"><strong className="text-bad-ink">Hapus Massal</strong> menghapus semua PO yang lolos filter ({filtered.length} PO), beserta LOT, data scan dan monitoring.</p>
        <button type="button" onClick={bulkDelete} disabled={busy} className={`${BTN_DANGER} max-sm:w-full`}><Trash2 size={16} aria-hidden /> Hapus Massal (Sesuai Filter)</button>
      </div>

      {editing && (
        <OrderEditModal
          order={editing}
          skuMap={skuMap}
          notify={notify}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); resetStatsAndReload(); }}
        />
      )}
    </Section>
  );
}
