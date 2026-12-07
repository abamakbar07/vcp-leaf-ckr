'use client';
/* eslint-disable @next/next/no-img-element */
// Link + QR evidence untuk driver / kerani. Security scan-kan QR ke HP driver (atau kirim via WA),
// driver melengkapi foto sendiri, security memeriksa lalu Gate OK & generate report.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { copyText } from '@/lib/clipboard';
import { BTN, api, type Notify } from './ui';

interface Props {
  arrivalId: number;
  hasLink: boolean;
  closed: boolean;
  driverName: string;
  driverPhone: string;
  vehicleNo: string;
  queueNo: string;
  notify: Notify;
  onRefresh: () => void;
}

/** 08xx / +62xx -> 62xx untuk wa.me */
const waNumber = (p: string) => { const d = p.replace(/\D/g, ''); return d.startsWith('0') ? `62${d.slice(1)}` : d; };

export default function DriverLinkCard({ arrivalId, hasLink, closed, driverName, driverPhone, vehicleNo, queueNo, notify, onRefresh }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchLink = async (regenerate = false) => {
    setBusy(true);
    try {
      const r = await api<{ url: string }>(`/api/dock/arrivals/${arrivalId}/driver-link`, { method: 'POST', json: { regenerate } });
      setUrl(r.url);
      setQr(await QRCode.toDataURL(r.url, { margin: 1, width: 480, errorCorrectionLevel: 'M' }));
      if (regenerate) notify('✅ Link baru dibuat. Link lama sudah tidak berlaku.', 'success');
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  // Link sudah pernah dibuat: tampilkan langsung (tanpa klik) supaya QR siap discan
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hasLink && !closed && !url) fetchLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrivalId, hasLink, closed]);

  const copy = async () => {
    if (url && await copyText(url)) notify('✅ Link tersalin.', 'success');
    else notify('⚠️ Gagal menyalin, salin manual dari kotak link.', 'warning');
  };

  const waText = url ? `Halo ${driverName}, silakan lengkapi foto evidence armada ${vehicleNo} (antrian ${queueNo}) lewat link ini:\n${url}` : '';

  if (closed) return <p className="text-xs text-gray-500">Kedatangan sudah selesai / batal, link driver tidak aktif.</p>;

  if (!url) {
    return (
      <>
        <p className="text-xs text-gray-600 mb-2">Driver / kerani bisa melengkapi foto evidence sendiri dari HP-nya. Security tinggal memeriksa, Gate OK, lalu generate report.</p>
        <button type="button" disabled={busy} onClick={() => fetchLink()} className={`${BTN} w-full min-h-12 bg-indigo-700 text-white text-sm`}>
          {busy ? '⏳ Membuat link...' : '🔗 Buat link + QR untuk driver'}
        </button>
      </>
    );
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-center gap-3">
        {qr && <img src={qr} alt="QR link evidence driver" className="w-48 h-48 border border-gray-200 rounded bg-white p-1" />}
        <div className="flex-1 min-w-0 w-full">
          <p className="text-xs text-gray-600 mb-1">Minta driver scan QR ini dengan kamera HP-nya, atau kirim lewat WhatsApp.</p>
          <input readOnly value={url} onFocus={e => e.target.select()} className="w-full text-[11px] font-mono border border-gray-300 rounded px-2 py-1.5 mb-2 bg-gray-50" />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={copy} className={`${BTN} bg-gray-900 text-white`}>📋 Salin link</button>
            <a href={`https://wa.me/${waNumber(driverPhone)}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer"
              className={`${BTN} bg-green-600 text-white inline-flex items-center justify-center`}>💬 Kirim WA driver</a>
            <button type="button" onClick={onRefresh} className={`${BTN} border border-gray-300 bg-white`}>🔄 Cek foto masuk</button>
            <button type="button" disabled={busy} onClick={() => { if (confirm('Buat link baru? Link lama langsung tidak bisa dipakai.')) fetchLink(true); }}
              className={`${BTN} border border-red-300 bg-white text-red-700`}>♻️ Ganti link</button>
          </div>
        </div>
      </div>
    </div>
  );
}
