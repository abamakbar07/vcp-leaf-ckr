'use client';
import { useState } from 'react';
import type { ToastType } from '@/components/ui/Toast';
import { STAGE_LABEL, STAGE_ORDER } from '@/lib/stage';
import { EXPORT_MAX_RANGE_DAYS } from '@/config/reportShare';

interface Props {
  defaultDate: string;
  whs: string[];
  defaultWh: string;
  notify: (msg: string, type?: ToastType) => void;
}

// Export Excel rekap pengiriman (per PO + RIT) untuk rentang tanggal, termasuk link report evidence publik
export default function ShipmentExportPanel({ defaultDate, whs, defaultWh, notify }: Props) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [wh, setWh] = useState<string | null>(null);
  const [status, setStatus] = useState('ALL');
  const [busy, setBusy] = useState(false);

  // Default mengikuti filter dashboard sampai user mengubahnya sendiri
  const f = from || defaultDate;
  const t = to || defaultDate;
  const w = wh ?? defaultWh;

  const download = async () => {
    if (!f || !t) return notify('⚠️ Pilih tanggal dulu.', 'warning');
    if (f > t) return notify('⚠️ Tanggal "dari" harus sebelum "sampai".', 'warning');
    setBusy(true);
    notify('⏳ Menyusun Excel rekap pengiriman...', 'warning');
    try {
      const res = await fetch(`/api/reports/shipments/export?${new URLSearchParams({ from: f, to: t, wh: w, status })}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Gagal (${res.status})`);
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `Rekap_Pengiriman_${f}_${t}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      notify('✅ Excel rekap pengiriman berhasil diunduh!', 'success');
    } catch (e) {
      notify(`❌ Gagal export: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  const cls = 'w-full border border-gray-300 rounded-md p-2 bg-white font-semibold text-sm';
  const lbl = 'block text-xs font-bold text-gray-500 mb-1';

  return (
    <section className="bg-white rounded-lg border border-gray-200 shadow-sm p-4 mb-4">
      <h2 className="font-bold text-gray-900 mb-0.5">📥 Export Rekap Pengiriman (Excel)</h2>
      <p className="text-xs text-gray-500 mb-3">
        Sheet <b>Outbound Report</b> (format HMS, 1 baris per box dengan lokasi & aging fumigasi) dan <b>Validation Order</b> (order vs scan per LOT),
        plus rekap 1 baris per PO + RIT: status, waktu tiap tahapan, jumlah foto evidence, dan link report evidence publik (bisa diklik).
        Rentang maksimal {EXPORT_MAX_RANGE_DAYS} hari.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        <div><label className={lbl}>Dari tanggal</label><input type="date" value={f} onChange={e => setFrom(e.target.value)} className={cls} /></div>
        <div><label className={lbl}>Sampai tanggal</label><input type="date" value={t} min={f} onChange={e => setTo(e.target.value)} className={cls} /></div>
        <div><label className={lbl}>Warehouse</label>
          <select value={w} onChange={e => setWh(e.target.value)} className={cls}>
            <option value="ALL">-- SEMUA --</option>{whs.map(x => <option key={x} value={x}>{x}</option>)}
          </select></div>
        <div><label className={lbl}>Status</label>
          <select value={status} onChange={e => setStatus(e.target.value)} className={cls}>
            <option value="ALL">-- SEMUA --</option>{STAGE_ORDER.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select></div>
        <div className="flex items-end">
          <button onClick={download} disabled={busy} className="w-full min-h-10 rounded-md bg-green-700 text-white font-bold text-xs disabled:opacity-60">
            {busy ? '⏳ Menyiapkan...' : '📥 Download Excel'}
          </button>
        </div>
      </div>
    </section>
  );
}
