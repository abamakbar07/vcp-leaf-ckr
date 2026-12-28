'use client';
/* eslint-disable @next/next/no-img-element */
// Link + QR evidence untuk driver / kerani. Security scan-kan QR ke HP driver (atau kirim via WA),
// driver melengkapi foto sendiri, security memeriksa lalu Gate OK & generate report.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, MessageCircle, QrCode, RefreshCw } from 'lucide-react';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
import { copyText } from '@/lib/clipboard';
import { api, type Notify } from './ui';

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

  if (closed) return <p className="text-note text-mute">Kedatangan sudah selesai / batal, link driver tidak aktif.</p>;

  if (!url) {
    return (
      <>
        <p className="mb-3 text-note">Driver / kerani bisa melengkapi foto evidence sendiri dari HP-nya. Security tinggal memeriksa, Gate OK, lalu buat laporan.</p>
        <button type="button" disabled={busy} onClick={() => fetchLink()} className={`${BTN_SECONDARY} w-full min-h-12`}>
          <QrCode size={18} aria-hidden /> {busy ? 'Membuat link...' : 'Buat link + QR untuk driver'}
        </button>
      </>
    );
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row items-center gap-3">
        {qr && <img src={qr} alt="QR link evidence driver" className="h-56 w-56 shrink-0 border border-line bg-[#fff] p-1 sm:h-48 sm:w-48" />}
        <div className="flex-1 min-w-0 w-full">
          <p className="mb-2 text-note">Minta driver scan QR ini dengan kamera HP-nya, atau kirim lewat WhatsApp.</p>
          <input readOnly value={url} onFocus={e => e.target.select()} aria-label="Link driver" className="mb-2 min-h-tap w-full border border-mute bg-soft px-2 font-mono text-note" />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={copy} className={BTN_SECONDARY}><Copy size={18} aria-hidden /> Salin link</button>
            <a href={`https://wa.me/${waNumber(driverPhone)}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer"
              className={BTN_PRIMARY}><MessageCircle size={18} aria-hidden /> Kirim WA driver</a>
            <button type="button" onClick={onRefresh} className={BTN_SECONDARY}><RefreshCw size={18} aria-hidden /> Cek foto masuk</button>
            <button type="button" disabled={busy} onClick={() => { if (confirm('Buat link baru? Link lama langsung tidak bisa dipakai.')) fetchLink(true); }}
              className={`${BTN_SECONDARY} !border-bad-ink !text-bad-ink`}>Ganti link</button>
          </div>
        </div>
      </div>
    </div>
  );
}
