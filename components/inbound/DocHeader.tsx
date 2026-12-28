'use client';
// Kepala workspace dokumen inbound: satu baris identitas (Container, DN, Rit) supaya kolom scan langsung terlihat di HP.
// Rincian + tombol dokumen dibuka dengan mengetuk baris itu; di layar lebar selalu tampil.
import { useState } from 'react';
import { ArrowLeft, ChevronDown, Lock, LockOpen, Pencil, Trash2 } from 'lucide-react';
import type { AsnSummary } from '@/lib/inbound';
import { BTN, BTN_GHOST, StatusBadge, fmtDate, sourceText } from './shared';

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
  const [open, setOpen] = useState(false);
  const legacy = !doc.container_no;
  const facts: [string, string][] = [
    ['Tanggal', fmtDate(doc.asn_date)], ['Gudang', doc.wh_id], ['Rit', doc.trip_no ? String(doc.trip_no) : '-'], ['Asal', sourceText(doc.input_source, legacy)],
  ];
  return (
    <div className="-mx-3 border-b border-line sm:-mx-4">
      <div className="flex min-h-14 items-stretch">
        <button type="button" onClick={onBack} aria-label="Kembali ke daftar dokumen" className="grid w-12 flex-none place-items-center -outline-offset-4 hover:bg-soft"><ArrowLeft size={24} aria-hidden /></button>
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-label={`Rincian ${doc.container_no || doc.asn_no}`}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-3 text-left -outline-offset-4 hover:bg-soft lg:pointer-events-none">
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-lead font-extrabold ${legacy ? '' : 'font-mono'}`}>{doc.container_no || `ASN ${doc.asn_no}`}</span>
            <span className="block truncate text-note text-mute">{legacy ? 'Dokumen lama tanpa nomor container' : `DN ${doc.dn_no}`}{doc.trip_no ? ` · Rit ${doc.trip_no}` : ''}</span>
          </span>
          <StatusBadge status={doc.status} />
          <ChevronDown size={20} aria-hidden className={`flex-none lg:hidden ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <div className={`${open ? '' : 'max-lg:hidden'} px-3 pb-3 sm:px-4`}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-line pt-2 text-note sm:grid-cols-4">
          {facts.map(([k, v]) => <div key={k}><dt className="text-mute">{k}</dt><dd className="font-bold">{v}</dd></div>)}
          {!legacy && <div className="col-span-2 sm:hidden"><dt className="text-mute">DN / Surat Jalan</dt><dd className="font-mono font-bold break-all">{doc.dn_no}</dd></div>}
          {doc.notes && <div className="col-span-full"><dt className="text-mute">Catatan</dt><dd className="font-semibold break-words">{doc.notes}</dd></div>}
        </dl>
        {legacy && <p className="mt-2 text-note">Dokumen lama berbasis nomor ASN. Klik Edit untuk mengisi Container, DN dan Rit.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onEdit} className={BTN_GHOST}><Pencil size={17} aria-hidden />Edit</button>
          <button type="button" onClick={onToggleStatus} disabled={busy} className={BTN_GHOST}>{doc.status === 'OPEN' ? <><Lock size={17} aria-hidden />Tutup dokumen</> : <><LockOpen size={17} aria-hidden />Buka lagi</>}</button>
          {isAdmin && <button type="button" onClick={onDelete} disabled={busy} className={`${BTN} border border-bad-ink text-bad-ink hover:bg-soft`}><Trash2 size={17} aria-hidden />Hapus</button>}
        </div>
      </div>
    </div>
  );
}
