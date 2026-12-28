/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/apiClient';
import Modal from './Modal';
import { Notify } from './types';

interface Props {
  po: string;
  rit: string;
  onClose: () => void;
  onChanged: () => void; // refresh progress PO setelah hapus
  notify: Notify;
}

interface LogRow { id: number; serial_number: string; lot_code: string; pmi_run_no: string; case_number: string; net_weight_kg: number }

export default function LogsModal({ po, rit, onClose, onChanged, notify }: Props) {
  const [logs, setLogs] = useState<LogRow[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const { logs: data } = await api<{ logs: LogRow[] }>(`/api/scanner/scans?${new URLSearchParams({ po, rit })}`);
      setLogs(data);
    } catch (err: any) { setError(err.message); }
  }, [po, rit]);

  useEffect(() => { load(); }, [load]);

  const remove = async (id: number) => {
    if (!confirm('Yakin hapus scan item ini?\nData timbang SFP box ini (kalau ada) ikut terhapus.')) return;
    try {
      await api(`/api/scanner/scans?id=${id}`, { method: 'DELETE' });
      notify('🗑️ Scan dihapus!', 'success');
      await load();
      onChanged();
    } catch (err: any) { notify(`❌ Error: ${err.message}`, 'error'); }
  };

  return (
    <Modal title={`Log Scan PO: ${po}`} onClose={onClose}>
      <div className="max-h-[60vh] overflow-auto border border-line">
        <table className="w-full text-note whitespace-nowrap">
          <thead className="sticky top-0 bg-soft text-mute shadow-[inset_0_-3px_0_var(--ink)]">
            <tr><th className="p-2 text-left">LOT</th><th className="p-2 text-left">PMRUN</th><th className="p-2 text-left">CASEID</th><th className="p-2 text-left">SN (Last 8)</th><th className="p-2 text-left">KG</th><th className="p-2">Aksi</th></tr>
          </thead>
          <tbody>
            {error && <tr><td colSpan={6} className="p-3 text-bad-ink">Error: {error}</td></tr>}
            {!error && logs === null && <tr><td colSpan={6} className="p-3 text-center">Loading...</td></tr>}
            {logs && logs.length === 0 && <tr><td colSpan={6} className="p-3 text-center">Belum ada scan.</td></tr>}
            {logs?.map(l => (
              <tr key={l.id} className="border-b border-line">
                <td className="p-2 font-bold">{l.lot_code}</td>
                <td className="p-2 font-mono">{l.pmi_run_no}</td>
                <td className="p-2 font-mono font-bold">{l.case_number}</td>
                <td className="p-2 font-mono text-mute">...{l.serial_number.slice(-8)}</td>
                <td className="p-2">{l.net_weight_kg} kg</td>
                <td className="p-2 text-center">
                  <button onClick={() => remove(l.id)} className="px-3 min-h-tap border border-mute bg-page text-note font-bold text-ink">Hapus</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}