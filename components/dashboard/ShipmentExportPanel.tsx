'use client';
import { useState } from 'react';
import { Download } from 'lucide-react';
import { Section } from '@/components/dashboard/StatCard';
import { BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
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

  return (
    <Section title="Export rekap pengiriman (Excel)"
      hint={<>Sheet <b>Outbound Report</b> (format HMS, 1 baris per box dengan lokasi dan aging fumigasi), <b>Validation Order</b> (order vs scan per LOT),
        dan rekap 1 baris per PO + RIT: status, waktu tiap tahapan, jumlah foto, dan tautan laporan publik. Maksimal {EXPORT_MAX_RANGE_DAYS} hari.</>}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="min-w-0"><label htmlFor="ship-from" className={FIELD_LABEL}>Dari tanggal</label><input id="ship-from" type="date" value={f} onChange={e => setFrom(e.target.value)} className={FIELD} /></div>
        <div className="min-w-0"><label htmlFor="ship-to" className={FIELD_LABEL}>Sampai tanggal</label><input id="ship-to" type="date" value={t} min={f} onChange={e => setTo(e.target.value)} className={FIELD} /></div>
        <div className="min-w-0"><label htmlFor="ship-wh" className={FIELD_LABEL}>Gudang</label>
          <select id="ship-wh" value={w} onChange={e => setWh(e.target.value)} className={FIELD}>
            <option value="ALL">Semua gudang</option>{whs.map(x => <option key={x} value={x}>{x}</option>)}
          </select></div>
        <div className="min-w-0"><label htmlFor="ship-status" className={FIELD_LABEL}>Status</label>
          <select id="ship-status" value={status} onChange={e => setStatus(e.target.value)} className={FIELD}>
            <option value="ALL">Semua status</option>{STAGE_ORDER.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </select></div>
        <div className="flex items-end max-md:col-span-2">
          <button type="button" onClick={download} disabled={busy} className={`${BTN_SECONDARY} w-full`}>
            <Download size={16} aria-hidden />{busy ? 'Menyiapkan...' : 'Unduh Excel'}
          </button>
        </div>
      </div>
    </Section>
  );
}
