/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { fetchScanLogs, findOrdersByPo } from '@/lib/orders';
import { writeWorkbook } from '@/lib/excel';
import { sfpCols } from '@/lib/dashboardExport';
import { BTN_PRIMARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import { CheckLabel, LINK_BTN, Section } from './ui';

interface Props {
  orders: any[];
  notify: (msg: string, type?: ToastType) => void;
}

const keyOf = (o: any) => `${o.po_number}___${o.arrival_time}`;

export default function ExportSection({ orders, notify }: Props) {
  const [date, setDate] = useState('');
  const [rit, setRit] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState(false);
  const [manualPo, setManualPo] = useState('');
  const [busyXls, setBusyXls] = useState(false);

  const dates = useMemo(() => Array.from(new Set(orders.map(o => o.arrival_date))).sort().reverse(), [orders]);
  const rits = useMemo(() => Array.from(new Set(orders.filter(o => !date || o.arrival_date === date).map(o => o.arrival_time))).sort(), [orders, date]);
  const visible = useMemo(() => orders.filter(o => (!date || o.arrival_date === date) && (!rit || o.arrival_time === rit)), [orders, date, rit]);

  // Filter berubah -> otomatis centang semua PO yang tampil (sama seperti versi lama)
  useEffect(() => { setSelected(new Set(visible.map(keyOf))); }, [visible]);

  const allVisibleChecked = visible.length > 0 && visible.every(o => selected.has(keyOf(o)));
  const toggleAll = (on: boolean) => setSelected(prev => {
    const n = new Set(prev);
    visible.forEach(o => (on ? n.add(keyOf(o)) : n.delete(keyOf(o))));
    return n;
  });
  const toggleOne = (k: string, on: boolean) => setSelected(prev => { const n = new Set(prev); if (on) n.add(k); else n.delete(k); return n; });

  const exportExcel = async () => {
    const typedPo = manualPo.trim();
    if (manual && !typedPo) return notify('⚠️ Ketik atau Scan Nomor PO terlebih dahulu!', 'warning');
    if (!manual && selected.size === 0) return notify('⚠️ Pilih minimal 1 PO untuk di-export.', 'warning');

    setBusyXls(true);
    notify('⏳ Mengambil data scan log...', 'warning');
    try {
      // Manual: PO bisa di luar rentang yang dimuat, jadi tanggal & WH diambil dari database (semua RIT)
      const picked = manual ? await findOrdersByPo(typedPo) : orders.filter(o => selected.has(keyOf(o)));
      const orderOf = new Map(picked.map(o => [keyOf(o), o] as const));
      const poList = manual ? [typedPo] : Array.from(new Set(picked.map(o => String(o.po_number))));
      let logs = await fetchScanLogs(poList);
      if (!manual) logs = logs.filter(l => orderOf.has(keyOf(l)));
      logs.sort((a, b) => String(b.scanned_at).localeCompare(String(a.scanned_at)));
      if (logs.length === 0) return notify('⚠️ Tidak ada data scan untuk di-export.', 'warning');

      const rows = logs.map((l, i) => {
        const o = orderOf.get(keyOf(l));
        return {
          'No': i + 1,
          'No. PO': l.po_number,
          'WH': o ? o.wh_id || 'WH01' : '-',
          'Tanggal Kirim': o?.arrival_date || '-',
          'RIT (ETA)': l.arrival_time,
          'Serial Number': l.serial_number,
          'Kode LOT': l.lot_code,
          'PMRUN': l.pmi_run_no,
          'CASE ID': l.case_number,
          'Berat Gross (kg)': l.gross_weight_kg,
          'Berat Net (kg)': l.net_weight_kg,
          ...sfpCols(l),
          'Bypass': l.is_bypassed ? 'YA' : 'TIDAK',
          'Status Muat': l.is_loaded ? 'SUDAH MUAT' : 'BELUM MUAT',
          'Scan Oleh': l.scanned_by || 'Operator',
          'Waktu Scan': new Date(l.scanned_at).toLocaleString('id-ID'),
        };
      });
      const label = poList.length === 1 ? poList[0] : `Multi_${picked.length}PO`;
      const days = picked.map(o => o.arrival_date).filter(Boolean).sort();
      const range = days.length === 0 ? '' : days[0] === days[days.length - 1] ? `_${days[0]}` : `_${days[0]}_sd_${days[days.length - 1]}`;
      await writeWorkbook([{ name: 'Detail Scan', rows }], `Laporan_Scan_${label}${range}.xlsx`);
      notify(`✅ Laporan Excel (${rows.length} scan) berhasil diunduh!`, 'success');
    } catch (err: any) { notify(`❌ Error Export: ${err.message}`, 'error'); }
    finally { setBusyXls(false); }
  };

  return (
    <Section title="Export Scan Log" note="Unduh data scan per PO ke Excel."
      actions={
        <button type="button" onClick={() => setManual(v => !v)} className={LINK_BTN}>{manual ? 'Pilih dari daftar' : 'Input Manual PO?'}</button>
      }>
      {!manual ? (
        <>
          <div className="mb-2 grid grid-cols-2 gap-2">
            <div>
              <label className={FIELD_LABEL} htmlFor="ex-date">Tanggal</label>
              <select id="ex-date" value={date} onChange={e => { setDate(e.target.value); setRit(''); }} className={FIELD}>
                <option value="">Semua tanggal</option>
                {dates.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className={FIELD_LABEL} htmlFor="ex-rit">RIT / jam</label>
              <select id="ex-rit" value={rit} onChange={e => setRit(e.target.value)} className={FIELD}>
                <option value="">Semua RIT</option>
                {rits.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 text-note">
            <CheckLabel checked={allVisibleChecked} onChange={toggleAll}>Pilih semua yang tampil</CheckLabel>
            <span className="text-mute"><strong className="text-ink">{selected.size}</strong> dari {orders.length} PO dipilih</span>
          </div>
          <div className="max-h-56 overflow-y-auto border-y border-line">
            {visible.length === 0 && <p className="py-4 text-center text-note text-mute">Tidak ada PO untuk filter ini.</p>}
            {visible.map(o => (
              <label key={keyOf(o)} className="flex min-h-tap cursor-pointer flex-wrap items-center gap-x-3 border-b border-line px-2 py-1 last:border-b-0 hover:bg-soft lg:min-h-9">
                <input type="checkbox" checked={selected.has(keyOf(o))} onChange={e => toggleOne(keyOf(o), e.target.checked)} className="h-5 w-5 accent-gray-900" />
                <span className="text-note font-extrabold tabular-nums">{o.po_number}</span>
                <span className="ml-auto text-note text-mute tabular-nums">{o.wh_id || 'WH01'} · {o.arrival_date} · {o.arrival_time} · {o.blend_code || '-'}</span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <div>
          <label className={FIELD_LABEL} htmlFor="ex-po">Nomor PO</label>
          <input id="ex-po" type="text" value={manualPo} onChange={e => setManualPo(e.target.value)} placeholder="Ketik Nomor PO Manual / Scan Barcode..." className={FIELD} />
        </div>
      )}

      <button type="button" onClick={exportExcel} disabled={busyXls} className={`${BTN_PRIMARY} mt-3 max-sm:w-full`}>
        <Download size={16} aria-hidden /> {busyXls ? 'Menyiapkan...' : 'Unduh Excel'}
      </button>
    </Section>
  );
}
