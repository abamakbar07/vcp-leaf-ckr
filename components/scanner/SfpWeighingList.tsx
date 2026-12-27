'use client';
// Daftar record penimbangan box SFP: filter PO / tanggal timbang (WIB) / status, ringkasan, export Excel.
// Daftar lengkap + export dipakai di Dashboard > Outbound; tabel & ringkasan juga dipakai modal penimbangan scanner.
import { useState } from 'react';
import { api } from '@/lib/apiClient';
import { fmtKg, fmtWib, recordCalc, type SfpRecord } from '@/lib/sfpWeighing';

type Note = (msg: string, type: 'success' | 'error' | 'warning') => void;

const todayWib = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });

export function SfpSummary({ rows }: { rows: SfpRecord[] }) {
  const ok = rows.filter(r => r.status === 'OK').length;
  const box = (label: string, val: number, cls: string) => (
    <div className={`rounded-lg border p-2 text-center ${cls}`}>
      <div className="text-note font-bold uppercase">{label}</div>
      <div className="text-lg font-extrabold tabular-nums">{val}</div>
    </div>
  );
  return (
    <div className="grid grid-cols-3 gap-2">
      {box('Total Box', rows.length, 'border-line bg-soft text-ink')}
      {box('OK', ok, 'border-green-200 bg-green-50 text-ok-ink')}
      {box('NOT OK', rows.length - ok, rows.length - ok > 0 ? 'border-red-300 bg-red-50 text-bad-ink' : 'border-line bg-soft text-mute')}
    </div>
  );
}

export function SfpRecordTable({ rows, showPo = true, onDelete }: { rows: SfpRecord[]; showPo?: boolean; onDelete?: (r: SfpRecord) => void }) {
  if (rows.length === 0) return <p className="text-center text-note text-mute py-4">Belum ada data penimbangan.</p>;
  return (
    <div className="max-h-[45vh] overflow-auto border border-line">
      <table className="w-full text-note text-left whitespace-nowrap">
        <thead className="sticky top-0 bg-soft text-mute shadow-[inset_0_-3px_0_var(--ink)]">
          <tr>
            {showPo && <th className="p-1.5">PO</th>}
            <th className="p-1.5">Serial No</th><th className="p-1.5 text-right">Net</th><th className="p-1.5 text-right">Actual</th>
            <th className="p-1.5 text-right">Act. Net</th><th className="p-1.5 text-right">GAP</th><th className="p-1.5 text-right">GAP %</th>
            <th className="p-1.5">Status</th><th className="p-1.5">Waktu / Oleh</th>{onDelete && <th className="p-1.5" />}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const c = recordCalc(r);
            const bad = r.status !== 'OK';
            return (
              <tr key={r.id} className={`border-b ${bad ? 'bg-red-50 text-bad-ink' : ''}`}>
                {showPo && <td className="p-1.5 font-semibold">{r.po_number}<div className="text-note text-mute">{r.arrival_date || "-"} · {r.arrival_time.slice(0, 5)}</div></td>}
                <td className="p-1.5 font-mono">{r.serial_number}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(Number(r.net_weight_kg))}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(Number(r.actual_weight_kg))}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(c?.actualNetWeight)}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(c?.gap)}</td>
                <td className="p-1.5 text-right tabular-nums">{fmtKg(c?.gapPct)}%</td>
                <td className="p-1.5">
                  <span className={`inline-block px-1.5 py-0.5 rounded font-extrabold ${bad ? 'bg-red-600 text-white' : 'bg-green-100 text-green-900'}`}>{r.status}</span>
                </td>
                <td className="p-1.5">{fmtWib(r.weighed_at)}<div className="text-note text-mute">{r.weighed_by || '-'}</div></td>
                {onDelete && (
                  <td className="p-1.5">
                    <button onClick={() => onDelete(r)} className="px-2 min-h-tap border border-mute bg-page text-note font-bold text-ink">Hapus</button>
                  </td>
                )}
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

  const cls = 'w-full border border-line p-2 bg-white font-semibold text-sm';
  const lbl = 'block text-note font-semibold text-mute mb-1';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="col-span-2 md:col-span-1"><label className={lbl}>No. PO</label>
          <input value={po} onChange={e => setPo(e.target.value)} placeholder="Semua PO" className={cls} /></div>
        <div><label className={lbl}>Tgl order dari</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={cls} /></div>
        <div><label className={lbl}>Sampai</label><input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={cls} /></div>
        <div className="col-span-2 md:col-span-1"><label className={lbl}>Status</label>
          <select value={status} onChange={e => setStatus(e.target.value)} className={cls}>
            <option value="">-- SEMUA --</option><option value="OK">OK</option><option value="NOT OK">NOT OK</option>
          </select></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={load} disabled={busy} className="min-h-tap bg-gray-900 text-white text-note font-bold disabled:opacity-60">
          {busy ? 'Memuat...' : 'Tampilkan'}
        </button>
        <button onClick={doExport} disabled={exporting || !rows?.length} className="min-h-tap bg-ink text-page text-note font-bold disabled:opacity-50">
          {exporting ? 'Menyiapkan...' : 'Export Excel'}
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
