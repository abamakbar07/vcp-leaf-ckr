'use client';
// Query data scan (vcp-op-scan_logs JOIN vcp-op-orders) berdasarkan tanggal kirim from - to, dengan unduh Excel.
import { useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { ToastType } from '@/components/ui/Toast';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { ROW, Section, TABLE, TABLE_BOX, THEAD } from './ui';
import { writeWorkbook } from '@/lib/excel';
import { fetchScanQuery, todayLocal } from '@/lib/orders';
import { SCAN_QUERY_COLUMNS, type ScanQueryCell, type ScanQueryColumn, type ScanQueryRow } from '@/lib/scanQuery';

const PREVIEW_ROWS = 200;

// sv-SE menghasilkan YYYY-MM-DD HH:mm:ss
const fmtWib = (v: string) => new Date(v).toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' });
const cell = (r: ScanQueryRow, c: ScanQueryColumn): ScanQueryCell => {
  const v = r[c];
  return v && (c === 'scanned_at' || c === 'loaded_at') ? fmtWib(String(v)) : v;
};
const NUMERIC = new Set<ScanQueryColumn>(['id', 'gross_weight_kg', 'net_weight_kg', 'moisture', 'aging_days']);
const nf = (v: number) => v.toLocaleString('id-ID', { maximumFractionDigits: 2 });

export default function ScanQuerySection({ notify }: { notify: (msg: string, type?: ToastType) => void }) {
  const [from, setFrom] = useState(() => `${todayLocal().slice(0, 8)}01`);
  const [to, setTo] = useState(() => todayLocal());
  const [progress, setProgress] = useState<string | null>(null); // null = tidak sedang memuat
  const [res, setRes] = useState<{ from: string; to: string; rows: ScanQueryRow[] } | null>(null);

  const run = async () => {
    if (!from || !to) return notify('⚠️ Isi tanggal from dan to.', 'warning');
    if (from > to) return notify('⚠️ Tanggal from tidak boleh setelah tanggal to.', 'warning');
    setProgress('Memuat...'); setRes(null);
    try {
      const rows = await fetchScanQuery(from, to, (done, total) => { if (total) setProgress(`${done}/${total} order`); });
      setRes({ from, to, rows });
    } catch (e) {
      notify(`❌ Gagal query data scan: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setProgress(null); }
  };

  const exportExcel = async () => {
    if (!res) return;
    try {
      const rows = res.rows.map(r => Object.fromEntries(SCAN_QUERY_COLUMNS.map(c => [c, cell(r, c)])));
      await writeWorkbook([{ name: 'Data Scan', rows }], `Data_Scan_${res.from}_sd_${res.to}.xlsx`);
      notify(`✅ Excel (${nf(rows.length)} scan) berhasil diunduh!`, 'success');
    } catch (e) { notify(`❌ Gagal membuat Excel: ${e instanceof Error ? e.message : e}`, 'error'); }
  };

  const sum = (c: 'gross_weight_kg' | 'net_weight_kg') => (res?.rows || []).reduce((t, r) => t + (Number(r[c]) || 0), 0);

  return (
    <Section title="Query Data Scan" note="Semua data scan menurut tanggal kirim order (arrival date), termasuk tanggal awal dan akhir. Jam dalam WIB.">
      <form onSubmit={e => { e.preventDefault(); run(); }} className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <div>
          <label className={FIELD_LABEL} htmlFor="scan-query-from">Dari tanggal</label>
          <input id="scan-query-from" type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className={FIELD} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="scan-query-to">Sampai tanggal</label>
          <input id="scan-query-to" type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={FIELD} />
        </div>
        <button type="submit" disabled={progress !== null} className={`${BTN_PRIMARY} max-sm:col-span-2`}><Search size={16} aria-hidden /> {progress ?? 'Tampilkan'}</button>
        {res && res.rows.length > 0 && <button type="button" onClick={exportExcel} className={`${BTN_SECONDARY} max-sm:col-span-2`}><Download size={16} aria-hidden /> Unduh Excel</button>}
      </form>

      {res && res.rows.length === 0 && <p className="mt-4 text-note text-mute">Tidak ada data scan untuk {res.from} s/d {res.to}.</p>}
      {res && res.rows.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-note text-mute">
            {res.from} s/d {res.to}: <strong className="text-ink">{nf(res.rows.length)} scan</strong> · gross {nf(sum('gross_weight_kg'))} kg · net {nf(sum('net_weight_kg'))} kg
            {res.rows.length > PREVIEW_ROWS && ` · tabel menampilkan ${PREVIEW_ROWS} baris pertama, Excel berisi semuanya`}
          </p>
          <div className={`${TABLE_BOX} max-h-[65vh]`}>
            <table className={TABLE}>
              <thead className={THEAD}><tr>
                {SCAN_QUERY_COLUMNS.map(c => <th key={c} className={NUMERIC.has(c) ? '!text-right' : ''}>{c}</th>)}
              </tr></thead>
              <tbody>
                {res.rows.slice(0, PREVIEW_ROWS).map(r => (
                  <tr key={String(r.id)} className={ROW}>
                    {SCAN_QUERY_COLUMNS.map(c => <td key={c} className={NUMERIC.has(c) ? 'text-right tabular-nums' : ''}>{String(cell(r, c) ?? '-')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Section>
  );
}
