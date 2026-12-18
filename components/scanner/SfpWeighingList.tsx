'use client';
// Daftar record penimbangan box SFP: filter PO / tanggal timbang (WIB) / status, ringkasan, export Excel.
// Dipakai di modal penimbangan (tab Riwayat, scanner) dan di Dashboard > Outbound.
import { useState } from 'react';
import { api } from '@/lib/apiClient';
import { fmtKg, fmtWib, recordCalc, type SfpRecord } from '@/lib/sfpWeighing';

type Note = (msg: string, type: 'success' | 'error' | 'warning') => void;

const todayWib = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });

export function SfpSummary({ rows }: { rows: SfpRecord[] }) {
  const ok = rows.filter(r => r.status === 'OK').length;
  const box = (label: string, val: number, cls: string) => (
    <div className={`rounded-lg border p-2 text-center ${cls}`}>
      <div className="text-[10px] font-bold uppercase">{label}</div>
      <div className="text-lg font-extrabold tabular-nums">{val}</div>
    </div>
  );
  return (
    <div className="grid grid-cols-3 gap-2">
      {box('Total Box', rows.length, 'border-gray-200 bg-gray-50 text-gray-800')}
      {box('OK', ok, 'border-green-200 bg-green-50 text-green-800')}
      {box('NOT OK', rows.length - ok, rows.length - ok > 0 ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200 bg-gray-50 text-gray-500')}
    </div>
  );
}

export function SfpRecordTable({ rows, showPo = true }: { rows: SfpRecord[]; showPo?: boolean }) {
  if (rows.length === 0) return <p className="text-center text-xs text-gray-400 py-4">Belum ada data penimbangan.</p>;
  return (
    <div className="max-h-[45vh] overflow-auto border border-gray-200 rounded-lg">
      <table className="w-full text-[11px] text-left whitespace-nowrap">
        <thead className="bg-gray-900 text-white sticky top-0">
          <tr>
            {showPo && <th className="p-1.5">PO</th>}
            <th className="p-1.5">Serial No</th><th className="p-1.5 text-right">Net</th><th className="p-1.5 text-right">Actual</th>
            <th className="p-1.5 text-right">Act. Net</th><th className="p-1.5 text-right">GAP</th><th className="p-1.5 text-right">GAP %</th>
            <th className="p-1.5">Status</th><th className="p-1.5">DN</th><th className="p-1.5">Waktu / Oleh</th><th className="p-1.5">Foto</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const c = recordCalc(r);
            const bad = r.status !== 'OK';
            return (
              <tr key={r.id} className={`border-b ${bad ? 'bg-red-50 text-red-800' : ''}`}>
                {showPo && <td className="p-1.5 font-semibold">{r.po_number}<div className="text-[10px] text-gray-500">{r.arrival_time}</div></td>}
                <td className="p-1.5 font-mono">{r.serial_number}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(Number(r.net_weight_kg))}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(Number(r.actual_weight_kg))}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(c?.actualNetWeight)}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(c?.gap)}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(c?.gapPct)}%</td>
                <td className="p-1.5">
                  <span className={`inline-block px-1.5 py-0.5 rounded font-extrabold ${bad ? 'bg-red-600 text-white' : 'bg-green-100 text-green-900'}`}>{r.status}</span>
                </td>
                <td className="p-1.5">{r.dn_number}</td>
                <td className="p-1.5">{fmtWib(r.weighed_at)}<div className="text-[10px] text-gray-500">{r.weighed_by || '-'}</div></td>
                <td className="p-1.5 space-x-1">
                  {r.photo_weighing_url && <a href={r.photo_weighing_url} target="_blank" rel="noreferrer" className="text-blue-700 underline">Timbang</a>}
                  {r.photo_bottom_url && <a href={r.photo_bottom_url} target="_blank" rel="noreferrer" className="text-blue-700 underline">Bottom</a>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function SfpWeighingList({ defaultPo = '', notify }: { defaultPo?: string; notify: Note }) {
  const [po, setPo] = useState(defaultPo);
  const [from, setFrom] = useState(defaultPo ? '' : todayWib());
  const [to, setTo] = useState(defaultPo ? '' : todayWib());
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<SfpRecord[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Filter yang sedang tampil juga dipakai export (export mengikuti daftar di layar)
  const [shown, setShown] = useState('');

  const load = async () => {
    if (!po.trim() && !from && !to) return notify('⚠️ Isi No. PO atau tanggal dulu.', 'warning');
    if (from && to && from > to) return notify('⚠️ Tanggal "dari" harus sebelum "sampai".', 'warning');
    const q = new URLSearchParams();
    if (po.trim()) q.set('po', po.trim());
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    if (status) q.set('status', status);
    setBusy(true);
    try {
      const res = await api<{ rows: SfpRecord[]; truncated: boolean }>(`/api/scanner/sfp-weighing?${q}`);
      setRows(res.rows);
      setShown(q.toString());
      if (res.truncated) notify('⚠️ Data terlalu banyak, hanya 5.000 baris terbaru yang ditampilkan. Persempit filter.', 'warning');
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  const doExport = async () => {
    if (!rows?.length) return notify('⚠️ Tidak ada data untuk di-export.', 'warning');
    setExporting(true);
    try {
      const res = await fetch(`/api/reports/sfp-weighing/export?${shown}`, { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Gagal (${res.status})`);
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'Rpt_Outbound_SFP.xlsx';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      notify('✅ Excel penimbangan berhasil diunduh!', 'success');
    } catch (e) {
      notify(`❌ Gagal export: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setExporting(false); }
  };

  const cls = 'w-full border border-gray-300 rounded-md p-2 bg-white font-semibold text-sm';
  const lbl = 'block text-xs font-bold text-gray-500 mb-1';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="col-span-2 md:col-span-1"><label className={lbl}>No. PO</label>
          <input value={po} onChange={e => setPo(e.target.value)} placeholder="Semua PO" className={cls} /></div>
        <div><label className={lbl}>Tgl timbang dari</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={cls} /></div>
        <div><label className={lbl}>Sampai</label><input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={cls} /></div>
        <div className="col-span-2 md:col-span-1"><label className={lbl}>Status</label>
          <select value={status} onChange={e => setStatus(e.target.value)} className={cls}>
            <option value="">-- SEMUA --</option><option value="OK">OK</option><option value="NOT OK">NOT OK</option>
          </select></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={load} disabled={busy} className="min-h-10 rounded-md bg-gray-900 text-white text-xs font-bold disabled:opacity-60">
          {busy ? '⏳ Memuat...' : '🔍 Tampilkan'}
        </button>
        <button onClick={doExport} disabled={exporting || !rows?.length} className="min-h-10 rounded-md bg-green-700 text-white text-xs font-bold disabled:opacity-50">
          {exporting ? '⏳ Menyiapkan...' : '📥 Export Excel'}
        </button>
      </div>
      {rows && (
        <>
          <SfpSummary rows={rows} />
          <SfpRecordTable rows={rows} />
        </>
      )}
    </div>
  );
}
