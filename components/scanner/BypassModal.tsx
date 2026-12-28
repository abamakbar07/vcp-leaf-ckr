'use client';
import { useEffect } from 'react';
import Modal from './Modal';
import { useDialogScanGuard } from '@/components/scan/scanKeys';
import { StatusIcon, plainText } from '@/components/ui/status';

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
    <Modal tone="warning" title={<span className="flex items-center gap-3"><StatusIcon tone="warning" size={36} />{plainText(title)}</span>}>
      <p className="text-body font-medium mb-4 whitespace-pre-line [overflow-wrap:anywhere]">{plainText(message)}</p>
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" onClick={onCancel} className="min-h-16 border-[3px] border-on-gold bg-[#fff] text-lead font-extrabold text-on-gold">
          BATAL
        </button>
        <button type="button" onClick={onConfirm} className="min-h-16 border-[3px] border-on-gold bg-on-gold text-lead font-extrabold text-[#fff]">
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
