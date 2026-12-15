'use client';
import { useCallback, useEffect, useState } from 'react';
import { copyFromPromise, copyText } from '@/lib/clipboard';
import { MIN_EVIDENCE_PHOTOS } from '@/config/reportShare';

export type ReportTarget =
  | { scope: 'order'; po_number: string; arrival_time: string }
  | { scope: 'dispatch'; dispatch_id?: number | null; wh_id?: string; arrival_date?: string; arrival_time?: string }
  | { scope: 'dock'; dock_arrival_id: number };

type NotifyFn = (msg: string, type: 'success' | 'error' | 'warning') => void;

interface Status { eligible: boolean; photoCount: number; reason: string | null; url: string | null }
interface Result { url: string; message: string; waUrl: string }

interface Props {
  target: ReportTarget;
  notify: NotifyFn;
  /** Ubah nilai ini (mis. setelah upload foto) supaya status tombol dicek ulang */
  refreshKey?: number | string;
  label?: string;
  className?: string;
  /** Dipanggil setelah link berhasil dibuat / dipakai ulang */
  onGenerated?: (r: Result) => void;
}

const toQuery = (t: ReportTarget) =>
  new URLSearchParams(Object.entries(t).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();

// Tombol "Generate Report": buat/pakai link publik, susun pesan WA, salin ke clipboard. Aktif hanya kalau sudah ada foto evidence.
export default function GenerateReportButton({ target, notify, refreshKey, label = '📤 Buat Laporan', className = '', onGenerated }: Props) {
  const query = toQuery(target);
  const [status, setStatus] = useState<Status | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch(`/api/reports/share?${query}`, { cache: 'no-store' });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || j.reason || 'Gagal cek status');
      setStatus({ eligible: !!j.eligible, photoCount: j.photoCount || 0, reason: j.reason || null, url: j.url || null });
    } catch (e) {
      setStatus({ eligible: false, photoCount: 0, reason: e instanceof Error ? e.message : 'Gagal cek status', url: null });
    } finally { setChecking(false); }
  }, [query]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setResult(null); setCopyFailed(false); check(); }, [check, refreshKey]);

  const generate = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setCopyFailed(false);
    const req: Promise<Result> = fetch('/api/reports/share', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(target),
    }).then(async res => {
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
      return j as Result;
    });
    // Clipboard dipanggil langsung di event klik (syarat Safari iOS), isinya menyusul setelah request selesai
    const copied = copyFromPromise(req.then(r => r.message));
    try {
      const r = await req;
      setResult(r);
      setStatus(s => (s ? { ...s, url: r.url } : s));
      onGenerated?.(r);
      if (await copied) notify('✅ Tersalin! Pesan laporan siap ditempel ke WhatsApp.', 'success');
      else { setCopyFailed(true); notify('⚠️ Tautan dibuat, tapi gagal menyalin otomatis. Tekan "Salin pesan".', 'warning'); }
    } catch (err) {
      notify(`❌ ${err instanceof Error ? err.message : 'Gagal membuat laporan'}`, 'error');
      check();
    } finally { setBusy(false); }
  };

  const copyAgain = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!result) return;
    if (await copyText(result.message)) { setCopyFailed(false); notify('✅ Tersalin!', 'success'); }
    else notify('❌ Clipboard tidak tersedia. Salin manual dari kotak di bawah.', 'error');
  };

  const disabled = checking || busy || !status?.eligible;
  const hint = checking ? 'Mengecek foto bukti...'
    : status?.eligible ? `${status.photoCount} foto bukti${status.url ? ' · tautan sudah ada (dipakai ulang)' : ''}`
    : status?.reason || `Unggah minimal ${MIN_EVIDENCE_PHOTOS} foto bukti dulu.`;

  return (
    <div className={`w-full ${className}`} onClick={e => e.stopPropagation()}>
      <button
        type="button" onClick={generate} disabled={disabled}
        title={!status?.eligible ? hint : undefined}
        className="w-full min-h-11 rounded-md bg-emerald-700 text-white text-xs font-bold disabled:bg-gray-300 disabled:text-gray-600 disabled:cursor-not-allowed"
      >
        {busy ? '⏳ Menyiapkan laporan...' : label}
      </button>
      <p className={`mt-1 text-[11px] ${status?.eligible || checking ? 'text-gray-500' : 'text-orange-700 font-semibold'}`}>{hint}</p>

      {result && (
        <div className="mt-2 grid grid-cols-3 gap-2">
          <a href={result.waUrl} target="_blank" rel="noopener noreferrer"
            className="col-span-3 sm:col-span-1 min-h-10 inline-flex items-center justify-center rounded-md bg-green-600 text-white text-xs font-bold">
            💬 Bagikan ke WhatsApp
          </a>
          <button type="button" onClick={copyAgain} className="min-h-10 rounded-md border border-gray-300 bg-white text-xs font-bold text-gray-800">📋 Salin pesan</button>
          <a href={result.url} target="_blank" rel="noopener noreferrer"
            className="col-span-2 sm:col-span-1 min-h-10 inline-flex items-center justify-center rounded-md border border-gray-300 bg-white text-xs font-bold text-gray-800">
            🔗 Buka laporan
          </a>
          {copyFailed && (
            <textarea readOnly value={result.message} rows={8} onFocus={e => e.currentTarget.select()}
              className="col-span-3 w-full text-xs font-mono border border-gray-300 rounded-md p-2 bg-gray-50" />
          )}
        </div>
      )}
    </div>
  );
}
