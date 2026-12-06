/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useMemo, useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { hasActiveFilter, useDataTable } from '@/components/ui/DataTable';
import { supabase } from '@/lib/supabaseClient';
import { whOf } from '@/lib/db';
import { fetchItemStats } from '@/lib/orders';
import type { ToastType } from '@/components/ui/Toast';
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

const CHILD_TABLES = ['vcp-op-scan_logs', 'vcp-op-staging_monitoring_logs', 'vcp-op-po_status', 'vcp-op-order_items'];

// Hapus per kelompok RIT: filter PO + RIT supaya PO yang sama di RIT lain tidak ikut terhapus
async function deleteGroup(poList: string[], rit: string) {
  for (let i = 0; i < poList.length; i += 100) {
    const chunk = poList.slice(i, i + 100);
    for (const table of CHILD_TABLES) {
      const { error } = await supabase.from(table).delete().in('po_number', chunk).eq('arrival_time', rit);
      // po_status baru: abaikan kalau tabelnya belum dibuat
      if (error && table !== 'vcp-op-po_status') throw error;
    }
    const { error } = await supabase.from('vcp-op-orders').delete().in('po_number', chunk).eq('arrival_time', rit);
    if (error) throw error;
  }
}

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
          <button onClick={() => setEditing(o)} disabled={busy} className="px-3 min-h-9 rounded-md bg-blue-600 text-white text-xs font-bold disabled:opacity-60">✏️ Edit</button>
          <button onClick={() => deleteOne(o)} disabled={busy} className="px-3 min-h-9 rounded-md bg-red-600 text-white text-xs font-bold disabled:opacity-60">Hapus 1 PO</button>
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
      await deleteGroup([o.po_number], o.arrival_time);
      notify(`🗑️ PO [${o.po_number}] berhasil dihapus utuh!`, 'success');
      resetStatsAndReload();
    } catch (err: any) { notify(`❌ Delete error: ${err.message}`, 'error'); }
    finally { setBusy(false); }
  };

  const bulkDelete = async () => {
    if (filtered.length === 0) return notify('⚠️ Tidak ada data untuk dihapus dengan filter ini.', 'warning');
    const isAll = !hasActiveFilter(table);
    if (isAll) {
      const typed = prompt('PERINGATAN! Ini akan menghapus SELURUH order beserta log scan dan monitoring.\nKetik HAPUS untuk melanjutkan:');
      if (typed !== 'HAPUS') return;
    } else if (!confirm(`Yakin ingin menghapus ${filtered.length} PO secara massal beserta semua log scan dan monitoring?`)) return;

    setBusy(true);
    notify('⏳ Sedang menghapus data secara massal...', 'warning');
    try {
      const byRit = new Map<string, string[]>();
      filtered.forEach(o => { byRit.set(o.arrival_time, [...(byRit.get(o.arrival_time) || []), o.po_number]); });
      for (const [rit, poList] of byRit) await deleteGroup(poList, rit);
      notify(`🗑️ ${filtered.length} PO berhasil dihapus massal!`, 'success');
      resetStatsAndReload();
    } catch (err: any) { notify(`❌ Error Hapus Massal: ${err.message}`, 'error'); resetStatsAndReload(); }
    finally { setBusy(false); }
  };

  const selCls = 'w-full min-h-10 border border-gray-300 rounded-md p-2 bg-white font-semibold text-sm';
  const lbl = 'block text-xs font-bold text-gray-500 mb-1';

  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <h2 className="font-bold text-base text-gray-900">4. Master Data Order Terdaftar</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={bulkDelete} disabled={busy} className="px-3 min-h-10 rounded-md bg-red-600 text-white text-xs font-bold disabled:opacity-60">🗑️ Hapus Massal (Sesuai Filter)</button>
          <button onClick={resetStatsAndReload} disabled={loading} className="px-3 min-h-10 rounded-md border border-gray-300 text-xs font-bold bg-white disabled:opacity-60">🔄 Refresh</button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 p-3 mb-3 bg-gray-50 rounded-md border border-gray-200">
        <div className="w-full sm:w-56"><label className={lbl}>Rentang data dimuat:</label>
          <select value={sinceDays === null ? 'ALL' : String(sinceDays)} onChange={e => onSinceDaysChange(e.target.value === 'ALL' ? null : Number(e.target.value))} className={selCls}>
            {SCOPES.map(s => <option key={s.label} value={s.value === null ? 'ALL' : String(s.value)}>{s.value === null ? 'Semua riwayat' : `${s.label} terakhir`}</option>)}
          </select></div>
        <p className="flex-1 min-w-48 text-xs text-gray-500">
          {orders.length} PO dimuat{sinceDays !== null && ` (${sinceDays} hari terakhir + order mendatang)`}. Filter WH / tanggal / RIT / blend lewat tombol <strong>Filter kolom</strong>;
          <strong> Hapus Massal</strong> menghapus semua PO yang lolos filter ({filtered.length} PO).
        </p>
      </div>

      <DataTable
        table={table}
        loading={loading}
        loadingText="Loading data master..."
        maxHeightClass="max-h-[55vh]"
        tableClassName="w-full text-xs whitespace-nowrap"
        searchPlaceholder="Cari PO / blend / tanggal... (101412213 AA60R)"
        emptyText="Tidak ada data sesuai filter."
        defaultShowFilters
      />

      {editing && (
        <OrderEditModal
          order={editing}
          skuMap={skuMap}
          notify={notify}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); resetStatsAndReload(); }}
        />
      )}
    </section>
  );
}
