'use client';
// Dialog batalkan hitungan yang masih Sedang (tidak jadi counting). Hitungan tetap tersimpan sebagai Batal untuk audit,
// status lokasi kembali ke Belum (atau Selesai kalau sebelumnya sudah pernah selesai).
import { useState } from 'react';
import { api } from '@/lib/apiClient';
import { ConfirmDialog, dropScan, type Notify } from './ui';

export function VoidCountDialog({ target, notify, onClose, onDone }: {
  target: { countId: number; locationId: string } | null; notify: Notify; onClose: () => void; onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) { setReason(''); onClose(); } };
  const run = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api(`/api/dcc/counts/${target.countId}/void`, { method: 'POST', json: { reason } });
      notify(`Hitungan ${target.locationId} dibatalkan.`, 'success');
      setReason('');
      onDone();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog open={!!target} title={`Batalkan hitungan ${target?.locationId ?? ''}?`} confirmLabel="Ya, batalkan" danger busy={busy}
      body="Hasil scan yang sudah masuk diabaikan dan lokasi kembali ke status sebelumnya. Riwayat batal tetap tercatat."
      onConfirm={run} onClose={close} onScanInField={scan => setReason(dropScan(scan))}>
      <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="Alasan (opsional)" aria-label="Alasan batal"
        className="mt-3 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900" />
    </ConfirmDialog>
  );
}
