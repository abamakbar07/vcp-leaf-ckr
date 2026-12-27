'use client';
// Scan yang masih menunggu dikirim + scan yang gagal tersimpan. Yang gagal tetap tampil (juga setelah halaman dimuat ulang)
// sampai berhasil dikirim ulang atau dihapus operator.
import { useCallback, useEffect, useState } from 'react';

export interface FailedScan<C = unknown> {
  id: string;
  raw: string;
  /** Teks box yang dikenali operator, mis. SN */
  label: string;
  reason: string;
  /** Konteks saat scan (PO + RIT, lokasi, dokumen). Kirim ulang harus memakai ini, bukan pilihan di layar. */
  ctx: C;
  at: string;
}

export function useFailedScans<C>(storageKey: string) {
  const [state, setState] = useState<{ key: string; items: FailedScan<C>[] }>({ key: '', items: [] });
  useEffect(() => {
    let items: FailedScan<C>[] = [];
    try { items = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch { /* isi rusak: mulai kosong */ }
    // Gagal yang tercatat sebelum pembacaan ini selesai tidak boleh tertimpa
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(cur => ({ key: storageKey, items: cur.key === storageKey ? cur.items : Array.isArray(items) ? items : [] }));
  }, [storageKey]);

  // localStorage adalah sumbernya, jadi tetap tercatat walau komponen sudah ditutup saat jawaban datang
  const change = useCallback((fn: (items: FailedScan<C>[]) => FailedScan<C>[]) => {
    let cur: FailedScan<C>[] = [];
    try { const v = JSON.parse(localStorage.getItem(storageKey) || '[]'); if (Array.isArray(v)) cur = v; } catch { /* abaikan */ }
    const next = fn(cur);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* penyimpanan penuh: tetap tampil di layar */ }
    setState({ key: storageKey, items: next });
  }, [storageKey]);

  /** Mengembalikan id catatan. Scan yang sama (raw + ctx) diganti, bukan digandakan. */
  const add = useCallback((f: Omit<FailedScan<C>, 'id' | 'at'>) => {
    const at = new Date().toISOString();
    const id = `${at}-${Math.random().toString(36).slice(2, 8)}`;
    change(items => [...items.filter(i => !(i.raw === f.raw && JSON.stringify(i.ctx) === JSON.stringify(f.ctx))),
      { ...f, id, at }]);
    return id;
  }, [change]);
  const remove = useCallback((id: string) => change(items => items.filter(i => i.id !== id)), [change]);
  return { failed: state.key === storageKey ? state.items : [], add, remove };
}

/** Peringatan browser saat halaman ditutup / dimuat ulang padahal masih ada scan yang belum terkirim */
export function useUnsentWarning(waiting: number) {
  useEffect(() => {
    if (waiting <= 0) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [waiting]);
}

export default function ScanBacklog<C>({ waiting, failed, onRetry, onRemove, describe }: {
  waiting: number;
  failed: FailedScan<C>[];
  onRetry: (f: FailedScan<C>) => void;
  onRemove: (id: string) => void;
  /** Keterangan tujuan scan, mis. "PO 123 · 09:00" */
  describe?: (ctx: C) => string;
}) {
  if (waiting <= 0 && failed.length === 0) return null;
  return (
    <div className="mb-3 space-y-2">
      {waiting > 0 && (
        <div role="status" className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-sm font-bold text-blue-900">
          {waiting} scan sedang dikirim
        </div>
      )}
      {failed.length > 0 && (
        <div role="alert" className="rounded-lg border-2 border-red-600 bg-red-50 p-3 text-red-900">
          <p className="font-extrabold">{failed.length} box BELUM tersimpan</p>
          <ul className="mt-2 space-y-2">
            {failed.map(f => (
              <li key={f.id} className="flex flex-wrap items-center gap-2 border-t border-red-200 pt-2">
                <span className="min-w-0 flex-1 basis-40 text-sm">
                  <strong className="block break-words font-mono">{f.label}</strong>
                  {describe && <span className="block text-xs">{describe(f.ctx)}</span>}
                  <span className="block text-xs">{f.reason}</span>
                </span>
                <button type="button" onClick={() => onRetry(f)} className="min-h-11 rounded-lg bg-red-700 px-3 text-sm font-bold text-white">Kirim ulang</button>
                <button type="button" onClick={() => onRemove(f.id)} aria-label={`Hapus ${f.label} dari daftar`} className="min-h-11 rounded-lg border border-red-300 bg-white px-3 text-sm font-bold text-red-900">Hapus</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
