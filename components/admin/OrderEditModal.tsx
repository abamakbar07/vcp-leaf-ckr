/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
// Edit satu PO dari Master Data Order: header (WH, tanggal, ETA/RIT, blend) + material (LOT + Qty CT)
import { useEffect, useMemo, useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import Modal from '@/components/scanner/Modal';
import { ACT_PRIMARY, ACT_SECONDARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { whOf } from '@/lib/db';
import { loadOrderDetail, normRit, saveOrderEdit, type OrderDetail } from '@/lib/orders';
import { fmtQty, qtyCt } from '@/lib/sku';
import type { ToastType } from '@/components/ui/Toast';
import { Flag, Notice, ROW, TABLE_BOX, THEAD } from './ui';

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
    <Modal title={`Edit PO ${order.po_number}`} onClose={saving ? undefined : onClose} wide>
      {loadErr ? (
        <Notice tone="error" role="alert"><strong>Gagal memuat detail PO:</strong> {loadErr}</Notice>
      ) : !detail ? (
        <p className="py-4 text-center text-body text-mute">Memuat detail PO...</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="oe-wh">WHID</label>
              <input id="oe-wh" value={wh} onChange={e => setWh(e.target.value.toUpperCase())} disabled={dispatched} className={`${FIELD} disabled:bg-soft disabled:text-mute`} /></div>
            <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="oe-date">Arrival Date</label>
              <input id="oe-date" type="date" value={date} onChange={e => setDate(e.target.value)} disabled={dispatched} className={`${FIELD} disabled:bg-soft disabled:text-mute`} /></div>
            <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="oe-rit">ETA / RIT</label>
              <input id="oe-rit" type="time" value={rit} onChange={e => setRit(e.target.value)} disabled={ritLocked} className={`${FIELD} disabled:bg-soft disabled:text-mute`} /></div>
            <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="oe-blend">Blend</label>
              <input id="oe-blend" value={blend} onChange={e => setBlend(e.target.value)} className={FIELD} /></div>
          </div>
          {lockReason && (
            <p className="text-note text-mute">
              <Lock size={14} aria-hidden className="mr-1 inline align-[-2px]" />{lockReason}: {dispatched ? 'WHID, tanggal, dan ' : ''}ETA / RIT tidak bisa diubah.
            </p>
          )}
          {ritChanged && (
            <Notice tone="warning">
              <strong>RIT berubah {origRit} → {newRit}.</strong> Item & status PO dipindah ke RIT baru. Tautan laporan lama untuk RIT {origRit} tidak berlaku lagi (bisa dicabut di seksi Tautan Laporan).
            </Notice>
          )}

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-note font-extrabold text-ink">Material ({check.filled.length} LOT · {fmtQty(check.totalCt)} CT)</span>
              <button type="button" onClick={() => setRows(rs => [...rs, newRow()])} className={BTN_SECONDARY}><Plus size={16} aria-hidden /> Tambah LOT</button>
            </div>
            <datalist id="order-edit-skus">{skuList.map(s => <option key={s} value={s} />)}</datalist>
            <div className={`${TABLE_BOX} max-h-[45vh]`}>
              <table className="w-full text-xs sm:text-note [&_th]:p-1.5 [&_th]:text-left [&_th]:font-extrabold">
                <thead className={THEAD}>
                  <tr><th className="min-w-28">LOT / SKU</th><th className="w-20 sm:w-28">Qty (CT)</th><th>Hasil scan</th><th className="w-11"><span className="sr-only">Hapus</span></th></tr>
                </thead>
                <tbody>
                  {rows.map(r => {
                    const lot = r.lot.trim();
                    const s = detail.scanned.get(lot);
                    const err = check.rowErr.get(r.key);
                    const warn = check.rowWarn.get(r.key);
                    return (
                      <tr key={r.key} className={`${ROW} align-top`}>
                        <td className="p-1.5">
                          <input list="order-edit-skus" value={r.lot} onChange={e => setRow(r.key, { lot: e.target.value.toUpperCase() })} placeholder="Kode LOT" aria-label="Kode LOT" className={`${FIELD} ${err ? '!border-2 !border-bad-ink' : ''}`} />
                          {(err || warn) && <div className="mt-0.5 text-note"><Flag tone={err ? 'error' : 'warning'}>{err || warn}</Flag></div>}
                        </td>
                        <td className="p-1.5"><input type="number" inputMode="decimal" min="0" step="0.25" value={r.qty} onChange={e => setRow(r.key, { qty: e.target.value })} aria-label="Qty (CT)" className={FIELD} /></td>
                        <td className="px-1.5 py-3.5 text-mute sm:whitespace-nowrap">{s ? `${fmtQty(scannedCt(lot))} CT · ${s.boxes} box` : '-'}</td>
                        <td className="p-1.5 text-center"><button type="button" onClick={() => removeRow(r.key)} aria-label="Hapus LOT" className="inline-flex h-11 w-11 items-center justify-center border border-bad-ink text-bad-ink hover:bg-soft"><Trash2 size={16} aria-hidden /></button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {check.removedScanned.length > 0 && (
              <Notice tone="warning" className="mt-2">LOT sudah di-scan tapi dihapus dari PO: <strong>{check.removedScanned.join(', ')}</strong> (log scan tetap disimpan).</Notice>
            )}
          </div>

          {check.errors.length > 0 && (
            <Notice tone="error" role="alert"><ul>{check.errors.map(e => <li key={e}>{e}</li>)}</ul></Notice>
          )}

          <div className="grid grid-cols-[1fr_2fr] gap-2.5 pt-1">
            <button type="button" onClick={onClose} disabled={saving} className={ACT_SECONDARY}>Batal</button>
            <button type="button" onClick={save} disabled={saving || check.errors.length > 0} className={ACT_PRIMARY}>
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
