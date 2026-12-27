/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/apiClient';
import Modal from './Modal';
import { Notify } from './types';

interface Props {
  whId: string;
  orderDate: string;
  lots: string[];
  onClose: () => void;
  onChanged: () => void;
  notify: Notify;
}

interface Row { id: number; serial_number: string; lot_code: string; pmi_run_no: string; case_number: string; net_weight_kg: number }

const LIMIT = 200;

export default function PickingLogsModal({ whId, orderDate, lots, onClose, onChanged, notify }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [lot, setLot] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      // Server membatasi 200 baris terbaru (LIMIT)
      const q = new URLSearchParams({ wh: whId, date: orderDate });
      if (lot) q.set('lot', lot);
      const { rows: data } = await api<{ rows: Row[] }>(`/api/scanner/picking/logs?${q}`);
      setRows(data);
    } catch (err: any) { setError(err.message); }
  }, [whId, orderDate, lot]);

  useEffect(() => { load(); }, [load]);

  const remove = async (id: number) => {
    if (!confirm('Yakin hapus scan picking ini?')) return;
    try {
      await api(`/api/scanner/picking/logs?id=${id}`, { method: 'DELETE' });
      notify('🗑️ Scan picking dihapus!', 'success');
      await load();
      onChanged();
    } catch (err: any) { notify(`❌ Error: ${err.message}`, 'error'); }
  };

  return (
    <Modal title={`Log Picking: ${whId} • ${orderDate}`} onClose={onClose}>
      <select value={lot} onChange={e => { setRows(null); setLot(e.target.value); }}
        className="w-full min-h-tap border-2 border-mute px-3 font-semibold mb-2 bg-white">
        <option value="">Semua LOT (terbaru {LIMIT})</option>
        {lots.map(l => <option key={l} value={l}>{l}</option>)}
      </select>
      <div className="max-h-[55vh] overflow-auto border border-line">
        <table className="w-full text-note whitespace-nowrap">
          <thead className="sticky top-0 bg-soft text-mute shadow-[inset_0_-3px_0_var(--ink)]">
            <tr>
              <th className="p-2 text-left">LOT</th><th className="p-2 text-left">PMRUN</th><th className="p-2 text-left">CASEID</th>
              <th className="p-2 text-left">SN (Last 8)</th><th className="p-2 text-left">KG</th><th className="p-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {error && <tr><td colSpan={6} className="p-3 text-bad-ink">Error: {error}</td></tr>}
            {!error && rows === null && <tr><td colSpan={6} className="p-3 text-center">Loading...</td></tr>}
            {rows && rows.length === 0 && <tr><td colSpan={6} className="p-3 text-center">Belum ada scan.</td></tr>}
            {rows?.map(r => (
              <tr key={r.id} className="border-b border-line">
                <td className="p-2 font-bold">{r.lot_code}</td>
                <td className="p-2 font-mono">{r.pmi_run_no}</td>
                <td className="p-2 font-mono font-bold">{r.case_number}</td>
                <td className="p-2 font-mono text-mute">...{r.serial_number.slice(-8)}</td>
                <td className="p-2">{r.net_weight_kg} kg</td>
                <td className="p-2 text-center">
                  <button onClick={() => remove(r.id)} className="px-3 min-h-tap border border-mute bg-page text-note font-bold text-ink">Hapus</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}