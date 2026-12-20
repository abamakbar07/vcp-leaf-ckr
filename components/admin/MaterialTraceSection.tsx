'use client';
// Tracing material (SKU / Serial Number): di dokumen inbound (ASN) mana diterima, picking kapan, scan order (PO/RIT) mana,
// sudah masuk truk atau belum, serta lokasi WH & status fumigasi menurut Inventory Balance terbaru.
import { Fragment, useMemo, useState } from 'react';
import type { ToastType } from '@/components/ui/Toast';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { writeWorkbook } from '@/lib/excel';
import {
  FUM_LABEL, STAGE_LABEL, TRACE_MAX_SERIALS, TRACE_MAX_SKUS, parseTraceQuery,
  type TraceFumStatus, type TraceItem, type TraceMode, type TraceResult, type TraceStage,
} from '@/lib/materialTrace';

const fmtDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('-') : '-');
const fmtTs = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'short' }) : '-');
const fmtRit = (t: string | null | undefined) => (t ? t.slice(0, 5) : '-');
const nf = (v: number) => (+v.toFixed(2)).toLocaleString('id-ID');

const FUM_CLS: Record<TraceFumStatus, string> = {
  OK: 'bg-green-100 text-green-800',
  EXPIRED: 'bg-red-100 text-red-800',
  UNKNOWN: 'bg-amber-100 text-amber-800',
  NOT_IN_IB: 'bg-gray-100 text-gray-600',
};
const STAGE_CLS: Record<TraceStage, string> = {
  LOADED: 'bg-green-100 text-green-800',
  OUTBOUND: 'bg-blue-100 text-blue-800',
  PICKING: 'bg-indigo-100 text-indigo-800',
  INBOUND: 'bg-amber-100 text-amber-800',
  IB_ONLY: 'bg-gray-100 text-gray-700',
};
const STAGES: TraceStage[] = ['LOADED', 'OUTBOUND', 'PICKING', 'INBOUND', 'IB_ONLY'];

const Badge = ({ cls, children }: { cls: string; children: React.ReactNode }) => (
  <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${cls}`}>{children}</span>
);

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
    <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
      <h2 className="font-bold text-base text-gray-900 mb-1">Tracing Material</h2>
      <p className="text-xs text-gray-500 mb-3">
        Cari berdasarkan Serial Number atau SKU (LOT) untuk melihat riwayat scan inbound (dokumen/ASN), picking, scan order (PO/RIT) dan muat truk,
        serta lokasi WH &amp; status fumigasi dari Inventory Balance terbaru.
      </p>

      <div className="flex flex-wrap gap-2 mb-2" role="radiogroup" aria-label="Mode pencarian">
        {(['serial', 'sku'] as const).map(m => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
            className={`min-h-9 rounded-full border px-3 text-xs font-bold ${mode === m ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white text-gray-700'}`}>
            {m === 'serial' ? 'Serial Number' : 'SKU'}
          </button>
        ))}
      </div>
      <label className={FIELD_LABEL} htmlFor="trace-q">
        {mode === 'serial' ? `Serial Number (boleh beberapa, pisahkan spasi/koma/baris baru, maks ${TRACE_MAX_SERIALS})` : `SKU / LOT (boleh beberapa, maks ${TRACE_MAX_SKUS})`}
      </label>
      <textarea id="trace-q" rows={2} value={input} onChange={e => setInput(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); search(); } }}
        placeholder={mode === 'serial' ? 'Scan / tempel serial number...' : 'LQ92 LB8333 ...'}
        className={`${FIELD} font-mono`} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-gray-500">{tokens.length} {mode === 'serial' ? 'serial' : 'SKU'} · Enter untuk cari, Shift+Enter baris baru</span>
        <div className="flex-1" />
        {res && <button type="button" onClick={() => { setRes(null); setInput(''); }} className={BTN_SECONDARY}>Reset</button>}
        {res && <button type="button" onClick={exportExcel} disabled={items.length === 0 && res.skus.length === 0} className={BTN_SECONDARY}>📥 Excel</button>}
        <button type="button" onClick={search} disabled={loading} className={BTN_PRIMARY}>{loading ? '⏳ Mencari...' : '🔍 Trace'}</button>
      </div>

      {res && (
        <div className="mt-4">
          <div className="text-[11px] text-gray-600 mb-2">
            IB per <strong>{fmtDate(res.ib.asOf)}</strong>{res.ib.sourceFile ? ` (${res.ib.sourceFile})` : ''} · umur fumigasi dihitung s/d hari ini <strong>{fmtDate(res.today)}</strong>, batas <strong>{res.fumLimit} hari</strong>.
            {!res.ib.asOf && <span className="text-red-700 font-bold"> IB belum di-upload: lokasi & status fumigasi tidak tersedia.</span>}
          </div>
          {res.notFound.length > 0 && (
            <div className="mb-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              Tidak ditemukan di scan maupun IB: <span className="font-mono">{res.notFound.join(', ')}</span>
            </div>
          )}
          {res.truncated && <div className="mb-2 rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800">Hasil dibatasi karena data terlalu banyak; angka ringkasan bisa kurang dari sebenarnya.</div>}

          {res.skus.length > 0 && (
            <div className="mb-3 overflow-x-auto rounded-md border border-gray-200">
              <table className="w-full text-xs whitespace-nowrap">
                <thead className="bg-gray-100 text-gray-700"><tr>
                  <th className="p-2 text-left">SKU</th><th className="p-2 text-right">IB tersedia</th><th className="p-2 text-right">Fum OK</th>
                  <th className="p-2 text-right">Lewat batas</th><th className="p-2 text-right">Tanpa tgl</th><th className="p-2 text-left">Lokasi IB</th>
                  <th className="p-2 text-right">Inbound</th><th className="p-2 text-right">Picking scan</th><th className="p-2 text-right">Picking manual</th>
                  <th className="p-2 text-right">Scan order</th><th className="p-2 text-right">Masuk truk</th>
                </tr></thead>
                <tbody>
                  {res.skus.map(k => (
                    <tr key={k.sku} className="border-t">
                      <td className="p-2 font-bold">{k.sku}{k.desc && <span className="block font-normal text-gray-500">{k.desc}</span>}</td>
                      <td className="p-2 text-right tabular-nums font-bold">{nf(k.availed)}</td>
                      <td className="p-2 text-right tabular-nums text-green-700">{nf(k.eligible)}</td>
                      <td className="p-2 text-right tabular-nums text-red-700">{nf(k.expired)}</td>
                      <td className="p-2 text-right tabular-nums text-amber-700">{nf(k.noDate)}</td>
                      <td className="p-2 max-w-[16rem] truncate" title={k.locations.join(', ')}>{k.locations.length ? `${k.locations.slice(0, 4).join(', ')}${k.locations.length > 4 ? ` +${k.locations.length - 4}` : ''}` : '-'}</td>
                      <td className="p-2 text-right tabular-nums">{k.inboundBoxes} box</td>
                      <td className="p-2 text-right tabular-nums">{k.pickingBoxes} box</td>
                      <td className="p-2 text-right tabular-nums">{k.manualCt ? `${nf(k.manualCt)} CT` : '-'}</td>
                      <td className="p-2 text-right tabular-nums">{k.outboundBoxes} box</td>
                      <td className="p-2 text-right tabular-nums">{k.loadedBoxes} box</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {res.items.length > 0 && (
            <div className="mb-2 flex flex-wrap items-end gap-2">
              <div>
                <label className={FIELD_LABEL} htmlFor="trace-stage">Posisi</label>
                <select id="trace-stage" value={stage} onChange={e => setStage(e.target.value as TraceStage | '')} className={FIELD}>
                  <option value="">Semua ({res.items.length})</option>
                  {STAGES.filter(s => stageCount.get(s)).map(s => <option key={s} value={s}>{STAGE_LABEL[s]} ({stageCount.get(s)})</option>)}
                </select>
              </div>
              <div>
                <label className={FIELD_LABEL} htmlFor="trace-fum">Status fumigasi</label>
                <select id="trace-fum" value={fum} onChange={e => setFum(e.target.value as TraceFumStatus | '')} className={FIELD}>
                  <option value="">Semua</option>
                  {(Object.keys(FUM_LABEL) as TraceFumStatus[]).map(f => <option key={f} value={f}>{FUM_LABEL[f]}</option>)}
                </select>
              </div>
              <span className="pb-2 text-xs text-gray-500">{items.length} serial ditampilkan · klik baris untuk detail</span>
            </div>
          )}

          {res.items.length > 0 && (
            <div className="max-h-[65vh] overflow-auto rounded-md border border-gray-200">
              <table className="w-full text-xs whitespace-nowrap">
                <thead className="sticky top-0 z-10 bg-gray-900 text-white"><tr>
                  <th className="p-2 text-left">SKU</th><th className="p-2 text-left">Serial Number</th><th className="p-2 text-left">Posisi</th>
                  <th className="p-2 text-left">Inbound (dokumen)</th><th className="p-2 text-left">Picking</th><th className="p-2 text-left">Order (PO · RIT)</th>
                  <th className="p-2 text-left">Lokasi IB</th><th className="p-2 text-left">Tgl fumigasi</th><th className="p-2 text-right">Umur</th><th className="p-2 text-left">Fumigasi</th>
                </tr></thead>
                <tbody>
                  {items.map(it => {
                    const inb = lastOf(it.inbound); const pk = lastOf(it.picking); const ob = lastOf(it.outbound);
                    const isOpen = open === it.serial;
                    return (
                      <Fragment key={it.serial}>
                        <tr className={`cursor-pointer border-t hover:bg-gray-50 ${isOpen ? 'bg-blue-50' : ''}`} onClick={() => setOpen(isOpen ? null : it.serial)}>
                          <td className="p-2 font-bold">{it.sku || '-'}</td>
                          <td className="p-2 font-mono">{it.serial}</td>
                          <td className="p-2"><Badge cls={STAGE_CLS[it.stage]}>{STAGE_LABEL[it.stage]}</Badge></td>
                          <td className="p-2">{inb ? <>{inb.doc}<span className="text-gray-400"> · {fmtDate(inb.docDate)}</span></> : '-'}{it.inbound.length > 1 && <span className="ml-1 text-orange-700">×{it.inbound.length}</span>}</td>
                          <td className="p-2">{pk ? <>{pk.wh} · {fmtDate(pk.orderDate)}</> : '-'}{it.picking.length > 1 && <span className="ml-1 text-orange-700">×{it.picking.length}</span>}</td>
                          <td className="p-2">{ob ? <>{ob.po} · {fmtRit(ob.rit)}{ob.arrivalDate && <span className="text-gray-400"> · {fmtDate(ob.arrivalDate)}</span>}</> : '-'}{it.outbound.length > 1 && <span className="ml-1 font-bold text-red-700">×{it.outbound.length}</span>}</td>
                          <td className="p-2">{locOf(it)}</td>
                          <td className="p-2">{fmtDate(it.fum.date)}</td>
                          <td className="p-2 text-right tabular-nums">{it.fum.ageDays === null ? '-' : `${it.fum.ageDays} hr`}</td>
                          <td className="p-2"><Badge cls={FUM_CLS[it.fum.status]}>{FUM_LABEL[it.fum.status]}</Badge></td>
                        </tr>
                        {isOpen && <tr className="bg-blue-50/50"><td colSpan={10} className="p-3 whitespace-normal"><TraceDetail it={it} /></td></tr>}
                      </Fragment>
                    );
                  })}
                  {items.length === 0 && <tr><td colSpan={10} className="p-4 text-center text-gray-500">Tidak ada serial untuk filter ini.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {res.manual.length > 0 && (
            <div className="mt-3">
              <h3 className="mb-1 text-xs font-bold text-gray-700">Picking manual (tanpa serial number)</h3>
              <p className="mb-1 text-[11px] text-gray-500">Input manual tidak bisa ditrace per box; status fumigasi hanya dari perbandingan qty dengan stok IB yang valid saat input.</p>
              <div className="overflow-x-auto rounded-md border border-gray-200">
                <table className="w-full text-xs whitespace-nowrap">
                  <thead className="bg-gray-100 text-gray-700"><tr>
                    <th className="p-2 text-left">SKU</th><th className="p-2 text-left">WH</th><th className="p-2 text-left">Tgl order</th>
                    <th className="p-2 text-right">Qty (CT)</th><th className="p-2 text-right">CT valid IB</th><th className="p-2 text-left">Flag fumigasi</th><th className="p-2 text-left">Oleh</th>
                  </tr></thead>
                  <tbody>
                    {res.manual.map((m, i) => (
                      <tr key={`${m.sku}-${m.wh}-${m.orderDate}-${i}`} className="border-t">
                        <td className="p-2 font-bold">{m.sku}</td><td className="p-2">{m.wh || '-'}</td><td className="p-2">{fmtDate(m.orderDate)}</td>
                        <td className="p-2 text-right tabular-nums">{nf(m.qtyCt)}</td><td className="p-2 text-right tabular-nums">{m.eligibleCt === null ? '-' : nf(m.eligibleCt)}</td>
                        <td className="p-2">{m.fumFlag || '-'}</td><td className="p-2">{m.updatedBy || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function TraceDetail({ it }: { it: TraceItem }) {
  const h = 'mb-1 text-[11px] font-bold uppercase tracking-wide text-gray-500';
  const empty = <p className="text-xs text-gray-400">Belum ada.</p>;
  return (
    <div className="grid gap-3 text-xs md:grid-cols-2">
      <div>
        <div className={h}>Inbound</div>
        {it.inbound.length === 0 ? empty : it.inbound.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>{r.doc}</strong> ({r.wh || '-'}, tgl {fmtDate(r.docDate)}{r.status ? `, ${r.status}` : ''})<br />
            Scan {fmtTs(r.scannedAt)} oleh {r.scannedBy || '-'} · Receive WMS: {r.receivedAt ? fmtTs(r.receivedAt) : 'belum'}
            {r.exception && <span className="block text-orange-700">⚠️ {r.exception}</span>}
          </div>
        ))}
      </div>
      <div>
        <div className={h}>Picking</div>
        {it.picking.length === 0 ? empty : it.picking.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>{r.wh || '-'}</strong> · tgl order {fmtDate(r.orderDate)} · scan {fmtTs(r.scannedAt)} oleh {r.scannedBy || '-'}
            {r.fumStatus && <span className="block text-gray-600">Fumigasi saat scan: {r.fumStatus}{r.fumDate ? ` (${fmtDate(r.fumDate)}, ${r.agingDays ?? '-'} hr)` : ''}</span>}
          </div>
        ))}
      </div>
      <div>
        <div className={h}>Scan order &amp; muat</div>
        {it.outbound.length === 0 ? empty : it.outbound.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>PO {r.po}</strong> · RIT {fmtRit(r.rit)} · {r.wh || '-'} · kirim {fmtDate(r.arrivalDate)}<br />
            Scan {fmtTs(r.scannedAt)} oleh {r.scannedBy || '-'}{r.bypassed && <span className="text-orange-700"> · bypass</span>}
            {' · '}{r.loaded ? <span className="text-green-700">masuk truk {fmtTs(r.loadedAt)}</span> : <span className="text-gray-500">belum masuk truk</span>}
            {r.fumStatus && <span className="block text-gray-600">Fumigasi saat scan: {r.fumStatus}{r.fumDate ? ` (${fmtDate(r.fumDate)}, ${r.agingDays ?? '-'} hr)` : ''}</span>}
            {r.actualKg != null && (
              <span className="block text-gray-600">
                Timbang SFP: {r.actualKg} kg (net aktual {r.actualNetKg ?? '-'} kg) ·{' '}
                <span className={r.weighStatus === 'OK' ? 'text-green-700 font-bold' : 'text-red-700 font-bold'}>{r.weighStatus}</span>
              </span>
            )}
          </div>
        ))}
      </div>
      <div>
        <div className={h}>Inventory Balance terbaru</div>
        {it.ib.length === 0 ? <p className="text-xs text-gray-400">Tidak ada di IB (sudah keluar atau IB belum update).</p> : it.ib.map((r, i) => (
          <div key={i} className="mb-1">
            <strong>{r.location || '-'}</strong>{r.zone ? ` · zona ${r.zone}` : ''}{r.zoneGroup ? ` (${r.zoneGroup})` : ''}{r.warehouse ? ` · ${r.warehouse}` : ''}
            {r.inventoryType === 'OFFLINE' && <span className="text-orange-700"> · OFFLINE</span>}<br />
            Fumigasi {fmtDate(r.fumDate)}{r.fromRegistry ? ' (arsip)' : ''} · Qty FM {nf(r.qtyFm)} · tersedia {nf(r.qtyAvailed)}
            {r.customer ? ` · ${r.customer}` : ''}{r.quality ? ` · ${r.quality}` : ''}
          </div>
        ))}
      </div>
    </div>
  );
}
