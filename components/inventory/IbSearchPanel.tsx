/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { Archive, EmptyRow, FumStatus, Offline, ROW, THEAD, type FumTone } from './shared';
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
    if (!date) return { label: 'Tanpa tgl', tone: 'open' as FumTone, age: null as number | null };
    const age = daysBetween(date, delivery);
    return age > limit ? { label: `> ${limit} hari`, tone: 'bad' as FumTone, age } : { label: 'Valid', tone: 'done' as FumTone, age };
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageQty = rows.reduce((s, r) => s + r.qty_availed, 0);
  const inp = `${FIELD} placeholder:font-normal placeholder:text-mute`;
  const lbl = FIELD_LABEL;
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };

  return (
    <div>
      <div className="mb-4" onKeyDown={onEnter}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="col-span-2"><label htmlFor="ib-sku" className={lbl}>SKU (boleh beberapa, awalan cocok)</label>
            <input id="ib-sku" value={f.sku} onChange={e => set('sku', e.target.value)} placeholder="LQ92 LB8333" className={inp} /></div>
          <div className="col-span-2"><label htmlFor="ib-loc" className={lbl}>Location ID / Zone</label>
            <input id="ib-loc" value={f.location} onChange={e => set('location', e.target.value)} placeholder="B-01 atau STAGE" className={inp} /></div>
          <div className="col-span-2"><label htmlFor="ib-sn" className={lbl}>Serial Number (sebagian juga bisa)</label>
            <input id="ib-sn" value={f.serial} onChange={e => set('serial', e.target.value)} placeholder="LQ9223001..." className={`${inp} font-mono`} /></div>
          <div><label htmlFor="ib-type" className={lbl}>Type Material</label>
            <select id="ib-type" value={f.type} onChange={e => set('type', e.target.value)} className={inp}>
              <option value="">Semua</option>{types.map(t => <option key={t} value={t}>{t}</option>)}
            </select></div>
          <div><label htmlFor="ib-cust" className={lbl}>Customer</label>
            <select id="ib-cust" value={f.customer} onChange={e => set('customer', e.target.value)} className={inp}>
              <option value="">Semua</option>{customers.filter(c => c !== '-').map(c => <option key={c} value={c}>{c}</option>)}
            </select></div>
          <div><label htmlFor="ib-from" className={lbl}>Tgl fumigasi dari</label><input id="ib-from" type="date" value={f.fumFrom} onChange={e => set('fumFrom', e.target.value)} className={inp} /></div>
          <div><label htmlFor="ib-to" className={lbl}>Tgl fumigasi sampai</label><input id="ib-to" type="date" value={f.fumTo} onChange={e => set('fumTo', e.target.value)} className={inp} /></div>
          <div><label htmlFor="ib-fum" className={lbl}>Status fumigasi</label>
            <select id="ib-fum" value={f.fumStatus} onChange={e => set('fumStatus', e.target.value as FumFilter)} className={inp}>
              <option value="all">Semua</option><option value="valid">Valid (≤ {limit} hr)</option>
              <option value="expired">&gt; {limit} hari</option><option value="nodate">Tanpa tgl fumigasi</option>
            </select></div>
          <div><label htmlFor="ib-sort" className={lbl}>Urutkan</label>
            <select id="ib-sort" value={f.sort} onChange={e => set('sort', e.target.value as IbSort)} className={inp}>
              <option value="fum_asc">Fumigasi terlama</option><option value="location">Lokasi</option><option value="sku">SKU</option>
            </select></div>
        </div>
        <label className="mt-1 inline-flex min-h-tap cursor-pointer items-center gap-2.5 text-body font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-[var(--ink)]" checked={f.onlyAvailable} onChange={e => set('onlyAvailable', e.target.checked)} /> Hanya stok tersedia
        </label>
        <div className="mt-1 flex flex-wrap gap-2">
          <button type="button" onClick={submit} disabled={loading} className={`${BTN_PRIMARY} max-sm:basis-full sm:px-8`}><Search size={18} aria-hidden />{loading ? 'Mencari...' : 'Cari'}</button>
          <button type="button" onClick={exportExcel} disabled={!applied || total === 0 || exporting} className={`${BTN_SECONDARY} max-sm:flex-1`}><Download size={18} aria-hidden />{exporting ? 'Menyiapkan...' : 'Excel'}</button>
          <button type="button" onClick={reset} className={`${BTN_SECONDARY} max-sm:flex-1`}>Reset</button>
        </div>
        <p className="mt-2 max-w-[80ch] text-note text-mute">
          Umur fumigasi dihitung terhadap tanggal pengiriman <strong>{fmtDate(delivery)}</strong>. Hasil ditampilkan {PAGE_SIZE} baris per halaman.
        </p>
      </div>

      {applied && (
        <>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-note tabular-nums">
            <span><strong className="text-body">{total.toLocaleString('id-ID')}</strong> baris cocok · halaman ini {nf(pageQty)} box tersedia</span>
            <span className="inline-flex items-center gap-2">
              <button type="button" onClick={() => goto(page - 1)} disabled={page === 0 || loading} aria-label="Halaman sebelumnya" className={`${BTN_SECONDARY} min-w-tap`}><ChevronLeft size={20} aria-hidden /></button>
              <span className="font-bold">Hal {page + 1} / {pageCount}</span>
              <button type="button" onClick={() => goto(page + 1)} disabled={page >= pageCount - 1 || loading} aria-label="Halaman berikutnya" className={`${BTN_SECONDARY} min-w-tap`}><ChevronRight size={20} aria-hidden /></button>
            </span>
          </div>
          <div className="max-h-[65vh] overflow-auto border-b border-line">
            <table className="w-full whitespace-nowrap text-note tabular-nums">
              <thead className={THEAD}>
                <tr>
                  <th>SKU</th><th>Lokasi</th><th>Status</th><th className="text-right">Tersedia</th><th>Tgl fumigasi</th><th className="text-right">Umur</th>
                  <th>Serial No</th><th>Type</th><th>Customer</th>
                </tr>
              </thead>
              <tbody>
                {loading && rows.length === 0 && <EmptyRow span={9}>Mencari...</EmptyRow>}
                {!loading && rows.length === 0 && <EmptyRow span={9}>Tidak ada data untuk filter ini.</EmptyRow>}
                {rows.map(r => {
                  const st = status(r.fumigation_date_eff);
                  return (
                    <tr key={r.id} className={`${ROW} [&_td]:p-2`}>
                      <td className="font-bold">{r.sku}</td>
                      <td>{r.zone_id || r.location_id || '-'}{r.location_id && r.zone_id && r.location_id !== r.zone_id && <span className="text-mute"> · {r.location_id}</span>}{r.inventory_type === 'OFFLINE' && <Offline />}</td>
                      <td><FumStatus tone={st.tone} label={st.label} /></td>
                      <td className="text-right font-bold">{nf(r.qty_availed)}</td>
                      <td>{fmtDate(r.fumigation_date_eff)}{r.fum_from_registry && <Archive />}</td>
                      <td className="text-right">{st.age === null ? '-' : `${st.age} hr`}</td>
                      <td className="font-mono">{r.serial_no || '-'}</td>
                      <td>{typeMap.get(r.sku) || '-'}</td>
                      <td>{r.customer_id || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!applied && <p className="bg-soft px-4 py-8 text-center text-body">Isi satu atau beberapa filter lalu tekan Cari. Enter di kolom mana pun juga mencari.</p>}
    </div>
  );
}
