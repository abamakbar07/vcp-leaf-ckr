'use client';
import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import Modal from '@/components/scanner/Modal';
import type { InboundLog } from '@/lib/inbound';
import { BTN, ExceptionNote, INPUT } from './shared';

interface Props {
  logs: InboundLog[];
  onDelete: (log: InboundLog) => void;
  onClose: () => void;
}

export default function InboundLogsModal({ logs, onDelete, onClose }: Props) {
  const [lot, setLot] = useState('');
  const lots = useMemo(() => Array.from(new Set(logs.map(l => l.lot_code))).sort(), [logs]);
  const rows = useMemo(() => logs.filter(l => !lot || l.lot_code === lot).sort((a, b) => b.id - a.id).slice(0, 200), [logs, lot]);

  return (
    <Modal title="Log Scan Inbound" onClose={onClose}>
      <select value={lot} onChange={e => setLot(e.target.value)} aria-label="LOT" className={`${INPUT} mb-2`}>
        <option value="">Semua LOT (terbaru 200)</option>
        {lots.map(l => <option key={l} value={l}>{l}</option>)}
      </select>
      {rows.length === 0 && <p className="border-t-[3px] border-ink py-6 text-center text-mute">Belum ada scan.</p>}
      <ul className={rows.length ? 'border-t-[3px] border-ink' : ''}>
        {rows.map(l => (
          <li key={l.id} className="flex items-center gap-3 border-b border-line py-2">
            <div className="min-w-0 flex-1 text-note">
              <p className="text-body font-extrabold tabular-nums">{l.lot_code} · {l.case_number}{l.wms_received_at && <span className="ml-2 inline-flex items-center gap-1 text-note text-ok-ink"><Check size={16} strokeWidth={3} aria-hidden />WMS</span>}</p>
              <p className="text-mute tabular-nums">PMRUN {l.pmi_run_no} · {l.net_weight_kg} kg · <span className="font-mono">...{l.serial_number.slice(-8)}</span></p>
              {l.is_exception && <ExceptionNote>{l.exception_reason || 'Exception'}</ExceptionNote>}
            </div>
            <button type="button" onClick={() => onDelete(l)} aria-label={`Hapus ${l.lot_code} ${l.case_number}`} className={`${BTN} flex-none border border-bad-ink text-bad-ink hover:bg-soft`}>Hapus</button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-note text-mute">Exception = LOT di luar SJ, melebihi qty, atau SN ada di dokumen lain.</p>
    </Modal>
  );
}