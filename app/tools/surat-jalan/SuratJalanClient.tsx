/* eslint-disable react-hooks/set-state-in-effect */
'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Printer, TriangleAlert } from 'lucide-react';
import { LotStatus } from '@/components/scanner/ScanStage';
import { ACT_PRIMARY, FIELD, FIELD_LABEL, FIELD_LG } from '@/components/ui/styles';
import { StatusIcon } from '@/components/ui/status';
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

  const inp = `${FIELD} placeholder:font-normal placeholder:text-mute`;
  const lbl = FIELD_LABEL;
  const box = 'h-5 w-5 flex-none accent-[var(--ink)]';
  const chk = 'flex min-h-tap w-full items-center gap-2.5 text-body font-semibold cursor-pointer';
  const sec = 'border-t-[3px] border-ink pt-2';

  return (
    // text-sm di sini diwarisi kertas surat (tinggi baris): jangan diubah, hasil cetak ikut berubah
    <div className="w-full text-sm">
      {/* globals.css memakai @page A4 landscape (Kartu Stock). Di halaman ini dipaksa portrait; style ikut hilang saat pindah halaman. */}
      <style>{'@media print { @page { size: A4 portrait; margin: 10mm; } }'}</style>
      <div className="sj-no-print">{toast}</div>

      <div className="mx-auto max-w-7xl p-3 sm:p-4 grid gap-4 lg:gap-6 lg:grid-cols-[22rem_1fr] items-start">
        {/* ============ PANEL KONTROL ============ */}
        <div className="sj-no-print min-w-0 space-y-5 text-body lg:sticky lg:top-[calc(var(--app-header-h)_+_1rem)]">
          <section>
            <h1 className="mb-3 text-title font-extrabold tracking-tight sm:text-head">Surat Jalan</h1>
            <div className="mb-3 grid grid-cols-2 gap-3">
              <div><label htmlFor="sj-date" className={lbl}>Tanggal order</label><input id="sj-date" type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className={inp} /></div>
              <div><label htmlFor="sj-wh" className={lbl}>WHID</label>
                <select id="sj-wh" value={whFilter} onChange={e => { setWhFilter(e.target.value); setSelectedKey(''); }} className={inp}>
                  <option value="ALL">Semua</option>{whs.map(w => <option key={w} value={w}>{w}</option>)}
                </select></div>
            </div>
            <label htmlFor="sj-order" className={lbl}>PO + RIT (satu surat jalan per PO / RIT)</label>
            <select id="sj-order" value={selectedKey} onChange={e => setSelectedKey(e.target.value)} className={FIELD_LG} disabled={loadingOrders}>
              <option value="">{loadingOrders ? 'Memuat...' : visibleOrders.length === 0 ? 'Tidak ada order di tanggal ini' : 'Pilih PO'}</option>
              {visibleOrders.map(o => <option key={o.key} value={o.key}>{o.po} · RIT {o.rit}{o.blend ? ` · ${o.blend}` : ''}{whs.length > 1 ? ` · ${o.wh}` : ''}</option>)}
            </select>
            {order && (
              <p className="mt-2 flex flex-wrap items-center gap-x-3 text-note" role="status">
                {!loaded ? (loadError ? 'Data belum dimuat.' : 'Memuat scan...') : <><span><strong>{rawLines.length}</strong> box ter-scan</span>{notLoaded > 0 && <span className="inline-flex items-center gap-1 font-bold text-warn-ink"><TriangleAlert size={16} strokeWidth={2.5} aria-hidden />{notLoaded} belum divalidasi loading</span>}</>}
              </p>
            )}
          </section>

          {order && !loaded && loadError && (
            <section role="alert" className="border-2 border-bad p-3">
              <p className="flex gap-2.5 font-bold [overflow-wrap:anywhere]"><StatusIcon tone="error" size={24} className="text-bad-ink" /><span>Data {order.po} gagal dimuat: {loadError}</span></p>
              <button type="button" onClick={() => setReload(n => n + 1)} className={`${ACT_PRIMARY} mt-3`}>Coba lagi</button>
            </section>
          )}

          {order && loaded && (
            <>
              {oldDraft && (
                <section role="alert" className="bg-warn p-3 text-on-gold">
                  <p className="flex gap-2.5 font-extrabold"><StatusIcon tone="warning" size={24} />Isian lama tidak dipakai karena milik order lain</p>
                  <p className="mt-1.5 text-note font-medium [overflow-wrap:anywhere]">Tersimpan: PO {oldDraft.poRef || '-'}, ETA {oldDraft.eta || '-'}, kendaraan {oldDraft.vehicle || '-'}, seal {oldDraft.sealNo || '-'}. Isi ulang header di bawah, lalu cetak.</p>
                  <button type="button" onClick={applyOldDraft} className="mt-3 min-h-tap border-2 border-on-gold px-3 text-note font-extrabold">Isian ini benar, pakai</button>
                </section>
              )}
              <section className={sec}>
                <h2 className="mb-2 text-lead font-extrabold">Header (isi manual)</h2>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div><label htmlFor="sj-f1" className={lbl}>Kota</label><input id="sj-f1" value={header.city} onChange={e => setField('city', e.target.value)} className={inp} /></div>
                    <div><label htmlFor="sj-f2" className={lbl}>Tanggal surat</label><input id="sj-f2" type="date" value={header.date} onChange={e => setField('date', e.target.value)} className={inp} /></div>
                  </div>
                  <div><label htmlFor="sj-f3" className={lbl}>Kepada Yth (nama)</label><input id="sj-f3" value={header.toName} onChange={e => setField('toName', e.target.value)} placeholder="SFP-PT HANJAYA MANDALA SAMPOERNA" className={inp} /></div>
                  <div><label htmlFor="sj-f4" className={lbl}>Alamat / baris tambahan (opsional)</label><textarea id="sj-f4" rows={2} value={header.toAddress} onChange={e => setField('toAddress', e.target.value)} className={inp} /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label htmlFor="sj-f5" className={lbl}>PO (tampil di surat)</label><input id="sj-f5" value={header.poRef} onChange={e => setField('poRef', e.target.value)} className={inp} /></div>
                    <div><label htmlFor="sj-f6" className={lbl}>SO</label><input id="sj-f6" value={header.soNo} onChange={e => setField('soNo', e.target.value)} placeholder="SA000326..." className={inp} /></div>
                    <div><label htmlFor="sj-f7" className={lbl}>No Kendaraan</label><input id="sj-f7" value={header.vehicle} onChange={e => setField('vehicle', e.target.value)} placeholder="B 1234 XYZ" className={inp} /></div>
                    <div><label htmlFor="sj-f8" className={lbl}>Seal No</label><input id="sj-f8" value={header.sealNo} onChange={e => setField('sealNo', e.target.value)} className={inp} /></div>
                  </div>
                  <div><label htmlFor="sj-f9" className={lbl}>Note</label><textarea id="sj-f9" rows={2} value={header.note} onChange={e => setField('note', e.target.value)} className={inp} /></div>
                  <details>
                    <summary className="min-h-tap cursor-pointer content-center text-note font-bold underline underline-offset-4">Nama penanda tangan (opsional)</summary>
                    <div className="mt-1 grid grid-cols-1 gap-3">
                      <div><label htmlFor="sj-f10" className={lbl}>Driver</label><input id="sj-f10" value={header.driverName} onChange={e => setField('driverName', e.target.value)} className={inp} /></div>
                      <div><label htmlFor="sj-f11" className={lbl}>Penerima</label><input id="sj-f11" value={header.receiverName} onChange={e => setField('receiverName', e.target.value)} className={inp} /></div>
                      <div><label htmlFor="sj-f12" className={lbl}>Hormat Kami</label><input id="sj-f12" value={header.senderName} onChange={e => setField('senderName', e.target.value)} className={inp} /></div>
                    </div>
                  </details>
                </div>
                <p className="mt-2 text-note text-mute">Isian tersimpan otomatis di perangkat ini per PO / RIT. Kota, penerima dan nama pengirim diingat untuk surat berikutnya.</p>
              </section>

              <section className={sec}>
                <h2 className="mb-2 text-lead font-extrabold">DN (dari email order)</h2>
                {dns.length === 0 ? (
                  <p className="text-note text-mute">Belum ada DN untuk PO ini di tanggal {order.date}. DN masuk otomatis saat admin scan email order di tool Order Email.</p>
                ) : (
                  <ul>
                    {dns.map(d => {
                      const st = dnPages[d.dn];
                      return (
                        <li key={d.dn} className="flex flex-wrap items-center gap-x-3 border-b border-line text-note">
                          <label className="inline-flex min-h-tap cursor-pointer items-center gap-2.5 text-body font-bold">
                            <input type="checkbox" className={box} checked={dnSel.has(d.dn)} onChange={() => toggleDn(d.dn)} /> {d.dn}
                          </label>
                          <LotStatus tone={d.match ? 'done' : 'open'}>{d.match ? `ETA ${d.eta}` : `ETA lain ${d.eta}`}</LotStatus>
                          {d.hasFile
                            ? <button type="button" onClick={() => openDn(d.dn)} className="min-h-tap font-bold underline underline-offset-4">Lihat PDF</button>
                            : <span className="font-bold text-warn-ink">PDF belum ada</span>}
                          {dnSel.has(d.dn) && dnAttach && st === 'loading' && <span className="text-mute">menyiapkan...</span>}
                          {dnSel.has(d.dn) && dnAttach && st === 'error' && <button type="button" onClick={() => retryDn(d.dn)} className="min-h-tap font-bold text-bad-ink underline underline-offset-4">gagal, ulangi</button>}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <label className={chk}>
                  <input type="checkbox" className={box} checked={dnAttach}
                    onChange={e => { setDnAttach(e.target.checked); try { localStorage.setItem(DN_ATTACH_KEY, e.target.checked ? '1' : '0'); } catch { /* abaikan */ } }} />
                  Lampirkan PDF DN terpilih saat cetak
                </label>
                <p className="text-note text-mute">DN yang dicentang tampil di header surat jalan. ETA cocok = otomatis dicentang.</p>
              </section>

              <section className={sec}>
                <h2 className="mb-2 text-lead font-extrabold">Tampilan</h2>
                <label className={chk}><input type="checkbox" className={box} checked={options.showType} onChange={e => setOption('showType', e.target.checked)} /> Kolom Type Material</label>
                <label className={chk}><input type="checkbox" className={box} checked={options.showQty} onChange={e => setOption('showQty', e.target.checked)} /> Kolom Qty (CT = net scan ÷ net SKU Master)</label>
                <label className={chk}><input type="checkbox" className={box} checked={options.showTotals} onChange={e => setOption('showTotals', e.target.checked)} /> Baris Total</label>
                <label className={chk}><input type="checkbox" className={box} checked={onlyLoaded} onChange={e => setOnlyLoaded(e.target.checked)} /> Hanya box yang sudah divalidasi loading</label>
                <div className="mt-1">
                  <label htmlFor="sj-sort" className={lbl}>Urutan baris</label>
                  <select id="sj-sort" value={sort} onChange={e => setSort(e.target.value as SjSort)} className={inp}>
                    <option value="scan">Urutan scan</option><option value="sku">SKU lalu Case No</option>
                  </select>
                </div>
              </section>

              {/* Menempel di bawah layar selama panel isian terlihat */}
              <div className="sticky bottom-0 z-20 -mx-3 border-t border-line bg-page p-3 sm:-mx-4 sm:px-4 lg:mx-0 lg:px-0">
                <button type="button" onClick={() => window.print()} disabled={!loaded || lines.length === 0 || loadingLines || dnPreparing} className={ACT_PRIMARY}>
                  <Printer size={22} aria-hidden />
                  {dnPreparing ? 'Menyiapkan PDF DN...' : `Cetak / Simpan PDF${dnAttach && dnChosen.some(d => Array.isArray(dnPages[d.dn])) ? ' (+ DN)' : ''}`}
                </button>
                <p className="mt-1.5 text-note tabular-nums">{lines.length} baris · {totals.kg.toLocaleString('en-US')} kg · {fmtQty(totals.qty)} CT</p>
              </div>
              <p className="!mt-2 text-note text-mute">Di dialog cetak pilih A4 portrait; untuk PDF pilih &quot;Save as PDF&quot;.</p>
            </>
          )}
        </div>

        {/* ============ PREVIEW KERTAS ============ */}
        <div ref={previewRef} className="min-w-0">
          {!order || !loaded ? (
            <div className="sj-no-print bg-soft px-6 py-12 text-center text-body font-semibold">
              {!order ? 'Pilih tanggal dan PO untuk membuat surat jalan.' : loadError ? 'Data gagal dimuat. Ketuk "Coba lagi".' : `Memuat ${order.po}...`}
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
