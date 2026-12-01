/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { writeWorkbook } from '@/lib/excel';
import { daysBetween, fmtDate } from '@/lib/inventory';
import {
  exportAllIb, searchIb,
  type FumFilter, type IbDetail, type IbSearchFilters, type IbSort,
} from '@/lib/inventorySearch';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  delivery: string;
  limit: number;
  customers: string[];
  typeMap: Map<string, string>;
  notify: (msg: string, type?: ToastType) => void;
}

type Applied = Omit<IbSearchFilters, 'delivery' | 'limit'>; // delivery & limit selalu diambil dari props terbaru
const PAGE_SIZE = 100;
const nf = (n: number) => Number(n.toFixed(2)).toLocaleString('id-ID');

const EMPTY = { sku: '', location: '', serial: '', customer: '', type: '', fumFrom: '', fumTo: '', fumStatus: 'all' as FumFilter, onlyAvailable: true, sort: 'fum_asc' as IbSort };

export default function IbSearchPanel({ delivery, limit, customers, typeMap, notify }: Props) {
  const [f, setF] = useState(EMPTY);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<IbDetail[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const types = useMemo(() => Array.from(new Set(typeMap.values())).sort(), [typeMap]);
  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setF(p => ({ ...p, [k]: v }));

  const withDelivery = useCallback((a: Applied): IbSearchFilters => ({ ...a, delivery, limit }), [delivery, limit]);

  const toFilters = useCallback((): Applied => ({
    sku: f.sku, location: f.location, serial: f.serial, customer: f.customer,
    skuList: f.type ? Array.from(typeMap.entries()).filter(([, t]) => t === f.type).map(([s]) => s) : null,
    fumFrom: f.fumFrom, fumTo: f.fumTo, fumStatus: f.fumStatus, onlyAvailable: f.onlyAvailable, sort: f.sort,
  }), [f, typeMap]);

  const run = useCallback(async (filters: IbSearchFilters, p: number) => {
    setLoading(true);
    try {
      const res = await searchIb(filters, p, PAGE_SIZE);
      setRows(res.rows); setTotal(res.total); setPage(p);
    } catch (err: any) { notify(`❌ Gagal mencari stok: ${err.message}`, 'error'); }
    finally { setLoading(false); }
  }, [notify]);

  const submit = () => { const a = toFilters(); setApplied(a); void run(withDelivery(a), 0); };
  const reset = () => { setF(EMPTY); setApplied(null); setRows([]); setTotal(0); setPage(0); };
  const goto = (p: number) => { if (applied) void run(withDelivery(applied), p); };

  // Tanggal pengiriman / batas hari berubah -> status VALID dan filter status ikut dihitung ulang
  useEffect(() => {
    if (applied) void run(withDelivery(applied), 0);
    // hanya saat tanggal pengiriman / batas berubah (filter lain menunggu tombol Cari)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delivery, limit]);

  const exportExcel = async () => {
    if (!applied) return;
    setExporting(true);
    try {
      const all = await exportAllIb(withDelivery(applied));
      await writeWorkbook([{
        name: 'Stok Detail',
        rows: all.map(r => ({
          SKU: r.sku, 'Type Material': typeMap.get(r.sku) || '', Deskripsi: r.sku_desc || '', Customer: r.customer_id || '',
          'Location ID': r.location_id || '', 'Zone ID': r.zone_id || '', 'Zone Group': r.zone_group || '', 'Serial No': r.serial_no || '',
          'Tgl Fumigasi': r.fumigation_date_eff || '', 'Umur (hr)': r.fumigation_date_eff ? daysBetween(r.fumigation_date_eff, delivery) : '',
          'Qty FM': r.qty_fm, 'Qty Tersedia': r.qty_availed, 'Inventory Type': r.inventory_type || '',
        })),
      }], `Stok_Detail_kirim_${delivery}.xlsx`);
      notify(`✅ ${all.length.toLocaleString('id-ID')} baris diexport.`, 'success');
    } catch (err: any) { notify(`❌ Gagal export: ${err.message}`, 'error'); }
    finally { setExporting(false); }
  };

  const status = (date: string | null) => {
    if (!date) return { label: 'TANPA TGL', cls: 'bg-gray-200 text-gray-700', age: null as number | null };
    const age = daysBetween(date, delivery);
    return age > limit ? { label: `> ${limit} HARI`, cls: 'bg-red-100 text-red-800', age } : { label: 'VALID', cls: 'bg-green-100 text-green-900', age };
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageQty = rows.reduce((s, r) => s + r.qty_availed, 0);
  const inp = 'w-full min-h-10 border border-gray-300 rounded-md px-2.5 py-1.5 bg-white font-semibold text-sm';
  const lbl = 'block text-xs font-bold text-gray-500 mb-1';
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };

  return (
    <div>
      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 mb-4" onKeyDown={onEnter}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <div className="col-span-2"><label className={lbl}>SKU (boleh beberapa, awalan cocok)</label>
            <input value={f.sku} onChange={e => set('sku', e.target.value)} placeholder="LQ92 LB8333 ..." className={inp} /></div>
          <div className="col-span-2"><label className={lbl}>Location ID / Zone</label>
            <input value={f.location} onChange={e => set('location', e.target.value)} placeholder="B-01 atau STAGE" className={inp} /></div>
          <div className="col-span-2"><label className={lbl}>Serial Number (sebagian juga bisa)</label>
            <input value={f.serial} onChange={e => set('serial', e.target.value)} placeholder="LQ9223001..." className={`${inp} font-mono`} /></div>
          <div><label className={lbl}>Type Material</label>
            <select value={f.type} onChange={e => set('type', e.target.value)} className={inp}>
              <option value="">Semua</option>{types.map(t => <option key={t} value={t}>{t}</option>)}
            </select></div>
          <div><label className={lbl}>Customer</label>
            <select value={f.customer} onChange={e => set('customer', e.target.value)} className={inp}>
              <option value="">Semua</option>{customers.filter(c => c !== '-').map(c => <option key={c} value={c}>{c}</option>)}
            </select></div>
          <div><label className={lbl}>Tgl fumigasi dari</label><input type="date" value={f.fumFrom} onChange={e => set('fumFrom', e.target.value)} className={inp} /></div>
          <div><label className={lbl}>Tgl fumigasi sampai</label><input type="date" value={f.fumTo} onChange={e => set('fumTo', e.target.value)} className={inp} /></div>
          <div><label className={lbl}>Status fumigasi</label>
            <select value={f.fumStatus} onChange={e => set('fumStatus', e.target.value as FumFilter)} className={inp}>
              <option value="all">Semua</option><option value="valid">Valid (≤ {limit} hr)</option>
              <option value="expired">&gt; {limit} hari</option><option value="nodate">Tanpa tgl fumigasi</option>
            </select></div>
          <div><label className={lbl}>Urutkan</label>
            <select value={f.sort} onChange={e => set('sort', e.target.value as IbSort)} className={inp}>
              <option value="fum_asc">Fumigasi terlama</option><option value="location">Lokasi</option><option value="sku">SKU</option>
            </select></div>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <label className="inline-flex items-center gap-2 min-h-10 text-xs font-semibold cursor-pointer">
            <input type="checkbox" className="accent-gray-900 w-4 h-4" checked={f.onlyAvailable} onChange={e => set('onlyAvailable', e.target.checked)} /> Hanya stok tersedia
          </label>
          <div className="flex-1" />
          <button onClick={reset} className="px-3 min-h-10 rounded-md border border-gray-300 bg-white text-xs font-bold">Reset</button>
          <button onClick={exportExcel} disabled={!applied || total === 0 || exporting} className="px-3 min-h-10 rounded-md bg-green-700 text-white text-xs font-bold disabled:opacity-50">{exporting ? '⏳...' : '📥 Excel'}</button>
          <button onClick={submit} disabled={loading} className="px-4 min-h-10 rounded-md bg-amber-600 text-white text-xs font-bold disabled:opacity-60">{loading ? '⏳ Mencari...' : '🔍 Cari'}</button>
        </div>
        <p className="text-[11px] text-gray-500 mt-1">
          Umur fumigasi dihitung terhadap tanggal pengiriman <strong>{fmtDate(delivery)}</strong> (diatur di tab Ringkasan SKU). Filter dikerjakan di database, hasil ditampilkan {PAGE_SIZE} baris per halaman.
        </p>
      </div>

      {applied && (
        <>
          <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-gray-600 mb-1">
            <span><strong>{total.toLocaleString('id-ID')}</strong> baris cocok · halaman ini {nf(pageQty)} box tersedia</span>
            <span className="inline-flex items-center gap-2">
              <button onClick={() => goto(page - 1)} disabled={page === 0 || loading} className="px-3 min-h-9 rounded-md border border-gray-300 bg-white font-bold disabled:opacity-40">‹</button>
              <span>Hal {page + 1} / {pageCount}</span>
              <button onClick={() => goto(page + 1)} disabled={page >= pageCount - 1 || loading} className="px-3 min-h-9 rounded-md border border-gray-300 bg-white font-bold disabled:opacity-40">›</button>
            </span>
          </div>
          <div className="max-h-[65vh] overflow-auto border border-gray-200 rounded-md bg-white">
            <table className="w-full text-xs whitespace-nowrap">
              <thead className="bg-gray-900 text-white sticky top-0 z-10">
                <tr>
                  <th className="p-2 text-left">SKU</th><th className="p-2 text-left">Type</th><th className="p-2 text-left">Lokasi</th>
                  <th className="p-2 text-left">Serial No</th><th className="p-2 text-left">Tgl fumigasi</th><th className="p-2 text-right">Umur</th>
                  <th className="p-2 text-left">Status</th><th className="p-2 text-right">Tersedia</th><th className="p-2 text-left">Customer</th>
                </tr>
              </thead>
              <tbody>
                {!loading && rows.length === 0 && <tr><td colSpan={9} className="p-4 text-center text-gray-500">Tidak ada data untuk filter ini.</td></tr>}
                {rows.map(r => {
                  const st = status(r.fumigation_date_eff);
                  return (
                    <tr key={r.id} className="border-b">
                      <td className="p-2 font-bold">{r.sku}</td>
                      <td className="p-2 text-gray-500 uppercase">{typeMap.get(r.sku) || '-'}</td>
                      <td className="p-2">{r.zone_id || r.location_id || '-'}{r.location_id && r.zone_id && r.location_id !== r.zone_id && <span className="text-gray-400"> · {r.location_id}</span>}{r.inventory_type === 'OFFLINE' && <span className="ml-1 text-orange-700">OFFLINE</span>}</td>
                      <td className="p-2 font-mono">{r.serial_no || '-'}</td>
                      <td className="p-2">{fmtDate(r.fumigation_date_eff)}{r.fum_from_registry && <span className="ml-1 text-gray-400">arsip</span>}</td>
                      <td className="p-2 text-right tabular-nums">{st.age === null ? '-' : `${st.age} hr`}</td>
                      <td className="p-2"><span className={`px-2 py-0.5 rounded font-bold ${st.cls}`}>{st.label}</span></td>
                      <td className="p-2 text-right tabular-nums font-bold">{nf(r.qty_availed)}</td>
                      <td className="p-2">{r.customer_id || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!applied && <div className="bg-white rounded-lg border border-dashed border-gray-300 p-8 text-center text-gray-500">Isi satu atau beberapa filter lalu tekan Cari. Enter di kolom mana pun juga mencari.</div>}
    </div>
  );
}
