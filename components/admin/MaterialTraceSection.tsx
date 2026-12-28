'use client';
// Tracing material (SKU / Serial Number): di dokumen inbound (ASN) mana diterima, picking kapan, scan order (PO/RIT) mana,
// sudah masuk truk atau belum, serta lokasi WH & status fumigasi menurut Inventory Balance terbaru.
import { Fragment, useMemo, useState } from 'react';
import { ChevronRight, Download, Search } from 'lucide-react';
import type { ToastType } from '@/components/ui/Toast';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { Flag, Notice, ROW, Section, TABLE, TABLE_BOX, THEAD, type Tone } from './ui';
import { writeWorkbook } from '@/lib/excel';
import {
  FUM_LABEL, STAGE_LABEL, TRACE_MAX_SERIALS, TRACE_MAX_SKUS, parseTraceQuery,
  type TraceFumStatus, type TraceItem, type TraceMode, type TraceResult, type TraceStage,
} from '@/lib/materialTrace';

const fmtDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '-');
const fmtTs = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'short' }) : '-');
const fmtRit = (t: string | null | undefined) => (t ? t.slice(0, 5) : '-');
const nf = (v: number) => (+v.toFixed(2)).toLocaleString('id-ID');

const FUM_TONE: Record<TraceFumStatus, Tone> = { OK: 'success', EXPIRED: 'error', UNKNOWN: 'warning', NOT_IN_IB: 'neutral' };
const STAGES: TraceStage[] = ['LOADED', 'OUTBOUND', 'PICKING', 'INBOUND', 'IB_ONLY'];

const locOf = (it: TraceItem) => {
  const locs = Array.from(new Set(it.ib.map(r => [r.warehouse, r.location || r.zone].filter(Boolean).join(' · ')).filter(Boolean)));
  return locs.length ? locs.join(', ') : '-';
};
const lastOf = <T,>(arr: T[]): T | undefined => arr[arr.length - 1];

export default function MaterialTraceSection({ notify }: { notify: (msg: string, type?: ToastType) => void }) {
  const [mode, setMode] = useState<TraceMode>('serial');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<TraceResult | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [stage, setStage] = useState<TraceStage | ''>('');
  const [fum, setFum] = useState<TraceFumStatus | ''>('');

  const tokens = useMemo(() => parseTraceQuery(input), [input]);
  const max = mode === 'sku' ? TRACE_MAX_SKUS : TRACE_MAX_SERIALS;

  const search = async () => {
    if (tokens.length === 0) return notify('⚠️ Isi serial number atau SKU dulu.', 'warning');
    if (tokens.length > max) return notify(`⚠️ Maksimal ${max} ${mode === 'sku' ? 'SKU' : 'serial number'} per pencarian.`, 'warning');
    setLoading(true); setOpen(null);
    try {
      const r = await fetch(`/api/admin/trace?${new URLSearchParams({ mode, q: tokens.join(',') })}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setRes(j as TraceResult);
      if ((j as TraceResult).truncated) notify('⚠️ Data sangat banyak: hasil dibatasi. Persempit pencarian.', 'warning');
    } catch (e) {
      notify(`❌ Gagal tracing: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setLoading(false); }
  };

  const items = useMemo(() => (res?.items || []).filter(it => (!stage || it.stage === stage) && (!fum || it.fum.status === fum)), [res, stage, fum]);
  const stageCount = useMemo(() => {
    const m = new Map<TraceStage, number>();
    (res?.items || []).forEach(it => m.set(it.stage, (m.get(it.stage) || 0) + 1));
    return m;
  }, [res]);

  const exportExcel = async () => {
    if (!res) return;
    const rows = items.map(it => {
      const inb = lastOf(it.inbound); const pk = lastOf(it.picking); const ob = lastOf(it.outbound);
      return {
        SKU: it.sku || '', 'Serial Number': it.serial, 'Net Wt (Kg)': it.netKg ?? '', Posisi: STAGE_LABEL[it.stage],
        'Dokumen Inbound': inb?.doc || '', 'Tgl Dokumen': inb?.docDate || '', 'Scan Inbound': fmtTs(inb?.scannedAt), 'Receive WMS': inb?.receivedAt ? fmtTs(inb.receivedAt) : '',
        'Picking WH': pk?.wh || '', 'Picking Tgl Order': pk?.orderDate || '', 'Picking Scan': pk ? fmtTs(pk.scannedAt) : '', 'Fumigasi saat Picking': pk?.fumStatus || '',
        PO: ob?.po || '', RIT: ob ? fmtRit(ob.rit) : '', 'Tgl Kirim': ob?.arrivalDate || '', 'Scan Order': ob ? fmtTs(ob.scannedAt) : '',
        'Masuk Truk': ob ? (ob.loaded ? fmtTs(ob.loadedAt) : 'Belum') : '', 'Fumigasi saat Scan Order': ob?.fumStatus || '',
        'Berat Aktual Timbang (Kg)': ob?.actualKg ?? '', 'Berat Aktual Net (Kg)': ob?.actualNetKg ?? '', 'Status Timbang': ob?.weighStatus || '',
        'Jumlah Scan Order': it.outbound.length,
        'Lokasi IB': locOf(it), 'Tgl Fumigasi (IB)': it.fum.date || '', 'Umur Fumigasi (hr)': it.fum.ageDays ?? '',
        [`Status Fumigasi (per ${res.today})`]: FUM_LABEL[it.fum.status],
      };
    });
    const sheets: { name: string; rows: Record<string, unknown>[] }[] = [{ name: 'Tracing', rows }];
    if (res.skus.length) sheets.push({ name: 'Ringkasan SKU', rows: res.skus.map(k => ({
      SKU: k.sku, Deskripsi: k.desc || '', 'Baris IB': k.ibRows, 'Qty FM': k.qtyFm, 'Qty Tersedia': k.availed,
      'Tersedia Fumigasi OK': k.eligible, 'Tersedia Lewat Batas': k.expired, 'Tersedia Tanpa Tgl': k.noDate, Lokasi: k.locations.join(', '),
      'Box Inbound': k.inboundBoxes, 'Box Picking (scan)': k.pickingBoxes, 'Picking Manual (CT)': k.manualCt, 'Box Scan Order': k.outboundBoxes, 'Box Masuk Truk': k.loadedBoxes,
    })) });
    if (res.manual.length) sheets.push({ name: 'Picking Manual', rows: res.manual.map(m => ({
      SKU: m.sku, WH: m.wh || '', 'Tgl Order': m.orderDate || '', 'Qty (CT)': m.qtyCt, 'Flag Fumigasi': m.fumFlag || '', 'CT Valid IB': m.eligibleCt ?? '', Oleh: m.updatedBy || '',
    })) });
    await writeWorkbook(sheets, `Tracing_Material_${res.today}.xlsx`);
  };

  return (
    <Section title="Tracing Material" note="Riwayat inbound, picking, scan order dan muat truk per box, plus lokasi dan status fumigasi dari Inventory Balance terbaru.">
      <SegmentedTabs className="mb-3" size="lg" ariaLabel="Mode pencarian" value={mode} onChange={setMode}
        items={[{ key: 'serial', label: 'Serial Number' }, { key: 'sku', label: 'SKU' }]} />
      <label className={FIELD_LABEL} htmlFor="trace-q">
        {mode === 'serial' ? `Serial Number (boleh beberapa, pisahkan spasi/koma/baris baru, maks ${TRACE_MAX_SERIALS})` : `SKU / LOT (boleh beberapa, maks ${TRACE_MAX_SKUS})`}
      </label>
      <textarea id="trace-q" rows={2} value={input} onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); search(); } }}
        placeholder={mode === 'serial' ? 'Scan / tempel serial number...' : 'LQ92 LB8333 ...'}
        className={`${FIELD} font-mono`} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={search} disabled={loading} className={`${BTN_PRIMARY} max-sm:w-full`}><Search size={16} aria-hidden /> {loading ? 'Mencari...' : 'Trace'}</button>
        {res && <button type="button" onClick={exportExcel} disabled={items.length === 0 && res.skus.length === 0} className={BTN_SECONDARY}><Download size={16} aria-hidden /> Unduh Excel</button>}
        {res && <button type="button" onClick={() => { setRes(null); setInput(''); }} className={BTN_SECONDARY}>Reset</button>}
        <span className="text-note text-mute">{tokens.length} {mode === 'serial' ? 'serial' : 'SKU'}<span className="max-lg:hidden"> · Enter untuk cari, Shift+Enter baris baru</span></span>
      </div>

      {res && (
        <div className="mt-4">
          <div className="mb-2 text-note text-mute">
            IB per <strong className="text-ink">{fmtDate(res.ib.asOf)}</strong>{res.ib.sourceFile ? ` (${res.ib.sourceFile})` : ''} · umur fumigasi dihitung s/d hari ini <strong>{fmtDate(res.today)}</strong>, batas <strong>{res.fumLimit} hari</strong>.
            {!res.ib.asOf && <span className="font-bold text-bad-ink"> IB belum di-upload: lokasi & status fumigasi tidak tersedia.</span>}
          </div>
          {res.notFound.length > 0 && (
            <Notice tone="warning" className="mb-3">Tidak ditemukan di scan maupun IB: <strong className="font-mono break-all">{res.notFound.join(', ')}</strong></Notice>
          )}
          {res.truncated && <Notice tone="error" className="mb-3">Hasil dibatasi karena data terlalu banyak; angka ringkasan bisa kurang dari sebenarnya.</Notice>}

          {res.skus.length > 0 && (
            <div className={`${TABLE_BOX} mb-4`}>
              <table className={TABLE}>
                <thead className={THEAD}><tr>
                  <th>SKU</th><th className="!text-right">IB tersedia</th><th className="!text-right">Fum OK</th>
                  <th className="!text-right">Lewat batas</th><th className="!text-right">Tanpa tgl</th><th>Lokasi IB</th>
                  <th className="!text-right">Inbound</th><th className="!text-right">Picking scan</th><th className="!text-right">Picking manual</th>
                  <th className="!text-right">Scan order</th><th className="!text-right">Masuk truk</th>
                </tr></thead>
                <tbody>
                  {res.skus.map(k => (
                    <tr key={k.sku} className={ROW}>
                      <td className="font-bold">{k.sku}{k.desc && <span className="block font-normal text-mute">{k.desc}</span>}</td>
                      <td className="text-right tabular-nums font-bold">{nf(k.availed)}</td>
                      <td className="text-right tabular-nums font-bold text-ok-ink">{nf(k.eligible)}</td>
                      <td className="text-right tabular-nums font-bold text-bad-ink">{nf(k.expired)}</td>
                      <td className="text-right tabular-nums font-bold text-warn-ink">{nf(k.noDate)}</td>
                      <td className="max-w-[16rem] truncate" title={k.locations.join(', ')}>{k.locations.length ? `${k.locations.slice(0, 4).join(', ')}${k.locations.length > 4 ? ` +${k.locations.length - 4}` : ''}` : '-'}</td>
                      <td className="text-right tabular-nums">{k.inboundBoxes} box</td>
                      <td className="text-right tabular-nums">{k.pickingBoxes} box</td>
                      <td className="text-right tabular-nums">{k.manualCt ? `${nf(k.manualCt)} CT` : '-'}</td>
                      <td className="text-right tabular-nums">{k.outboundBoxes} box</td>
                      <td className="text-right tabular-nums">{k.loadedBoxes} box</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {res.items.length > 0 && (
            <div className="mb-2 grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
              <div className="min-w-0">
                <label className={FIELD_LABEL} htmlFor="trace-stage">Posisi</label>
                <select id="trace-stage" value={stage} onChange={e => setStage(e.target.value as TraceStage | '')} className={FIELD}>
                  <option value="">Semua ({res.items.length})</option>
                  {STAGES.filter(s => stageCount.get(s)).map(s => <option key={s} value={s}>{STAGE_LABEL[s]} ({stageCount.get(s)})</option>)}
                </select>
              </div>
              <div className="min-w-0">
                <label className={FIELD_LABEL} htmlFor="trace-fum">Status fumigasi</label>
                <select id="trace-fum" value={fum} onChange={e => setFum(e.target.value as TraceFumStatus | '')} className={FIELD}>
                  <option value="">Semua</option>
                  {(Object.keys(FUM_LABEL) as TraceFumStatus[]).map(f => <option key={f} value={f}>{FUM_LABEL[f]}</option>)}
                </select>
              </div>
              <span className="col-span-2 pb-1 text-note text-mute sm:pb-3">{items.length} serial ditampilkan · klik baris untuk detail</span>
            </div>
          )}

          {res.items.length > 0 && (
            <div className={`${TABLE_BOX} max-h-[65vh]`}>
              <table className={TABLE}>
                <thead className={THEAD}><tr>
                  <th>SKU</th><th>Serial Number</th><th>Posisi</th>
                  <th>Inbound (dokumen)</th><th>Picking</th><th>Order (PO · RIT)</th>
                  <th>Lokasi IB</th><th>Tgl fumigasi</th><th className="!text-right">Umur</th><th>Fumigasi</th>
                </tr></thead>
                <tbody>
                  {items.map(it => {
                    const inb = lastOf(it.inbound); const pk = lastOf(it.picking); const ob = lastOf(it.outbound);
                    const isOpen = open === it.serial;
                    return (
                      <Fragment key={it.serial}>
                        <tr className={`cursor-pointer ${ROW} hover:bg-soft ${isOpen ? 'bg-soft' : ''}`} onClick={() => setOpen(isOpen ? null : it.serial)}>
                          <td className="font-bold">{it.sku || '-'}</td>
                          <td>
                            <button type="button" aria-expanded={isOpen} className="inline-flex min-h-tap items-center gap-1 font-mono lg:min-h-7">
                              <ChevronRight size={16} strokeWidth={3} aria-hidden className={`shrink-0 ${isOpen ? 'rotate-90' : ''}`} />{it.serial}
                            </button>
                          </td>
                          <td>{it.stage === 'LOADED' ? <Flag tone="success">{STAGE_LABEL[it.stage]}</Flag> : <span className="font-bold">{STAGE_LABEL[it.stage]}</span>}</td>
                          <td>{inb ? <>{inb.doc}<span className="text-mute"> · {fmtDate(inb.docDate)}</span></> : '-'}{it.inbound.length > 1 && <span className="ml-1 text-warn-ink">×{it.inbound.length}</span>}</td>
                          <td>{pk ? <>{pk.wh} · {fmtDate(pk.orderDate)}</> : '-'}{it.picking.length > 1 && <span className="ml-1 text-warn-ink">×{it.picking.length}</span>}</td>
                          <td>{ob ? <>{ob.po} · {fmtRit(ob.rit)}{ob.arrivalDate && <span className="text-mute"> · {fmtDate(ob.arrivalDate)}</span>}</> : '-'}{it.outbound.length > 1 && <span className="ml-1 font-bold text-bad-ink">×{it.outbound.length}</span>}</td>
                          <td>{locOf(it)}</td>
                          <td>{fmtDate(it.fum.date)}</td>
                          <td className="text-right tabular-nums">{it.fum.ageDays === null ? '-' : `${it.fum.ageDays} hr`}</td>
                          <td><Flag tone={FUM_TONE[it.fum.status]}>{FUM_LABEL[it.fum.status]}</Flag></td>
                        </tr>
                        {isOpen && <tr className="bg-soft"><td colSpan={10} className="whitespace-normal !p-0"><TraceDetail it={it} /></td></tr>}
                      </Fragment>
                    );
                  })}
                  {items.length === 0 && <tr><td colSpan={10} className="py-4 text-center text-mute">Tidak ada serial untuk filter ini.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {res.manual.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-1 text-note font-extrabold text-ink">Picking manual (tanpa serial number)</h3>
              <p className="mb-1 text-note text-mute">Input manual tidak bisa ditrace per box; status fumigasi hanya dari perbandingan qty dengan stok IB yang valid saat input.</p>
              <div className={TABLE_BOX}>
                <table className={TABLE}>
                  <thead className={THEAD}><tr>
                    <th>SKU</th><th>WH</th><th>Tgl order</th>
                    <th className="!text-right">Qty (CT)</th><th className="!text-right">CT valid IB</th><th>Flag fumigasi</th><th>Oleh</th>
                  </tr></thead>
                  <tbody>
                    {res.manual.map((m, i) => (
                      <tr key={`${m.sku}-${m.wh}-${m.orderDate}-${i}`} className={ROW}>
                        <td className="font-bold">{m.sku}</td><td>{m.wh || '-'}</td><td>{fmtDate(m.orderDate)}</td>
                        <td className="text-right tabular-nums">{nf(m.qtyCt)}</td><td className="text-right tabular-nums">{m.eligibleCt === null ? '-' : nf(m.eligibleCt)}</td>
                        <td>{m.fumFlag || '-'}</td><td>{m.updatedBy || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

function TraceDetail({ it }: { it: TraceItem }) {
  const h = 'mb-1 font-extrabold text-ink';
  const empty = <p className="text-mute">Belum ada.</p>;
  return (
    <div className="sticky left-0 grid w-[calc(100vw-1.5rem)] max-w-[70rem] gap-4 px-2 pt-2 pb-4 text-note sm:w-[calc(100vw-2rem)] md:grid-cols-2">
      <div>
        <div className={h}>Inbound</div>
        {it.inbound.length === 0 ? empty : it.inbound.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>{r.doc}</strong> ({r.wh || '-'}, tgl {fmtDate(r.docDate)}{r.status ? `, ${r.status}` : ''})<br />
            Scan {fmtTs(r.scannedAt)} oleh {r.scannedBy || '-'} · Receive WMS: {r.receivedAt ? fmtTs(r.receivedAt) : 'belum'}
            {r.exception && <span className="block"><Flag tone="warning">{r.exception}</Flag></span>}
          </div>
        ))}
      </div>
      <div>
        <div className={h}>Picking</div>
        {it.picking.length === 0 ? empty : it.picking.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>{r.wh || '-'}</strong> · tgl order {fmtDate(r.orderDate)} · scan {fmtTs(r.scannedAt)} oleh {r.scannedBy || '-'}
            {r.fumStatus && <span className="block text-mute">Fumigasi saat scan: {r.fumStatus}{r.fumDate ? ` (${fmtDate(r.fumDate)}, ${r.agingDays ?? '-'} hr)` : ''}</span>}
          </div>
        ))}
      </div>
      <div>
        <div className={h}>Scan order &amp; muat</div>
        {it.outbound.length === 0 ? empty : it.outbound.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>PO {r.po}</strong> · RIT {fmtRit(r.rit)} · {r.wh || '-'} · kirim {fmtDate(r.arrivalDate)}<br />
            Scan {fmtTs(r.scannedAt)} oleh {r.scannedBy || '-'}{r.bypassed && <span className="text-warn-ink"> · bypass</span>}
            {' · '}{r.loaded ? <span className="text-ok-ink">masuk truk {fmtTs(r.loadedAt)}</span> : <span className="text-mute">belum masuk truk</span>}
            {r.fumStatus && <span className="block text-mute">Fumigasi saat scan: {r.fumStatus}{r.fumDate ? ` (${fmtDate(r.fumDate)}, ${r.agingDays ?? '-'} hr)` : ''}</span>}
            {r.actualKg != null && (
              <span className="block text-mute">
                Timbang SFP: {r.actualKg} kg (net aktual {r.actualNetKg ?? '-'} kg) ·{' '}
                <span className={r.weighStatus === 'OK' ? 'text-ok-ink font-bold' : 'text-bad-ink font-bold'}>{r.weighStatus}</span>
              </span>
            )}
          </div>
        ))}
      </div>
      <div>
        <div className={h}>Inventory Balance terbaru</div>
        {it.ib.length === 0 ? <p className="text-mute">Tidak ada di IB (sudah keluar atau IB belum update).</p> : it.ib.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>{r.location || '-'}</strong>{r.zone ? ` · zona ${r.zone}` : ''}{r.zoneGroup ? ` (${r.zoneGroup})` : ''}{r.warehouse ? ` · ${r.warehouse}` : ''}
            {r.inventoryType === 'OFFLINE' && <span className="text-warn-ink"> · OFFLINE</span>}<br />
            Fumigasi {fmtDate(r.fumDate)}{r.fromRegistry ? ' (arsip)' : ''} · Qty FM {nf(r.qtyFm)} · tersedia {nf(r.qtyAvailed)}
            {r.customer ? ` · ${r.customer}` : ''}{r.quality ? ` · ${r.quality}` : ''}
          </div>
        ))}
      </div>
    </div>
  );
}
