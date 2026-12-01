/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { whOf } from '@/lib/db';
import { fetchItemStats } from '@/lib/orders';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  orders: any[];
  sinceDays: number | null; // rentang yang dimuat (null = semua)
  onSinceDaysChange: (d: number | null) => void;
  loading: boolean;
  onReload: () => void;
  notify: (msg: string, type?: ToastType) => void;
}

const PAGE_SIZE = 50;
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

export default function MasterOrdersSection({ orders, sinceDays, onSinceDaysChange, loading, onReload, notify }: Props) {
  const [fWh, setFWh] = useState('ALL');
  const [fDate, setFDate] = useState('ALL');
  const [fRit, setFRit] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<Map<string, { lots: number; ct: number }>>(new Map());
  const [statsLoading, setStatsLoading] = useState(false);

  const whs = useMemo(() => Array.from(new Set(orders.map(whOf))), [orders]);
  const dates = useMemo(() => Array.from(new Set(orders.map(o => o.arrival_date))).sort().reverse(), [orders]);
  const rits = useMemo(() => Array.from(new Set(orders.map(o => o.arrival_time))).sort(), [orders]);

  const filtered = useMemo(() => {
    const needles = search.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
    return orders.filter(o =>
      (fWh === 'ALL' || whOf(o) === fWh) && (fDate === 'ALL' || o.arrival_date === fDate) && (fRit === 'ALL' || o.arrival_time === fRit) &&
      (needles.length === 0 || needles.some(n => String(o.po_number).toLowerCase().includes(n) || String(o.blend_code || '').toLowerCase().includes(n))));
  }, [orders, fWh, fDate, fRit, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = useMemo(() => filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE), [filtered, safePage]);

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
  }, [pageRows, notify]);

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
    const isAll = fWh === 'ALL' && fDate === 'ALL' && fRit === 'ALL' && !search.trim();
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
  const onFilter = (fn: () => void) => { fn(); setPage(0); };

  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
        <h2 className="font-bold text-base text-gray-900">4. Master Data Order Terdaftar</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={bulkDelete} disabled={busy} className="px-3 min-h-10 rounded-md bg-red-600 text-white text-xs font-bold disabled:opacity-60">🗑️ Hapus Massal (Sesuai Filter)</button>
          <button onClick={resetStatsAndReload} disabled={loading} className="px-3 min-h-10 rounded-md border border-gray-300 text-xs font-bold bg-white disabled:opacity-60">🔄 Refresh</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 p-3 mb-3 bg-gray-50 rounded-md border border-gray-200">
        <div><label className={lbl}>Rentang data dimuat:</label>
          <select value={sinceDays === null ? 'ALL' : String(sinceDays)} onChange={e => onFilter(() => onSinceDaysChange(e.target.value === 'ALL' ? null : Number(e.target.value)))} className={selCls}>
            {SCOPES.map(s => <option key={s.label} value={s.value === null ? 'ALL' : String(s.value)}>{s.value === null ? 'Semua riwayat' : `${s.label} terakhir`}</option>)}
          </select></div>
        <div><label className={lbl}>Warehouse (WHID):</label>
          <select value={fWh} onChange={e => onFilter(() => setFWh(e.target.value))} className={selCls}><option value="ALL">-- SEMUA --</option>{whs.map(w => <option key={w} value={w}>{w}</option>)}</select></div>
        <div><label className={lbl}>Tanggal Kedatangan:</label>
          <select value={fDate} onChange={e => onFilter(() => setFDate(e.target.value))} className={selCls}><option value="ALL">-- SEMUA --</option>{dates.map(d => <option key={d} value={d}>{d}</option>)}</select></div>
        <div><label className={lbl}>RITase:</label>
          <select value={fRit} onChange={e => onFilter(() => setFRit(e.target.value))} className={selCls}><option value="ALL">-- SEMUA --</option>{rits.map(r => <option key={r} value={r}>{r}</option>)}</select></div>
        <div className="col-span-2 lg:col-span-1"><label className={lbl}>Cari PO / Blend:</label>
          <input value={search} onChange={e => onFilter(() => setSearch(e.target.value))} placeholder="101412213 AA60R..." className={selCls} /></div>
      </div>

      <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-gray-500 mb-1">
        <span>{filtered.length} PO cocok dari {orders.length} yang dimuat{sinceDays !== null && ` (${sinceDays} hari terakhir + order mendatang)`}</span>
        <span className="inline-flex items-center gap-2">
          <button onClick={() => setPage(Math.max(0, safePage - 1))} disabled={safePage === 0} className="px-2 min-h-8 rounded-md border border-gray-300 bg-white font-bold disabled:opacity-40">‹</button>
          <span>Hal {safePage + 1} / {pageCount}</span>
          <button onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))} disabled={safePage >= pageCount - 1} className="px-2 min-h-8 rounded-md border border-gray-300 bg-white font-bold disabled:opacity-40">›</button>
        </span>
      </div>
      <div className="max-h-[55vh] overflow-auto border border-gray-200 rounded-md">
        <table className="w-full text-xs whitespace-nowrap">
          <thead className="bg-gray-900 text-white sticky top-0">
            <tr><th className="p-2 text-left">WHID</th><th className="p-2 text-left">PO Number</th><th className="p-2 text-left">Blend</th><th className="p-2 text-left">Arrival Date</th><th className="p-2 text-left">RIT</th><th className="p-2 text-left">Total LOT</th><th className="p-2 text-left">Target CT</th><th className="p-2">Aksi</th></tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={8} className="p-4 text-center">Loading data master...</td></tr>}
            {!loading && filtered.length === 0 && <tr><td colSpan={8} className="p-4 text-center">Tidak ada data sesuai filter.</td></tr>}
            {!loading && pageRows.map(o => {
              const st = stats.get(`${o.po_number}___${o.arrival_time}`);
              return (
                <tr key={`${o.po_number}${o.arrival_time}`} className="border-b">
                  <td className="p-2 font-bold">{whOf(o)}</td>
                  <td className="p-2 font-bold">{o.po_number}</td>
                  <td className="p-2">{o.blend_code || '-'}</td>
                  <td className="p-2">{o.arrival_date || '-'}</td>
                  <td className="p-2">{o.arrival_time || '-'}</td>
                  <td className="p-2 font-bold">{st ? `${st.lots} LOT` : statsLoading ? '…' : '0 LOT'}</td>
                  <td className="p-2">{st ? +st.ct.toFixed(2) : statsLoading ? '…' : 0}</td>
                  <td className="p-2 text-center"><button onClick={() => deleteOne(o)} disabled={busy} className="px-3 min-h-9 rounded-md bg-red-600 text-white text-xs font-bold disabled:opacity-60">Hapus 1 PO</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
