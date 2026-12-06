/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
// Edit satu PO dari Master Data Order: header (WH, tanggal, ETA/RIT, blend) + material (LOT + Qty CT)
import { useEffect, useMemo, useState } from 'react';
import Modal from '@/components/scanner/Modal';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { whOf } from '@/lib/db';
import { loadOrderDetail, normRit, saveOrderEdit, type OrderDetail } from '@/lib/orders';
import { fmtQty, qtyCt } from '@/lib/sku';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  order: any;
  skuMap: Map<string, number>; // lot_code -> std net kg
  onClose: () => void;
  onSaved: () => void;
  notify: (msg: string, type?: ToastType) => void;
}

interface Row { key: number; lot: string; qty: string }

const DATE_OK = /^\d{4}-\d{2}-\d{2}$/;
let seq = 0;
const newRow = (lot = '', qty = ''): Row => ({ key: ++seq, lot, qty });

export default function OrderEditModal({ order, skuMap, onClose, onSaved, notify }: Props) {
  const origRit: string = order.arrival_time || '';
  const dispatched = !!order.dispatch_id;

  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [wh, setWh] = useState(whOf(order));
  const [date, setDate] = useState<string>(order.arrival_date || '');
  const [rit, setRit] = useState(origRit.slice(0, 5));
  const [blend, setBlend] = useState<string>(order.blend_code || '');
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadOrderDetail(order.po_number, origRit)
      .then(d => {
        if (cancelled) return;
        setDetail(d);
        setRows(d.items.length ? d.items.map(i => newRow(i.lot_code, fmtQty(i.qty_usage_ct))) : [newRow()]);
      })
      .catch(err => { if (!cancelled) setLoadErr(err.message || String(err)); });
    return () => { cancelled = true; };
  }, [order.po_number, origRit]);

  const ritLocked = dispatched || !!detail?.locked;
  // Nilai asli dipertahankan kalau input jam tidak diubah (mis. 06:00:00)
  const newRit = rit === origRit.slice(0, 5) ? origRit : normRit(rit);
  const ritChanged = newRit !== origRit;

  const skuList = useMemo(() => Array.from(skuMap.keys()).sort(), [skuMap]);
  const scannedCt = (lot: string) => {
    const s = detail?.scanned.get(lot);
    return s ? qtyCt(s.netKg, skuMap.get(lot) || 0) : 0;
  };

  const check = useMemo(() => {
    const filled = rows.map(r => ({ ...r, lot: r.lot.trim(), n: Number(r.qty) })).filter(r => r.lot || r.qty);
    const counts = new Map<string, number>();
    filled.forEach(r => counts.set(r.lot, (counts.get(r.lot) || 0) + 1));
    const errors: string[] = [];
    const rowErr = new Map<number, string>();
    const rowWarn = new Map<number, string>();
    filled.forEach(r => {
      if (!r.lot) rowErr.set(r.key, 'LOT kosong');
      else if (!skuMap.has(r.lot)) rowErr.set(r.key, 'SKU belum terdaftar');
      else if ((counts.get(r.lot) || 0) > 1) rowErr.set(r.key, 'LOT dobel');
      else if (!(r.n > 0)) rowErr.set(r.key, 'Qty harus > 0');
      else if (r.n < scannedCt(r.lot)) rowWarn.set(r.key, `Qty < hasil scan (${fmtQty(scannedCt(r.lot))} CT)`);
    });
    if (rowErr.size) errors.push(`${rowErr.size} baris LOT tidak valid.`);
    if (filled.length === 0) errors.push('Minimal 1 LOT.');
    if (!wh.trim()) errors.push('WHID wajib diisi.');
    if (!DATE_OK.test(date)) errors.push('Arrival Date wajib format YYYY-MM-DD.');
    if (!rit) errors.push('ETA / RIT wajib diisi.');

    const kept = new Set(filled.map(r => r.lot));
    const removedScanned = Array.from(detail?.scanned.keys() || []).filter(l => !kept.has(l));
    const totalCt = filled.reduce((s, r) => s + (r.n > 0 ? r.n : 0), 0);
    return { filled, errors, rowErr, rowWarn, removedScanned, totalCt };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, skuMap, detail, wh, date, rit]);

  const setRow = (key: number, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...patch } : r)));
  const removeRow = (key: number) => setRows(rs => (rs.length > 1 ? rs.filter(r => r.key !== key) : [newRow()]));

  const save = async () => {
    if (!detail || check.errors.length) return;
    if (ritChanged && ritLocked) return notify('❌ RIT tidak bisa diubah untuk PO ini.', 'error');

    const warns = [
      ...check.filled.filter(r => check.rowWarn.has(r.key)).map(r => `• ${r.lot}: qty ${fmtQty(r.n)} < hasil scan ${fmtQty(scannedCt(r.lot))} CT`),
      ...check.removedScanned.map(l => `• ${l}: dihapus dari PO, padahal sudah di-scan (${detail.scanned.get(l)?.boxes} box)`),
    ];
    if (warns.length && !confirm(`Perhatian, LOT berikut sudah di-scan:\n${warns.join('\n')}\n\nLog scan tidak akan diubah. Lanjut simpan?`)) return;

    setSaving(true);
    try {
      await saveOrderEdit(
        { po_number: order.po_number, arrival_time: origRit },
        detail.items,
        { wh_id: wh.trim(), arrival_date: date, arrival_time: newRit, blend_code: blend.trim() || '-' },
        check.filled.map(r => ({ lot_code: r.lot, qty_usage_ct: +r.n.toFixed(2) })),
      );
      notify(`✅ PO [${order.po_number}] berhasil diperbarui.`, 'success');
      onSaved();
    } catch (err: any) {
      notify(`❌ Gagal menyimpan PO: ${err.message}`, 'error');
    } finally { setSaving(false); }
  };

  const lockReason = dispatched ? 'PO sudah punya sesi dispatch' : detail?.locked ? 'PO sudah di-scan / ada monitoring' : '';

  return (
    <Modal title={`✏️ Edit PO ${order.po_number}`} onClose={saving ? undefined : onClose} wide>
      {loadErr ? (
        <p className="p-3 rounded-md bg-red-50 border border-red-200 text-red-800 text-sm font-semibold">❌ Gagal memuat detail PO: {loadErr}</p>
      ) : !detail ? (
        <p className="p-4 text-center text-sm text-gray-500">Memuat detail PO...</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div><label className={FIELD_LABEL}>WHID</label>
              <input value={wh} onChange={e => setWh(e.target.value.toUpperCase())} disabled={dispatched} className={`${FIELD} disabled:bg-gray-100`} /></div>
            <div><label className={FIELD_LABEL}>Arrival Date</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} disabled={dispatched} className={`${FIELD} disabled:bg-gray-100`} /></div>
            <div><label className={FIELD_LABEL}>ETA / RIT</label>
              <input type="time" value={rit} onChange={e => setRit(e.target.value)} disabled={ritLocked} className={`${FIELD} disabled:bg-gray-100`} /></div>
            <div><label className={FIELD_LABEL}>Blend</label>
              <input value={blend} onChange={e => setBlend(e.target.value)} className={FIELD} /></div>
          </div>
          {lockReason && (
            <p className="text-xs text-gray-500">
              🔒 {lockReason}: {dispatched ? 'WHID, tanggal, dan ' : ''}ETA / RIT tidak bisa diubah.
            </p>
          )}
          {ritChanged && (
            <p className="p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
              ♻️ RIT berubah {origRit} → {newRit}. Item & status PO dipindah ke RIT baru. Link report lama untuk RIT {origRit} tidak berlaku lagi (bisa di-revoke di seksi Link Report).
            </p>
          )}

          <div>
            <div className="flex justify-between items-center mb-1">
              <span className="text-xs font-bold text-gray-700">Material ({check.filled.length} LOT · {fmtQty(check.totalCt)} CT)</span>
              <button type="button" onClick={() => setRows(rs => [...rs, newRow()])} className={BTN_SECONDARY}>➕ Tambah LOT</button>
            </div>
            <datalist id="order-edit-skus">{skuList.map(s => <option key={s} value={s} />)}</datalist>
            <div className="max-h-[45vh] overflow-auto border border-gray-200 rounded-md">
              <table className="w-full text-xs">
                <thead className="bg-gray-900 text-white sticky top-0">
                  <tr><th className="p-2 text-left">LOT / SKU</th><th className="p-2 text-left w-28">Qty (CT)</th><th className="p-2 text-left">Hasil scan</th><th className="p-2 w-10" /></tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const lot = r.lot.trim();
                    const s = detail.scanned.get(lot);
                    const err = check.rowErr.get(r.key);
                    const warn = check.rowWarn.get(r.key);
                    return (
                      <tr key={r.key} className={`border-b align-top ${err ? 'bg-red-50' : warn ? 'bg-amber-50' : ''}`}>
                        <td className="p-1.5">
                          <input list="order-edit-skus" value={r.lot} onChange={e => setRow(r.key, { lot: e.target.value.toUpperCase() })} placeholder="Kode LOT" className={FIELD} />
                          {(err || warn) && <div className={`mt-0.5 text-[11px] font-bold ${err ? 'text-red-700' : 'text-amber-700'}`}>⚠️ {err || warn}</div>}
                        </td>
                        <td className="p-1.5"><input type="number" inputMode="decimal" min="0" step="0.25" value={r.qty} onChange={e => setRow(r.key, { qty: e.target.value })} className={FIELD} /></td>
                        <td className="p-2 whitespace-nowrap text-gray-600">{s ? `${fmtQty(scannedCt(lot))} CT · ${s.boxes} box` : '-'}</td>
                        <td className="p-1.5 text-center"><button type="button" onClick={() => removeRow(r.key)} aria-label="Hapus LOT" className="min-h-9 px-2 rounded-md border border-gray-300 bg-white font-bold text-red-600">✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {check.removedScanned.length > 0 && (
              <p className="mt-1 text-xs font-semibold text-amber-700">⚠️ LOT sudah di-scan tapi dihapus dari PO: {check.removedScanned.join(', ')} (log scan tetap disimpan).</p>
            )}
          </div>

          {check.errors.length > 0 && (
            <ul className="p-2 rounded-md bg-red-50 border border-red-200 text-red-800 text-xs font-semibold list-disc pl-6">
              {check.errors.map(e => <li key={e}>{e}</li>)}
            </ul>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>Batal</button>
            <button type="button" onClick={save} disabled={saving || check.errors.length > 0} className={BTN_PRIMARY}>
              {saving ? '⏳ Menyimpan...' : '💾 Simpan Perubahan'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
