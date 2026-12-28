/* eslint-disable react-hooks/set-state-in-effect */
'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { useToast } from '@/components/ui/Toast';
import SuratJalanSheet, { type SjHeader, type SjOptions } from '@/components/tools/suratJalan/SuratJalanSheet';
import { fmtQty, loadSkuMaps } from '@/lib/sku';
import { todayLocal } from '@/lib/orders';
import {
  fetchDnUrls, fetchSjDispatch, fetchSjDns, fetchSjLines, fetchSjOrders, fmtHm, sjTotals, sortSjLines,
  type SjLine, type SjOrder, type SjSort,
} from '@/lib/suratJalan';
import type { SjDn } from '@/lib/tools/orderDn';
import { renderPdfPages } from '@/lib/tools/pdfPages';

const DEFAULTS_KEY = 'sj_defaults_v1';  // nilai yang jarang berubah: kota, penerima, nama pengirim
const OPTIONS_KEY = 'sj_options_v1';
const DN_ATTACH_KEY = 'sj_dn_attach_v1'; // lampirkan PDF DN saat cetak (default ya)
const headerKey = (k: string) => `sj_header_v1:${k}`;
const SHEET_PX = 718; // lebar kertas 190 mm pada 96 dpi

const read = <T,>(key: string): Partial<T> => {
  try { return JSON.parse(localStorage.getItem(key) || '{}') as Partial<T>; } catch { return {}; }
};
/** Draft header di localStorage. key = PO + RIT pemiliknya; draft lama belum punya. */
type Draft = Partial<SjHeader> & { key?: string };
// Versi lama bisa menyimpan isian PO lain di bawah PO ini. Tandanya: ETA bukan RIT order ini, atau nomor PO-nya tidak ada di isian.
const foreignDraft = (d: Draft, o: SjOrder, eta: string) =>
  Object.keys(d).length > 0 && d.key !== o.key
  && ((d.eta !== undefined && d.eta !== eta) || (d.poRef !== undefined && !d.poRef.includes(o.po)));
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
  // Order yang datanya sedang tampil. Cetak dan isian hanya aktif kalau sama dengan order yang dipilih.
  const [loadedKey, setLoadedKey] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [oldDraft, setOldDraft] = useState<Draft | null>(null); // draft tersimpan yang isinya milik PO lain
  const [header, setHeader] = useState<SjHeader>(EMPTY_HEADER);
  const [options, setOptions] = useState<SjOptions>({ showType: true, showQty: true, showTotals: true });
  const [onlyLoaded, setOnlyLoaded] = useState(false);
  const [sort, setSort] = useState<SjSort>('scan');

  // DN dari email order (tool Order Email): saran per PO + ETA, dicetak di header + PDF-nya dilampirkan
  const [dns, setDns] = useState<SjDn[]>([]);
  const [dnSel, setDnSel] = useState<Set<string>>(new Set());
  const [dnAttach, setDnAttach] = useState(true);
  const [dnPages, setDnPages] = useState<Record<string, string[] | 'loading' | 'error'>>({});

  const previewRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  // --- awal: tanggal hari ini, SKU Master, preferensi opsi ---
  useEffect(() => {
    setDate(todayLocal());
    setOptions(o => ({ ...o, ...read<SjOptions>(OPTIONS_KEY) }));
    try { setDnAttach(localStorage.getItem(DN_ATTACH_KEY) !== '0'); } catch { /* storage diblokir */ }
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
  useEffect(() => {
    // Data order sebelumnya dibuang dulu, supaya tidak pernah tampil / tercetak di order yang baru dipilih
    setLoadedKey(''); setLoadError(''); setOldDraft(null);
    setRawLines([]); setHeader(EMPTY_HEADER); setDns([]); setDnSel(new Set());
    setLoadingLines(false);
    if (!order || !skuReady) return;
    const o = order;
    let cancelled = false; // jawaban yang datang setelah order diganti diabaikan
    setLoadingLines(true);
    (async () => {
      try {
        const [lines, dispatch, dnList] = await Promise.all([
          fetchSjLines(o, weights, types), fetchSjDispatch(o),
          fetchSjDns(o).catch(err => { if (!cancelled) notify(`⚠️ Gagal load DN: ${err.message}`, 'warning'); return [] as SjDn[]; }), // DN opsional
        ]);
        if (cancelled) return;
        setRawLines(lines);
        setDns(dnList);
        setDnSel(new Set(dnList.filter(d => d.match).map(d => d.dn))); // saran: DN dengan ETA sama
        const eta = o.rit === '-' ? '' : fmtHm(o.rit); // selalu dari data order (arrival_time)
        const { key, ...draft } = read<Draft>(headerKey(o.key));
        const foreign = foreignDraft({ key, ...draft }, o, eta);
        const saved = foreign ? {} : draft;
        setOldDraft(foreign ? draft : null);
        setHeader({
          ...EMPTY_HEADER, ...read<SjHeader>(DEFAULTS_KEY),
          date: todayLocal(), poRef: o.po,
          ...saved,
          eta,
          vehicle: saved.vehicle || dispatch?.vehicle || '', // kendaraan dari sesi dispatch kalau belum diisi manual
        });
        setLoadedKey(o.key);
        if (lines.length === 0) notify('⚠️ PO / RIT ini belum punya data scan.', 'warning');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(msg);
        notify(`❌ Gagal load data scan: ${msg}`, 'error');
      } finally { if (!cancelled) setLoadingLines(false); }
    })();
    return () => { cancelled = true; };
  }, [order, skuReady, weights, types, notify, reload]);
  const loaded = !!order && loadedKey === order.key;

  // --- simpan header otomatis (per PO) + default lintas PO ---
  const saveHeader = (next: SjHeader) => {
    if (!order || !loaded) return;
    write(headerKey(order.key), { ...next, key: order.key });
    write(DEFAULTS_KEY, { city: next.city, toName: next.toName, toAddress: next.toAddress, senderName: next.senderName });
  };
  const setField = <K extends keyof SjHeader>(k: K, v: SjHeader[K]) => {
    if (!loaded) return;
    setHeader(prev => {
      const next = { ...prev, [k]: v };
      saveHeader(next);
      return next;
    });
  };
  const applyOldDraft = () => {
    const next = { ...header, ...oldDraft, eta: header.eta };
    setHeader(next); saveHeader(next); setOldDraft(null);
  };
  const setOption = (k: keyof SjOptions, v: boolean) => setOptions(prev => { const n = { ...prev, [k]: v }; write(OPTIONS_KEY, n); return n; });

  // --- DN: siapkan gambar halaman PDF untuk DN terpilih (sekali per DN), supaya tombol cetak langsung jalan ---
  const dnChosen = useMemo(() => dns.filter(d => dnSel.has(d.dn)), [dns, dnSel]);
  useEffect(() => {
    if (!dnAttach) return;
    const todo = dnChosen.filter(d => d.hasFile && dnPages[d.dn] === undefined).map(d => d.dn);
    if (!todo.length) return;
    setDnPages(p => ({ ...p, ...Object.fromEntries(todo.map(dn => [dn, 'loading' as const])) }));
    fetchDnUrls(todo)
      .then(files => Promise.all(todo.map(async dn => {
        const url = files.find(f => f.dn === dn)?.url;
        try {
          if (!url) throw new Error('PDF tidak ditemukan');
          const pages = await renderPdfPages(url);
          setDnPages(p => ({ ...p, [dn]: pages }));
        } catch (err) {
          console.error('Render DN', dn, err);
          setDnPages(p => ({ ...p, [dn]: 'error' }));
        }
      })))
      .catch(err => {
        notify(`❌ Gagal menyiapkan PDF DN: ${err.message}`, 'error');
        setDnPages(p => ({ ...p, ...Object.fromEntries(todo.map(dn => [dn, 'error' as const])) }));
      });
  }, [dnChosen, dnAttach, dnPages, notify]);
  const dnPreparing = dnAttach && dnChosen.some(d => d.hasFile && dnPages[d.dn] === 'loading');
  const toggleDn = (dn: string) => setDnSel(prev => { const n = new Set(prev); if (n.has(dn)) n.delete(dn); else n.add(dn); return n; });
  const retryDn = (dn: string) => setDnPages(p => { const n = { ...p }; delete n[dn]; return n; });
  const openDn = async (dn: string) => {
    const w = window.open('', '_blank'); // buka tab dulu (sinkron dengan klik) supaya tidak diblokir popup blocker
    try {
      const url = (await fetchDnUrls([dn]))[0]?.url;
      if (!url) throw new Error('PDF tidak ditemukan');
      if (w) w.location.href = url; else window.open(url, '_blank');
    } catch (err) {
      w?.close();
      notify(`❌ ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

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
                {!loaded ? (loadError ? 'Data belum dimuat.' : '⏳ Memuat scan...') : <>{rawLines.length} box ter-scan{notLoaded > 0 && <> · <span className="text-orange-700 font-semibold">{notLoaded} belum divalidasi loading</span></>}</>}
              </div>
            )}
          </section>

          {order && !loaded && loadError && (
            <section role="alert" className="rounded-lg border-2 border-red-600 bg-red-50 p-3 text-sm text-red-900">
              <p className="font-bold">Data {order.po} gagal dimuat: {loadError}</p>
              <button type="button" onClick={() => setReload(n => n + 1)} className="mt-2 min-h-11 rounded-lg bg-red-700 px-3 text-sm font-bold text-white">Coba lagi</button>
            </section>
          )}

          {order && loaded && (
            <>
              {oldDraft && (
                <section role="alert" className="rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-sm text-amber-950">
                  <p className="font-bold">Isian lama tidak dipakai karena milik order lain</p>
                  <p className="mt-1 text-xs">Tersimpan: PO {oldDraft.poRef || '-'}, ETA {oldDraft.eta || '-'}, kendaraan {oldDraft.vehicle || '-'}, seal {oldDraft.sealNo || '-'}. Isi ulang header di bawah, lalu cetak.</p>
                  <button type="button" onClick={applyOldDraft} className="mt-2 min-h-11 rounded-lg border border-amber-600 bg-white px-3 text-sm font-bold">Isian ini benar, pakai</button>
                </section>
              )}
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
                <h2 className="font-bold text-gray-900 mb-1">DN (dari email order)</h2>
                {dns.length === 0 ? (
                  <p className="text-xs text-gray-500">Belum ada DN untuk PO ini di tanggal {order.date}. DN masuk otomatis saat admin scan email order di tool Order Email.</p>
                ) : (
                  <ul className="space-y-1">
                    {dns.map(d => {
                      const st = dnPages[d.dn];
                      return (
                        <li key={d.dn} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-h-9">
                          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                            <input type="checkbox" className="accent-gray-900 w-4 h-4" checked={dnSel.has(d.dn)} onChange={() => toggleDn(d.dn)} /> {d.dn}
                          </label>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${d.match ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                            {d.match ? `ETA ${d.eta} ✓` : `ETA lain ${d.eta}`}
                          </span>
                          {d.hasFile
                            ? <button type="button" onClick={() => openDn(d.dn)} className="text-xs font-bold text-blue-700 underline">Lihat PDF</button>
                            : <span className="text-[11px] text-orange-700">PDF belum ada</span>}
                          {dnSel.has(d.dn) && dnAttach && st === 'loading' && <span className="text-[11px] text-gray-500">⏳ menyiapkan...</span>}
                          {dnSel.has(d.dn) && dnAttach && st === 'error' && <button type="button" onClick={() => retryDn(d.dn)} className="text-[11px] font-bold text-red-700 underline">gagal, ulangi</button>}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <label className={chk}>
                  <input type="checkbox" className="accent-gray-900 w-4 h-4" checked={dnAttach}
                    onChange={e => { setDnAttach(e.target.checked); try { localStorage.setItem(DN_ATTACH_KEY, e.target.checked ? '1' : '0'); } catch { /* abaikan */ } }} />
                  Lampirkan PDF DN terpilih saat cetak
                </label>
                <p className="text-[11px] text-gray-500">DN yang dicentang tampil di header surat jalan. ETA cocok = otomatis dicentang.</p>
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

              <button onClick={() => window.print()} disabled={!loaded || lines.length === 0 || loadingLines || dnPreparing}
                className="w-full min-h-12 rounded-lg bg-green-700 text-white font-bold disabled:opacity-50">
                {dnPreparing ? '⏳ Menyiapkan PDF DN...' : `🖨 Cetak / Simpan PDF${dnAttach && dnChosen.some(d => Array.isArray(dnPages[d.dn])) ? ' (+ DN)' : ''}`}
              </button>
              <p className="text-[11px] text-gray-500">
                {lines.length} baris · {totals.kg.toLocaleString('en-US')} kg · {fmtQty(totals.qty)} CT. Di dialog cetak pilih A4 portrait; untuk PDF pilih &quot;Save as PDF&quot;.
              </p>
            </>
          )}
        </div>

        {/* ============ PREVIEW KERTAS ============ */}
        <div ref={previewRef} className="min-w-0">
          {!order || !loaded ? (
            <div className="sj-no-print bg-white rounded-lg border border-dashed border-gray-300 p-10 text-center text-gray-500">
              {!order ? 'Pilih tanggal dan PO di panel kiri untuk membuat surat jalan.' : loadError ? 'Data gagal dimuat. Ketuk "Coba lagi".' : `Memuat ${order.po}...`}
            </div>
          ) : (
            <div className="sj-zoom" style={{ '--sj-zoom': zoom } as CSSProperties}>
              <div id="sj-print-root">
                <SuratJalanSheet header={header} options={options} lines={lines} dnNumbers={dnChosen.map(d => d.dn)} />
                {dnAttach && dnChosen.map(d => {
                  const pages = dnPages[d.dn];
                  return Array.isArray(pages) ? pages.map((src, i) => (
                    <div key={`${d.dn}-${i}`} className="sj-dn-page">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`DN ${d.dn} halaman ${i + 1}`} />
                    </div>
                  )) : null;
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
