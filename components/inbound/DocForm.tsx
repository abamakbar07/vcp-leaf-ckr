'use client';
// Form dokumen inbound: input manual dari surat jalan driver (ops) & edit dokumen yang sudah ada
import { useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import Modal from '@/components/scanner/Modal';
import { docKey, normSku, parseDocInput, r2, type AsnItem, type AsnSummary } from '@/lib/inbound';
import { ACT_PRIMARY, ACT_SECONDARY } from '@/components/ui/styles';
import { ApiError, BTN_GHOST, INPUT, LABEL, WH_KEY, inboundApi, todayWib, Note, type Notify } from './shared';

interface Row { key: number; sku: string; qty: string; description: string; uom: string }

interface Props {
  /** null = dokumen baru */
  initial: { doc: AsnSummary; items: AsnItem[] } | null;
  /** SKU yang otomatis ditambahkan sebagai baris baru (mis. LOT di luar SJ dari tab scan) */
  addSkus?: string[];
  skuWeights: Map<string, number>;
  typeMap: Map<string, string>;
  whOptions: string[];
  notify: Notify;
  onClose: () => void;
  onSaved: (id: number) => void;
  onOpenExisting: (id: number) => void;
}

let seq = 0;
const newRow = (r: Partial<Row> = {}): Row => ({ key: ++seq, sku: '', qty: '', description: '', uom: 'BOX', ...r });

export default function DocForm({ initial, addSkus = [], skuWeights, typeMap, whOptions, notify, onClose, onSaved, onOpenExisting }: Props) {
  const editing = !!initial;
  const d = initial?.doc;
  const [container, setContainer] = useState(d?.container_no || '');
  const [dn, setDn] = useState(d?.dn_no || '');
  const [trip, setTrip] = useState(d?.trip_no ? String(d.trip_no) : '');
  const [date, setDate] = useState(d?.asn_date?.slice(0, 10) || todayWib());
  const [wh, setWh] = useState(() => d?.wh_id || (typeof window !== 'undefined' ? localStorage.getItem(WH_KEY) || '' : '') || whOptions[0] || '');
  const [notes, setNotes] = useState(d?.notes || '');
  const [rows, setRows] = useState<Row[]>(() => {
    const base = (initial?.items || []).map(i => newRow({ sku: i.sku, qty: String(i.expected_qty), description: i.description || '', uom: i.uom || 'BOX' }));
    const have = new Set(base.map(r => r.sku));
    addSkus.filter(s => !have.has(s)).forEach(s => base.push(newRow({ sku: s })));
    return base.length ? base : [newRow()];
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [existingId, setExistingId] = useState<number | null>(null);
  const skuRefs = useRef(new Map<number, HTMLInputElement>());
  const qtyRefs = useRef(new Map<number, HTMLInputElement>());

  const skuList = useMemo(() => Array.from(skuWeights.keys()).sort(), [skuWeights]);

  const setRow = (key: number, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...patch } : r)));
  const addRow = (focus = true) => {
    const r = newRow();
    setRows(rs => [...rs, r]);
    if (focus) setTimeout(() => skuRefs.current.get(r.key)?.focus(), 0);
  };
  const removeRow = (key: number) => setRows(rs => (rs.length > 1 ? rs.filter(r => r.key !== key) : [newRow()]));

  // Ringkasan & peringatan
  const filled = rows.filter(r => normSku(r.sku));
  const counts = new Map<string, number>();
  filled.forEach(r => counts.set(normSku(r.sku), (counts.get(normSku(r.sku)) || 0) + 1));
  const dupSkus = Array.from(counts.entries()).filter(([, n]) => n > 1).map(([s]) => s);
  const unknownSkus = Array.from(counts.keys()).filter(s => !skuWeights.has(s));
  const totalBox = r2(filled.reduce((s, r) => s + (Number(r.qty.replace(',', '.')) || 0), 0));
  const keyPreview = container.trim() && dn.trim() ? docKey(container, dn) : '';

  const payload = () => ({
    wh_id: wh, container_no: container, dn_no: dn, trip_no: trip, doc_date: date, notes,
    items: filled.map(r => ({ sku: r.sku, expected_qty: r.qty, description: r.description, uom: r.uom })),
  });

  const save = async () => {
    setError(''); setExistingId(null);
    const p = parseDocInput(payload());
    if (!p.ok) { setError(p.error); return; }
    setSaving(true);
    try {
      let id: number;
      if (editing) {
        await inboundApi(`/api/inbound/docs/${d!.asn_id}`, { method: 'PATCH', json: { doc: payload() } });
        id = d!.asn_id;
        notify('💾 Dokumen diperbarui.', 'success');
      } else {
        const res = await inboundApi<{ id: number }>('/api/inbound/docs', { method: 'POST', json: { doc: payload() } });
        id = res.id;
        notify(`🎉 Dokumen ${p.value.container_no} · DN ${p.value.dn_no} tersimpan (${p.value.items.length} SKU).`, 'success');
      }
      localStorage.setItem(WH_KEY, p.value.wh_id);
      onSaved(id);
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      if (typeof err.data?.existingId === 'number') setExistingId(err.data.existingId);
    } finally { setSaving(false); }
  };

  return (
    <Modal wide title={editing ? 'Edit dokumen inbound' : 'Input dokumen inbound'} onClose={onClose}>
      <p className="mb-3 text-note text-mute">Isi sesuai dokumen yang dibawa driver: nomor container, nomor DN / surat jalan, ritase, lalu daftar SKU dan qty dari surat jalan fisik.</p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-2">
        <div className="col-span-2">
          <label htmlFor="doc-nocontainer" className={LABEL}>No. Container *</label>
          <input id="doc-nocontainer" value={container} onChange={e => setContainer(e.target.value.toUpperCase())} placeholder="TCLU1234567" autoCapitalize="characters" autoComplete="off" className={`${INPUT} font-mono`} autoFocus={!editing} />
        </div>
        <div className="col-span-2">
          <label htmlFor="doc-nodnsuratjalan" className={LABEL}>No. DN / Surat Jalan *</label>
          <input id="doc-nodnsuratjalan" value={dn} onChange={e => setDn(e.target.value.toUpperCase())} placeholder="DN-0001" autoCapitalize="characters" autoComplete="off" className={`${INPUT} font-mono`} />
        </div>
        <div>
          <label htmlFor="doc-ritase" className={LABEL}>Ritase</label>
          <input id="doc-ritase" value={trip} onChange={e => setTrip(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="Kosong = belum tahu" className={INPUT} />
        </div>
        <div>
          <label htmlFor="doc-tanggal" className={LABEL}>Tanggal *</label>
          <input id="doc-tanggal" type="date" value={date} onChange={e => setDate(e.target.value)} className={INPUT} />
        </div>
        <div className="col-span-2">
          <label htmlFor="doc-warehousewhid" className={LABEL}>Warehouse (WHID) *</label>
          <input id="doc-warehousewhid" list="inboundWhList" value={wh} onChange={e => setWh(e.target.value.toUpperCase())} placeholder="mis. HMS" className={INPUT} />
          <datalist id="inboundWhList">{whOptions.map(w => <option key={w} value={w} />)}</datalist>
        </div>
      </div>
      {keyPreview && <p className="mb-2 text-note text-mute [overflow-wrap:anywhere]">Kunci dokumen: <span className="font-mono font-bold">{wh || '?'} · {keyPreview}</span> (spasi &amp; tanda baca diabaikan)</p>}

      <div className="mt-5 flex items-end justify-between gap-3 border-b-[3px] border-ink pb-1.5">
        <h3 className="text-lead font-extrabold">SKU dari surat jalan</h3>
        <span className="text-note tabular-nums"><strong>{counts.size}</strong> SKU · <strong>{totalBox}</strong> BOX</span>
      </div>
      <datalist id="inboundSkuList">{skuList.map(s => <option key={s} value={s}>{typeMap.get(s) || ''}</option>)}</datalist>
      <div>
        {rows.map((r, i) => {
          const sku = normSku(r.sku);
          const type = sku ? typeMap.get(sku) : '';
          const unknown = sku && !skuWeights.has(sku);
          return (
            <div key={r.key} className="flex items-start gap-2 border-b border-line py-2">
              <span className="w-5 shrink-0 pt-3.5 text-right text-note tabular-nums text-mute">{i + 1}</span>
              <div className="flex-1 min-w-0">
                <input ref={el => { if (el) skuRefs.current.set(r.key, el); else skuRefs.current.delete(r.key); }}
                  list="inboundSkuList" value={r.sku} onChange={e => setRow(r.key, { sku: e.target.value.toUpperCase() })}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); qtyRefs.current.get(r.key)?.focus(); } }}
                  placeholder="SKU / LOT" aria-label={`SKU baris ${i + 1}`} autoCapitalize="characters" autoComplete="off" className={`${INPUT} font-mono`} />
                {(type || unknown || dupSkus.includes(sku)) && (
                  <div className="mt-1 flex flex-wrap gap-x-3 text-note font-semibold">
                    {type && <span className="text-mute">{type}</span>}
                    {unknown && <span className="text-warn-ink">belum di SKU Master (200 kg/box)</span>}
                    {dupSkus.includes(sku) && <span className="text-warn-ink">dobel: qty dijumlahkan</span>}
                  </div>
                )}
              </div>
              {/* Lebar qty diatur di wrapper: INPUT sudah w-full, jadi w-24 di input itu sendiri kalah */}
              <div className="w-20 sm:w-28 shrink-0">
                <input ref={el => { if (el) qtyRefs.current.set(r.key, el); else qtyRefs.current.delete(r.key); }}
                  value={r.qty} onChange={e => setRow(r.key, { qty: e.target.value.replace(/[^\d.,]/g, '') })}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (i === rows.length - 1) addRow(); else skuRefs.current.get(rows[i + 1].key)?.focus(); } }}
                  inputMode="decimal" placeholder="Qty" aria-label="Qty BOX" className={`${INPUT} text-right tabular-nums`} />
              </div>
              <button type="button" onClick={() => removeRow(r.key)} aria-label="Hapus baris" className="grid h-12 w-11 shrink-0 place-items-center border border-mute hover:bg-soft"><X size={20} aria-hidden /></button>
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => addRow()} className={`${BTN_GHOST} mt-3 w-full`}><Plus size={18} aria-hidden />Tambah SKU</button>
      <p className="mt-1 text-note text-mute">Tip: Enter di kolom qty langsung menambah baris berikutnya.</p>

      <div className="mt-3">
        <label htmlFor="doc-catatanopsional" className={LABEL}>Catatan (opsional)</label>
        <input id="doc-catatanopsional" value={notes} onChange={e => setNotes(e.target.value)} placeholder="mis. no. polisi, vendor, kondisi barang" className={INPUT} />
      </div>

      {editing && (d?.scanned_boxes ?? 0) > 0 && (
        <p className="mt-4 text-note">{d!.scanned_boxes} SN yang sudah di-scan tetap aman. SKU yang dihapus akan muncul sebagai &quot;DI LUAR SJ&quot;.</p>
      )}
      {unknownSkus.length > 0 && (
        <Note tone="warning" className="mt-4">{unknownSkus.length} SKU belum ada di SKU Master ({unknownSkus.join(', ')}). Tetap bisa disimpan; hitungan CT memakai 200 kg/box.</Note>
      )}
      <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 grid grid-cols-[1fr_2fr] gap-2.5 border-t border-line bg-page p-3">
        {/* Di atas tombol simpan, supaya langsung terlihat di HP */}
        {error && (
          <div role="alert" className="col-span-2 max-h-[30vh] overflow-auto">
            <Note tone="error">
              <p className="whitespace-pre-line font-bold">{error}</p>
              {existingId !== null && <button type="button" onClick={() => onOpenExisting(existingId)} className="min-h-tap font-bold underline underline-offset-4">Buka dokumen yang sudah ada</button>}
            </Note>
          </div>
        )}
        <button type="button" onClick={onClose} className={ACT_SECONDARY}>Batal</button>
        <button type="button" onClick={save} disabled={saving} className={ACT_PRIMARY}>
          {saving ? 'Menyimpan...' : editing ? 'Simpan perubahan' : 'Simpan & mulai scan'}
        </button>
      </div>
    </Modal>
  );
}
