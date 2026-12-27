'use client';
import { useEffect } from 'react';
import Modal from './Modal';
import { useDialogScanGuard } from '@/components/scan/scanKeys';

interface Props {
  title?: string;
  confirmLabel?: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Barcode di-scan saat modal terbuka: tidak diproses */
  onScanIgnored?: () => void;
}

// Persetujuan wajib DIKETUK: scanner mengirim Enter di akhir barcode, jadi Enter tidak pernah menyetujui. Esc = BATAL.
export default function BypassModal({ title = '⚠️ DUPLICATE SN DETECTED', confirmLabel = 'BYPASS', message, onConfirm, onCancel, onScanIgnored }: Props) {
  useDialogScanGuard(true, { onCancel, onScanIgnored, tapOnly: true });
  useEffect(() => { (document.activeElement as HTMLElement | null)?.blur(); }, []);

  return (
    <Modal title={<span className="text-orange-700">{title}</span>} accent="border-orange-500">
      <p className="text-base text-gray-700 mb-4 leading-snug whitespace-pre-line break-words">{message}</p>
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 min-h-14 rounded-lg border-2 border-gray-300 bg-white font-bold">
          BATAL
        </button>
        <button type="button" onClick={onConfirm} className="flex-1 min-h-14 rounded-lg bg-orange-400 text-gray-900 font-bold">
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
