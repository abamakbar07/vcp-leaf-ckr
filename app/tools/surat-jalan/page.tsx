/* eslint-disable react-hooks/set-state-in-effect */
'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { useToast } from '@/components/ui/Toast';
import SuratJalanSheet, { type SjHeader, type SjOptions } from '@/components/tools/suratJalan/SuratJalanSheet';
import { fmtQty, loadSkuMaps } from '@/lib/sku';
import { todayLocal } from '@/lib/orders';
import {
  fetchSjDispatch, fetchSjLines, fetchSjOrders, fmtHm, sjTotals, sortSjLines,
  type SjLine, type SjOrder, type SjSort,
} from '@/lib/suratJalan';

const DEFAULTS_KEY = 'sj_defaults_v1';  // nilai yang jarang berubah: kota, penerima, nama pengirim
const OPTIONS_KEY = 'sj_options_v1';
const headerKey = (k: string) => `sj_header_v1:${k}`;
const SHEET_PX = 718; // lebar kertas 190 mm pada 96 dpi

const read = <T,>(key: string): Partial<T> => {
  try { return JSON.parse(localStorage.getItem(key) || '{}') as Partial<T>; } catch { return {}; }
};
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage penuh / diblokir */ } };

const EMPTY_HEADER: SjHeader = {
  city: 'Cikarang', date: '', toName: '', toAddress: '', poRef: '', eta: '', soNo: '', vehicle: '', sealNo: '', note: '',
  driverName: '', receiverName: '', senderName: '',
};

export default function SuratJalanPage() {
  const { notify, toast } = useToast();

  const [date, setDate] = useState('');
  const [orders, setOrders] = useState<SjOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [whFilter, setWhFilter] = useState('ALL');
  const [selectedKey, setSelectedKey] = useState('');
  const [weights, setWeights] = useState<Map<string, number>>(new Map());
  const [types, setTypes] = useState<Map<string, string>>(new Map());
  const [skuReady, setSkuReady] = useState(false);

  const [rawLines, setRawLines] = useState<SjLine[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);
  const [header, setHeader] = useState<SjHeader>(EMPTY_HEADER);
  const [options, setOptions] = useState<SjOptions>({ showType: true, showQty: true, showTotals: true });
  const [onlyLoaded, setOnlyLoaded] = useState(false);
  const [sort, setSort] = useState<SjSort>('scan');

  const previewRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  // --- awal: tanggal hari ini, SKU Master, preferensi opsi ---
  useEffect(() => {
    setDate(todayLocal());
    setOptions(o => ({ ...o, ...read<SjOptions>(OPTIONS_KEY) }));
    loadSkuMaps()
      .then(m => { setWeights(m.weights); setTypes(m.types); })
      .catch(err => notify(`❌ Gagal load SKU Master: ${err.message}`, 'error'))
      .finally(() => setSkuReady(true));
  }, [notify]);

  // --- daftar PO untuk tanggal terpilih ---
  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    setLoadingOrders(true);
    setSelectedKey('');
    fetchSjOrders(date)
      .then(list => { if (!cancelled) setOrders(list); })
      .catch(err => { if (!cancelled) notify(`❌ Gagal load order: ${err.message}`, 'error'); })
      .finally(() => { if (!cancelled) setLoadingOrders(false); });
    return () => { cancelled = true; };
  }, [date, notify]);

  const whs = useMemo(() => Array.from(new Set(orders.map(o => o.wh))), [orders]);
  const visibleOrders = useMemo(() => orders.filter(o => whFilter === 'ALL' || o.wh === whFilter), [orders, whFilter]);
  const order = useMemo(() => orders.find(o => o.key === selectedKey) ?? null, [orders, selectedKey]);

  // --- pilih PO: tarik scan + kendaraan, isi header (nilai tersimpan menang atas default) ---
  const loadOrder = useCallback(async (o: SjOrder) => {
    setLoadingLines(true);
    try {
      const [lines, dispatch] = await Promise.all([fetchSjLines(o, weights, types), fetchSjDispatch(o)]);
      setRawLines(lines);
      const defaults = read<SjHeader>(DEFAULTS_KEY);
      const saved = read<SjHeader>(headerKey(o.key));
      setHeader({
        ...EMPTY_HEADER, ...defaults,
        date: todayLocal(), poRef: o.po,
        ...saved,
        eta: o.rit === '-' ? '' : fmtHm(o.rit), // selalu dari data order (arrival_time)
        vehicle: saved.vehicle || dispatch?.vehicle || '', // kendaraan dari sesi dispatch kalau belum diisi manual
      });
      if (lines.length === 0) notify('⚠️ PO / RIT ini belum punya data scan.', 'warning');
    } catch (err) {
      notify(`❌ Gagal load data scan: ${err instanceof Error ? err.message : String(err)}`, 'error');
      setRawLines([]);
    } finally { setLoadingLines(false); }
  }, [weights, types, notify]);

  useEffect(() => {
    if (order && skuReady) loadOrder(order);
    else { setRawLines([]); setHeader(EMPTY_HEADER); }
  }, [order, skuReady, loadOrder]);

  // --- simpan header otomatis (per PO) + default lintas PO ---
  const setField = <K extends keyof SjHeader>(k: K, v: SjHeader[K]) => {
    setHeader(prev => {
      const next = { ...prev, [k]: v };
      if (order) {
        write(headerKey(order.key), next);
        write(DEFAULTS_KEY, { city: next.city, toName: next.toName, toAddress: next.toAddress, senderName: next.senderName });
      }
      return next;
    });
  };
  const setOption = (k: keyof SjOptions, v: boolean) => setOptions(prev => { const n = { ...prev, [k]: v }; write(OPTIONS_KEY, n); return n; });

  const lines = useMemo(() => sortSjLines(rawLines.filter(l => !onlyLoaded || l.loaded), sort), [rawLines, onlyLoaded, sort]);
  const totals = useMemo(() => sjTotals(lines), [lines]);
  const notLoaded = rawLines.filter(l => !l.loaded).length;

  // --- skala preview supaya muat di layar HP ---
  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, Math.max(0.3, (el.clientWidth - 4) / SHEET_PX)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const inp = FIELD;
  const lbl = FIELD_LABEL;
  const chk = 'inline-flex items-center gap-2 min-h-10 text-sm font-semibold cursor-pointer';

  return (
    <div className="w-full text-sm">
      {/* globals.css memakai @page A4 landscape (Kartu Stock). Di halaman ini dipaksa portrait; style ikut hilang saat pindah halaman. */}
      <style>{'@media print { @page { size: A4 portrait; margin: 10mm; } }'}</style>
      <div className="sj-no-print">{toast}</div>

      <div className="mx-auto max-w-7xl p-3 sm:p-4 grid gap-4 lg:grid-cols-[22rem_1fr] items-start">
        {/* ============ PANEL KONTROL ============ */}
        <div className="sj-no-print space-y-3 lg:sticky lg:top-[calc(var(--app-header-h)_+_1rem)]">
          <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-3">
            <h1 className="font-bold text-base text-gray-900 mb-2">Surat Jalan</h1>
            <div className="grid grid-cols-2 gap-2 mb-2">
              <div><label className={lbl}>Tanggal order</label><input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={inp} /></div>
              <div><label className={lbl}>WHID</label>
                <select value={whFilter} onChange={e => { setWhFilter(e.target.value); setSelectedKey(''); }} className={inp}>
                  <option value="ALL">Semua</option>{whs.map(w => <option key={w} value={w}>{w}</option>)}
                </select></div>
            </div>
            <label className={lbl}>PO + RIT (satu surat jalan per PO / RIT)</label>
            <select value={selectedKey} onChange={e => setSelectedKey(e.target.value)} className={inp} disabled={loadingOrders}>
              <option value="">{loadingOrders ? 'Memuat...' : visibleOrders.length === 0 ? 'Tidak ada order di tanggal ini' : '-- Pilih PO --'}</option>
              {visibleOrders.map(o => <option key={o.key} value={o.key}>{o.po} · RIT {o.rit}{o.blend ? ` · ${o.blend}` : ''}{whs.length > 1 ? ` · ${o.wh}` : ''}</option>)}
            </select>
            {order && (
              <div className="mt-2 text-xs text-gray-500">
                {loadingLines ? '⏳ Memuat scan...' : <>{rawLines.length} box ter-scan{notLoaded > 0 && <> · <span className="text-orange-700 font-semibold">{notLoaded} belum divalidasi loading</span></>}</>}
              </div>
            )}
          </section>

          {order && (
            <>
              <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-3">
                <h2 className="font-bold text-gray-900 mb-2">Header (isi manual)</h2>
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className={lbl}>Kota</label><input value={header.city} onChange={e => setField('city', e.target.value)} className={inp} /></div>
                    <div><label className={lbl}>Tanggal surat</label><input type="date" value={header.date} onChange={e => setField('date', e.target.value)} className={inp} /></div>
                  </div>
                  <div><label className={lbl}>Kepada Yth (nama)</label><input value={header.toName} onChange={e => setField('toName', e.target.value)} placeholder="SFP-PT HANJAYA MANDALA SAMPOERNA" className={inp} /></div>
                  <div><label className={lbl}>Alamat / baris tambahan (opsional)</label><textarea rows={2} value={header.toAddress} onChange={e => setField('toAddress', e.target.value)} className={inp} /></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className={lbl}>PO (tampil di surat)</label><input value={header.poRef} onChange={e => setField('poRef', e.target.value)} className={inp} /></div>
                    <div><label className={lbl}>SO</label><input value={header.soNo} onChange={e => setField('soNo', e.target.value)} placeholder="SA000326..." className={inp} /></div>
                    <div><label className={lbl}>No Kendaraan</label><input value={header.vehicle} onChange={e => setField('vehicle', e.target.value)} placeholder="B 1234 XYZ" className={inp} /></div>
                    <div><label className={lbl}>Seal No</label><input value={header.sealNo} onChange={e => setField('sealNo', e.target.value)} className={inp} /></div>
                  </div>
                  <div><label className={lbl}>Note</label><textarea rows={2} value={header.note} onChange={e => setField('note', e.target.value)} className={inp} /></div>
                  <details>
                    <summary className="text-xs font-bold text-gray-600 cursor-pointer min-h-8 flex items-center">Nama penanda tangan (opsional)</summary>
                    <div className="grid grid-cols-1 gap-2 mt-1">
                      <div><label className={lbl}>Driver</label><input value={header.driverName} onChange={e => setField('driverName', e.target.value)} className={inp} /></div>
                      <div><label className={lbl}>Penerima</label><input value={header.receiverName} onChange={e => setField('receiverName', e.target.value)} className={inp} /></div>
                      <div><label className={lbl}>Hormat Kami</label><input value={header.senderName} onChange={e => setField('senderName', e.target.value)} className={inp} /></div>
                    </div>
                  </details>
                </div>
                <p className="text-[11px] text-gray-500 mt-2">Isian tersimpan otomatis di perangkat ini per PO / RIT. Kota, penerima dan nama pengirim diingat untuk surat berikutnya.</p>
              </section>

              <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-3">
                <h2 className="font-bold text-gray-900 mb-1">Tampilan</h2>
                <label className={chk}><input type="checkbox" className="accent-gray-900 w-4 h-4" checked={options.showType} onChange={e => setOption('showType', e.target.checked)} /> Kolom Type Material</label><br />
                <label className={chk}><input type="checkbox" className="accent-gray-900 w-4 h-4" checked={options.showQty} onChange={e => setOption('showQty', e.target.checked)} /> Kolom Qty (CT = net scan ÷ net SKU Master)</label><br />
                <label className={chk}><input type="checkbox" className="accent-gray-900 w-4 h-4" checked={options.showTotals} onChange={e => setOption('showTotals', e.target.checked)} /> Baris Total</label><br />
                <label className={chk}><input type="checkbox" className="accent-gray-900 w-4 h-4" checked={onlyLoaded} onChange={e => setOnlyLoaded(e.target.checked)} /> Hanya box yang sudah divalidasi loading</label>
                <div className="mt-1">
                  <label className={lbl}>Urutan baris</label>
                  <select value={sort} onChange={e => setSort(e.target.value as SjSort)} className={inp}>
                    <option value="scan">Urutan scan</option><option value="sku">SKU lalu Case No</option>
                  </select>
                </div>
              </section>

              <button onClick={() => window.print()} disabled={lines.length === 0 || loadingLines}
                className="w-full min-h-12 rounded-lg bg-green-700 text-white font-bold disabled:opacity-50">
                🖨 Cetak / Simpan PDF
              </button>
              <p className="text-[11px] text-gray-500">
                {lines.length} baris · {totals.kg.toLocaleString('en-US')} kg · {fmtQty(totals.qty)} CT. Di dialog cetak pilih A4 portrait; untuk PDF pilih &quot;Save as PDF&quot;.
              </p>
            </>
          )}
        </div>

        {/* ============ PREVIEW KERTAS ============ */}
        <div ref={previewRef} className="min-w-0">
          {!order ? (
            <div className="sj-no-print bg-white rounded-lg border border-dashed border-gray-300 p-10 text-center text-gray-500">
              Pilih tanggal dan PO di panel kiri untuk membuat surat jalan.
            </div>
          ) : (
            <div className="sj-zoom" style={{ '--sj-zoom': zoom } as CSSProperties}>
              <div id="sj-print-root">
                <SuratJalanSheet header={header} options={options} lines={lines} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
