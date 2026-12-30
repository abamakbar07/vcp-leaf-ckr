'use client';
// Peringatan scan moving. Fokus sengaja ditaruh di kotak dialog, bukan di tombol: scanner mengirim Enter,
// jadi scan box berikutnya tidak boleh ikut menekan "Tetap simpan".
import { useEffect, useRef, useState } from 'react';
import { ScanIgnoredNote, dropScan } from '@/components/dcc/ui';
import { useDialogScanGuard } from '@/components/scan/scanKeys';
import { StatusIcon } from '@/components/ui/status';
import { ActiveLocationPlate } from './ActiveLocation';
import { FLAG_LABEL, LOCATION_CAPACITY, type MovingBox, type MovingFlag, type MovingScanResponse } from '@/lib/moving';

function detail(f: MovingFlag, b: MovingBox): string {
  switch (f) {
    case 'TUJUAN_BEDA': return `Menurut plan: ${[...new Set(b.dests.map(d => d.dest))].join(' atau ')}`;
    case 'LUAR_PLAN': return `${b.sku} tidak ada di plan ini`;
    case 'SN_LUAR_PLAN': return 'SN ini tidak ada di daftar SN dari admin';
    case 'ASAL_BEDA': return `Menurut IB box ini dari ${b.source_location ?? '-'}`;
    case 'LEBIH_QTY': return `Plan ${b.line_qty} box, ini box ke-${(b.line_done ?? 0) + 1}`;
    case 'TAK_DIKENAL': return 'SKU dan lokasi asal tidak diketahui';
    case 'LOKASI_TAK_DIKENAL': return `${b.dest_location} tidak ada di master lokasi atau tidak aktif`;
    case 'LEWAT_KAPASITAS': return `Lokasi ini jadi ${b.fill} box, batas ${LOCATION_CAPACITY}`;
  }
}

export function ScanWarning({ res, dest, active, busy, cut, onDecide }: {
  res: MovingScanResponse; dest: string;
  /** Lokasi yang aktif di layar; bisa beda dari dest kalau operator sudah pindah lokasi selagi box ini dikirim */
  active: string; busy: boolean;
  /** Scan box berikutnya terpotong saat peringatan ini muncul */
  cut: boolean; onDecide: (keep: boolean, note: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState('');
  const [ignored, setIgnored] = useState(false);
  const dup = res.status === 'DUPLICATE';
  useDialogScanGuard(true, {
    onCancel: () => { if (!busy) onDecide(false, ''); }, onScanIgnored: () => setIgnored(true),
    onScanInField: scan => { setNote(dropScan(scan)); setIgnored(true); },
  });
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" data-dialog>
      <div ref={ref} tabIndex={-1} role="alertdialog" aria-modal="true" aria-label="Peringatan scan" className="max-h-[92vh] w-full max-w-md overflow-y-auto border-t-4 border-on-gold bg-warn p-4 text-on-gold outline-none">
        <ActiveLocationPlate label={dest === active ? 'LOKASI AKTIF' : 'LOKASI BOX INI'} code={dest} />
        <h2 className="mt-3 flex items-center gap-3 text-title font-extrabold"><StatusIcon tone="warning" size={36} />{dup ? 'SN sudah di-scan' : 'Periksa box ini'}</h2>
        <p className="mt-2 font-mono text-body font-bold [overflow-wrap:anywhere]">{res.box.serial_no}</p>
        <p className="text-note">{res.box.sku ?? 'SKU tidak diketahui'} ke {dest}</p>
        {dup ? (
          <p className="mt-3 text-lead">Box ini sudah tercatat di <b>{res.previous_dest}</b>. Pindahkan ke <b>{dest}</b>?</p>
        ) : (
          <>
            <ul className="mt-3 space-y-2">
              {res.box.flags.map(f => (
                <li key={f} className="border-t border-on-gold/40 pt-2">
                  <div className="text-lead font-extrabold">{FLAG_LABEL[f]}</div>
                  <div className="break-words text-body">{detail(f, res.box)}</div>
                </li>
              ))}
            </ul>
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={200} placeholder="Catatan (opsional)" aria-label="Catatan"
              className="mt-3 min-h-12 w-full border-2 border-on-gold bg-[#fff] px-3 text-body font-semibold text-on-gold placeholder:text-[#5c554f]" />
          </>
        )}
        {(cut || ignored) && <ScanIgnoredNote />}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button type="button" disabled={busy} onClick={() => onDecide(false, '')} className="min-h-act border-2 border-on-gold bg-[#fff] px-2 text-lead font-extrabold text-on-gold disabled:opacity-60">Batal</button>
          <button type="button" disabled={busy} onClick={() => onDecide(true, note)} className="min-h-act bg-on-gold px-2 text-lead font-extrabold text-[#fff] disabled:opacity-60">{dup ? 'Pindahkan ke sini' : 'Tetap simpan'}</button>
        </div>
      </div>
    </div>
  );
}
