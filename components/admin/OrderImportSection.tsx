/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { existingOrderKeys, importOrders } from '@/lib/orders';
import { getVal, parseExcelDate, parseExcelTime, parseQtyCell, readFirstSheetRows, writeWorkbook, ORDER_TEMPLATE } from '@/lib/excel';
import { ACT_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import { DropZone, Flag, Notice, ROW, Section, TABLE, TABLE_BOX, THEAD } from './ui';

interface Props {
  skuMap: Map<string, number>;
  onSaved: () => void;
  notify: (msg: string, type?: ToastType) => void;
  /** Buka form Tambah SKU untuk SKU yang belum terdaftar */
  onAddSkus: (lots: string[]) => void;
}

interface DraftItem {
  wh_id: string; po_number: string; blend_code: string; lot_code: string;
  qty_usage_ct: number; qty_spare_ct: number; uom: string;
  arrival_date: string; arrival_time: string;
}

const DATE_OK = /^\d{4}-\d{2}-\d{2}$/;
const SHOW_LIMIT = 500;
const QTY_KEYS = ['qty_usage_ct', 'qty usage', 'qty ct', 'qty (ct)', 'qty', 'carton'];

export default function OrderImportSection({ skuMap, onSaved, notify, onAddSkus }: Props) {
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [badQty, setBadQty] = useState<{ no: number; po: string; lot: string; value: string }[]>([]); // baris file dengan qty tidak valid
  const [existingKeys, setExistingKeys] = useState<Set<string>>(new Set()); // `${po}___${rit}` yang sudah ada di database
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File) => {
    try {
      const raw = await readFirstSheetRows(file);
      if (raw.length === 0) return notify('❌ File Order kosong!', 'error');

      const agg = new Map<string, DraftItem>();
      const bad: typeof badQty = [];
      raw.forEach(({ no, row, source }) => {
        const po = String(getVal(row, ['po_number', 'po number', 'po', 'no po'])).trim();
        const lot = String(getVal(row, ['lot_code', 'lot code', 'sku', 'lot'])).trim();
        const wh = String(getVal(row, ['wh_id', 'whid', 'warehouse', 'wh'])).trim() || 'WH01';
        const blend = String(getVal(row, ['blend_code', 'blend code', 'blend'])).trim() || '-';
        const date = parseExcelDate(getVal(row, ['arrival_date', 'arrival date', 'date', 'tanggal']));
        const time = parseExcelTime(getVal(row, ['arrival_time', 'time', 'jam', 'rit', 'ritase'])) || '06:00';
        if (!po || !lot) return;
        const qtyCell = getVal(source, QTY_KEYS);
        const qty = parseQtyCell(qtyCell);
        if (qty === null) { bad.push({ no, po, lot, value: String(qtyCell).trim() || '(kosong)' }); return; }
        const key = `${po}___${time}___${lot}`;
        const ex = agg.get(key);
        if (ex) { ex.qty_usage_ct += qty; ex.qty_spare_ct += qty; }
        else agg.set(key, { wh_id: wh, po_number: po, blend_code: blend, lot_code: lot, qty_usage_ct: qty, qty_spare_ct: qty, uom: 'CT', arrival_date: date, arrival_time: time });
      });

      const rows = Array.from(agg.values());
      if (rows.length === 0 && bad.length === 0) return notify('❌ Format tidak sesuai! Kolom PO & SKU/Lot wajib ada.', 'error');
      setDraft(rows);
      setBadQty(bad);
    } catch (err: any) { notify(`❌ Gagal membaca file Order: ${err.message}`, 'error'); }
    if (fileRef.current) fileRef.current.value = '';
  };

  // Cek ke database hanya untuk PO yang ada di file (tidak perlu memuat seluruh master order)
  useEffect(() => {
    if (draft.length === 0) { setExistingKeys(new Set()); return; }
    let cancelled = false;
    const pos = Array.from(new Set(draft.map(d => d.po_number)));
    existingOrderKeys(pos)
      .then(rows => { if (!cancelled) setExistingKeys(new Set(rows.map(r => `${r.po_number}___${r.arrival_time}`))); })
      .catch(() => { if (!cancelled) setExistingKeys(new Set()); });
    return () => { cancelled = true; };
  }, [draft]);

  const check = useMemo(() => {
    const missing = new Set<string>();
    const badDates = new Set<string>();
    const pos = new Set<string>();
    const updates = new Set<string>();
    let totalCt = 0;
    draft.forEach(d => {
      if (!skuMap.has(d.lot_code)) missing.add(d.lot_code);
      if (!DATE_OK.test(d.arrival_date)) badDates.add(d.arrival_date);
      const k = `${d.po_number}___${d.arrival_time}`;
      pos.add(k);
      if (existingKeys.has(k)) updates.add(k);
      totalCt += d.qty_usage_ct;
    });
    return { missing, badDates, poCount: pos.size, updateCount: updates.size, totalCt };
  }, [draft, skuMap, existingKeys]);

  const canSave = draft.length > 0 && badQty.length === 0 && check.missing.size === 0 && check.badDates.size === 0;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      // Server: header di-upsert, item PO + RIT yang di-upload ulang diganti (scan log tidak tersentuh)
      await importOrders(draft);

      notify('🎉 ORDER BERHASIL DISIMPAN KE DATABASE!', 'success');
      setDraft([]);
      onSaved();
    } catch (err: any) { notify(`❌ Gagal menyimpan Order: ${err.message}`, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <Section title="Import Order HMS"
      note={<>Wajib: <strong>PO Number, SKU / Lot Code, Qty (CT)</strong>. Opsional: WHID, Arrival Date, Arrival Time (RIT), Blend. Semua SKU harus sudah terdaftar di SKU Master.</>}
      actions={
        <button type="button" onClick={() => writeWorkbook([{ name: 'Order Import', rows: ORDER_TEMPLATE }], 'Template_Order_HMS.xlsx')} className={BTN_SECONDARY}><Download size={16} aria-hidden /> Template</button>
      }>
      <DropZone inputRef={fileRef} onFiles={f => onFile(f[0])} label="Pilih file order" hint="Excel atau CSV, atau seret filenya ke sini" />

      {badQty.length > 0 && (
        <Notice tone="error" role="alert" className="mt-3">
          <strong>ORDER DITOLAK: qty tidak valid di {badQty.length} baris. Belum ada yang disimpan.</strong> Perbaiki di file lalu upload ulang.
          Isi angka lebih dari 0; desimal pakai koma (12,5) dan ribuan tanpa titik (1250).
          <ul className="mt-1.5 max-h-48 overflow-auto border-t border-line">
            {badQty.map(b => <li key={b.no} className="border-b border-line py-1">Baris {b.no}: <strong className="text-bad-ink">{b.value}</strong> (PO {b.po}, LOT {b.lot})</li>)}
          </ul>
        </Notice>
      )}

      {draft.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-body">
            <span><strong className="text-title">{check.poCount}</strong> PO</span>
            <span><strong className="text-title">{draft.length}</strong> baris LOT</span>
            <span><strong className="text-title">{+check.totalCt.toFixed(2)}</strong> CT</span>
          </div>
          <div className="mb-3 space-y-2">
            {check.updateCount > 0 && <Notice tone="warning"><strong>{check.updateCount} PO sudah ada (item akan diganti).</strong></Notice>}
            {check.missing.size > 0 && (
              <Notice tone="error" role="alert">
                <strong>ORDER DITOLAK: {check.missing.size} SKU belum terdaftar:</strong> [{Array.from(check.missing).join(', ')}]. Daftarkan dulu; file ini tidak perlu di-upload ulang.
                <div className="mt-2"><button type="button" onClick={() => onAddSkus(Array.from(check.missing))} className={BTN_SECONDARY}>Tambah SKU sekarang</button></div>
              </Notice>
            )}
            {check.badDates.size > 0 && (
              <Notice tone="error" role="alert"><strong>Format tanggal tidak valid:</strong> [{Array.from(check.badDates).join(', ')}]. Gunakan YYYY-MM-DD.</Notice>
            )}
            {canSave && <Notice tone="success">Seluruh SKU terdaftar, qty dan format tanggal valid. Siap disimpan.</Notice>}
          </div>
          {canSave && (
            <button type="button" onClick={save} disabled={saving} className={`${ACT_PRIMARY} mb-3`}>
              {saving ? 'Menyimpan...' : 'Simpan Order ke Database'}
            </button>
          )}
          <div className={`${TABLE_BOX} max-h-80`}>
            <table className={TABLE}>
              <thead className={THEAD}><tr><th>WHID</th><th>PO</th><th>LOT</th><th>Qty (CT)</th><th>Tgl</th><th>RIT</th><th>Blend</th></tr></thead>
              <tbody>
                {draft.slice(0, SHOW_LIMIT).map(d => {
                  const bad = !skuMap.has(d.lot_code);
                  return (
                    <tr key={`${d.po_number}${d.arrival_time}${d.lot_code}`} className={ROW}>
                      <td>{d.wh_id}</td>
                      <td className="font-bold">{d.po_number}</td>
                      <td className="font-bold">{bad ? <Flag tone="error">{d.lot_code} (SKU belum terdaftar)</Flag> : d.lot_code}</td>
                      <td className="tabular-nums">{d.qty_usage_ct}</td>
                      <td>{DATE_OK.test(d.arrival_date) ? d.arrival_date : <Flag tone="error">{d.arrival_date || 'kosong'}</Flag>}</td>
                      <td>{d.arrival_time}</td>
                      <td>{d.blend_code}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {draft.length > SHOW_LIMIT && <p className="mt-1 text-note text-mute">Menampilkan {SHOW_LIMIT} dari {draft.length} baris (semua tetap divalidasi dan disimpan).</p>}
        </div>
      )}
    </Section>
  );
}
