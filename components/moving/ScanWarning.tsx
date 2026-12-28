'use client';
// Peringatan scan moving. Fokus sengaja ditaruh di kotak dialog, bukan di tombol: scanner mengirim Enter,
// jadi scan box berikutnya tidak boleh ikut menekan "Tetap simpan".
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { ScanIgnoredNote, dropScan } from '@/components/dcc/ui';
import { useDialogScanGuard } from '@/components/scan/scanKeys';
import { FIELD } from '@/components/ui/styles';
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

export function ScanWarning({ res, dest, busy, cut, onDecide }: {
  res: MovingScanResponse; dest: string; busy: boolean;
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
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/50 p-3 sm:items-center">
      <div ref={ref} tabIndex={-1} role="alertdialog" aria-modal="true" aria-label="Peringatan scan" className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-2xl focus:outline-none">
        <div className="flex items-center gap-2 bg-amber-300 px-4 py-3 text-base font-extrabold text-gray-900">
          <AlertTriangle size={20} aria-hidden /> {dup ? 'SN sudah di-scan' : 'Periksa box ini'}
        </div>
        <div className="p-4">
          <div className="break-all font-mono text-xs text-gray-700">{res.box.serial_no}</div>
          <div className="text-xs text-gray-500">{res.box.sku ?? 'SKU tidak diketahui'} ke {dest}</div>
          {dup ? (
            <p className="mt-3 text-sm text-gray-800">Box ini sudah tercatat di <b>{res.previous_dest}</b>. Pindahkan ke <b>{dest}</b>?</p>
          ) : (
            <>
              <ul className="mt-3 space-y-2">
                {res.box.flags.map(f => (
                  <li key={f} className="text-sm">
                    <div className="font-extrabold text-gray-900">{FLAG_LABEL[f]}</div>
                    <div className="break-words text-gray-700">{detail(f, res.box)}</div>
                  </li>
                ))}
              </ul>
              <input value={note} onChange={e => setNote(e.target.value)} maxLength={200} placeholder="Catatan (opsional)" aria-label="Catatan" className={`${FIELD} mt-3 text-base`} />
            </>
          )}
          {(cut || ignored) && <ScanIgnoredNote />}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => onDecide(false, '')} className="min-h-12 rounded-lg border border-gray-300 bg-white text-sm font-bold text-gray-800 hover:bg-gray-100 disabled:opacity-50">Batal</button>
            <button type="button" disabled={busy} onClick={() => onDecide(true, note)} className="min-h-12 rounded-lg bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{dup ? 'Pindahkan ke sini' : 'Tetap simpan'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
