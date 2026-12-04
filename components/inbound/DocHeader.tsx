'use client';
// Header workspace dokumen inbound: identitas Container + DN + Rit dan aksi dokumen
import type { AsnSummary } from '@/lib/inbound';
import { BTN_DANGER, BTN_GHOST, SourceBadge, StatusBadge, TripBadge, fmtDate } from './shared';

interface Props {
  doc: AsnSummary;
  isAdmin: boolean;
  busy: boolean;
  onBack: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}

export default function DocHeader({ doc, isAdmin, busy, onBack, onEdit, onToggleStatus, onDelete }: Props) {
  const legacy = !doc.container_no;
  return (
    <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 mb-3">
      <button onClick={onBack} className="text-xs font-bold text-blue-700 mb-2 min-h-8">← Daftar dokumen</button>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {legacy ? (
            <div className="font-extrabold text-lg text-gray-900 break-all">ASN {doc.asn_no}</div>
          ) : (
            <>
              <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Container</div>
              <div className="font-mono font-extrabold text-lg leading-tight text-gray-900 break-all">{doc.container_no}</div>
              <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mt-1">DN / Surat Jalan</div>
              <div className="font-mono font-bold text-gray-800 break-all">{doc.dn_no}</div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-1 mt-2">
            <TripBadge trip={doc.trip_no} />
            <StatusBadge status={doc.status} />
            <SourceBadge source={doc.input_source} legacy={legacy} />
            <span className="text-xs text-gray-500 ml-1">{fmtDate(doc.asn_date)} · {doc.wh_id}</span>
          </div>
          {doc.notes && <div className="text-xs text-gray-600 mt-1">📝 {doc.notes}</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={onEdit} className={BTN_GHOST}>✏️ Edit</button>
          <button onClick={onToggleStatus} disabled={busy} className={BTN_GHOST}>{doc.status === 'OPEN' ? '🔒 Tutup' : '🔓 Buka lagi'}</button>
          {isAdmin && <button onClick={onDelete} disabled={busy} className={BTN_DANGER}>🗑️ Hapus</button>}
        </div>
      </div>
      {legacy && <p className="mt-2 text-[11px] text-purple-800 bg-purple-50 border border-purple-200 rounded p-2">Dokumen lama berbasis nomor ASN. Klik Edit untuk mengisi Container, DN dan Rit.</p>}
    </div>
  );
}
