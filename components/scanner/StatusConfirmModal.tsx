'use client';
import { ACT_PRIMARY, ACT_SECONDARY } from '@/components/ui/styles';
import Modal from './Modal';

interface Props {
  label: string;          // "GROUPING" / "QC"
  po: string;
  rit: string;
  next: boolean;          // true = tandai selesai, false = batalkan
  checkerName: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function StatusConfirmModal({ label, po, rit, next, checkerName, busy, onConfirm, onCancel }: Props) {
  const now = new Date().toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <Modal title={next ? `${label} selesai?` : `Batalkan ${label}?`}>
      <div className="text-body space-y-1 mb-4">
        <div><strong>PO:</strong> {po}</div>
        <div><strong>RIT:</strong> {rit}</div>
        {next ? (
          <>
            <div><strong>Waktu tercatat:</strong> {now}</div>
            <div><strong>Oleh:</strong> {checkerName.trim() || 'anon'}</div>
          </>
        ) : (
          <div className="font-semibold text-bad-ink">Status dan timestamp {label} untuk PO ini akan dihapus.</div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <button onClick={onCancel} disabled={busy} className={ACT_SECONDARY}>
          BATAL
        </button>
        <button onClick={onConfirm} disabled={busy} className={ACT_PRIMARY}>
          {busy ? 'Menyimpan...' : next ? 'YA, SELESAI' : 'YA, BATALKAN'}
        </button>
      </div>
    </Modal>
  );
}