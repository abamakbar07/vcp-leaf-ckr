'use client';
/* eslint-disable @next/next/no-img-element */
// Halaman foto evidence untuk driver / kerani: satu foto per langkah, tombol besar, langsung kamera.
// Security tetap validator: memeriksa foto di panel kedatangan, Gate OK, lalu generate report.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DIRECTION_SHORT, DOCK_STATUS_LABEL, GATE_PHOTOS, MATERIAL_LABEL, PROCESS_PHOTOS, type PhotoCategory,
} from '@/config/dockTimeslot';
import { fmtDate } from '@/config/reportShare';
import { noteServerTime, stampEvidencePhoto } from '@/lib/photoStamp';
import type { DriverArrivalView } from '@/lib/dock/types';
import { Camera, Trash2 } from 'lucide-react';
import { DccCard, EmptyIcon, ICON_BTN, StatusWord } from '@/components/dcc/ui';
import { ACT_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
import { STATUS_BLOCK, StatusIcon } from '@/components/ui/status';
import TotalKoliField from './TotalKoliField';
import { PhotoPreview, QueueNo } from './ui';

type Photo = DriverArrivalView['photos'][number];

const timeWib = (iso: string) => new Date(iso).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });

export default function DriverEvidence({ token }: { token: string }) {
  const [a, setA] = useState<DriverArrivalView | null>(null);
  const [error, setError] = useState('');
  const [busyCat, setBusyCat] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pendingCat = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/dock/e/${encodeURIComponent(token)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
      setA(j.arrival); setError('');
      noteServerTime(j.serverNow);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat data.');
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const hasContainer = !!a?.container_no;
  // Foto wajib driver: dokumen + kendaraan (+ kontainer & seal kalau no. kontainer sudah diisi)
  const required = useMemo(() => GATE_PHOTOS.filter(c => c.required && (!c.containerOnly || hasContainer)), [hasContainer]);
  const optionalGate = useMemo(() => GATE_PHOTOS.filter(c => c.containerOnly && !hasContainer), [hasContainer]);
  const byCat = useMemo(() => {
    const m = new Map<string, Photo[]>();
    a?.photos.forEach(p => m.set(p.category, [...(m.get(p.category) || []), p]));
    return m;
  }, [a]);
  const doneCount = required.filter(c => byCat.has(c.key)).length;
  const missing = required.filter(c => !byCat.has(c.key));
  const next = missing.find(c => !skipped.includes(c.key)) || missing[0];

  const openCamera = (cat: string) => {
    pendingCat.current = cat;
    cameraRef.current?.click();
  };

  const upload = async (files: FileList | null) => {
    const cat = pendingCat.current;
    if (!files?.length || !cat) return;
    setBusyCat(cat); setMsg(null);
    try {
      for (const file of Array.from(files)) {
        const label = [...GATE_PHOTOS, ...PROCESS_PHOTOS].find(c => c.key === cat)?.label || cat;
        const blob = await stampEvidencePhoto(file, {
          context: a ? `Antrian ${a.queue_no} · ${a.vehicle_no} · ${label}` : label,
          operator: a?.driver_name ? `Driver ${a.driver_name}` : 'Driver',
        });
        const fd = new FormData();
        fd.append('category', cat);
        fd.append('file', blob, 'foto.jpg');
        const res = await fetch(`/api/dock/e/${encodeURIComponent(token)}/photos`, { method: 'POST', body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
        setA(j.arrival);
      }
      setSkipped(s => s.filter(k => k !== cat));
      setMsg({ text: 'Foto terkirim.', ok: true });
    } catch (e) {
      setMsg({ text: `${e instanceof Error ? e.message : 'Foto gagal dikirim'}. Coba lagi.`, ok: false });
    } finally { setBusyCat(null); }
  };

  const saveKoli = async (n: number | null) => {
    setMsg(null);
    try {
      const res = await fetch(`/api/dock/e/${encodeURIComponent(token)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ total_koli: n }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
      setA(j.arrival);
      setMsg({ text: 'Total koli tersimpan.', ok: true });
      return true;
    } catch (e) {
      setMsg({ text: `${e instanceof Error ? e.message : 'Gagal menyimpan'}. Coba lagi.`, ok: false });
      return false;
    }
  };

  const remove = async (p: Photo) => {
    if (!confirm('Hapus foto ini?')) return;
    try {
      const res = await fetch(`/api/dock/e/${encodeURIComponent(token)}/photos?photoId=${p.id}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
      setA(j.arrival);
    } catch (e) {
      setMsg({ text: `${e instanceof Error ? e.message : 'Gagal menghapus'}`, ok: false });
    }
  };

  if (error && !a) {
    return (
      <Page>
        <div role="alert" className="flex items-center gap-3 bg-bad p-4 text-lead font-bold text-on-status"><StatusIcon tone="error" size={36} />{error}</div>
        <p className="mt-4 text-body">Buka lagi link dari security, atau minta link baru di pos security.</p>
      </Page>
    );
  }
  if (!a) return <Page><p className="py-10 text-center text-body text-mute">Memuat...</p></Page>;

  const open = a.open;
  const pct = required.length ? Math.round((doneCount / required.length) * 100) : 100;

  return (
    <Page>
      {/* Identitas armada */}
      <section className="mb-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4">
          <p><span className="block text-note text-mute">No. antrian</span><QueueNo value={a.queue_no} className="text-[2rem] leading-9" /></p>
          <p className="text-title font-extrabold">{a.vehicle_no}</p>
        </div>
        {(a.chamber || a.dock_no) && <p className="mt-2 border-l-8 border-ink bg-soft px-3 py-2 text-lead font-extrabold">Tujuan: {a.chamber}{a.dock_no ? ` · Dock ${a.dock_no}` : ''}</p>}
      </section>

      {!open && (
        <p className="mb-4 border-l-8 border-mute bg-soft p-3 text-body font-semibold">Kedatangan ini sudah selesai / dibatalkan. Foto hanya bisa dilihat.</p>
      )}

      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mb-4 flex items-center gap-3 px-3 py-2.5 text-body font-bold ${STATUS_BLOCK[msg.ok ? 'success' : 'error']}`}><StatusIcon tone={msg.ok ? 'success' : 'error'} size={26} />{msg.text}</p>}

      {/* Langkah berikutnya: satu foto, satu tombol besar */}
      {open && next ? (
        <section className="mb-5 border-[3px] border-ink p-4">
          <p className="text-note font-bold text-mute">Foto {required.indexOf(next) + 1} dari {required.length} · {doneCount} sudah terkirim</p>
          <div className="mt-1.5 h-2.5 bg-track"><div className="h-full bg-ink" style={{ width: `${pct}%` }} /></div>
          <h2 className="mt-4 text-head font-extrabold">{next.label}</h2>
          {next.hint && <p className="mt-1 text-body">{next.hint}</p>}
          <button type="button" disabled={!!busyCat} onClick={() => openCamera(next.key)} className={`${ACT_PRIMARY} mt-4 !min-h-16`}>
            <Camera size={26} aria-hidden /> {busyCat === next.key ? 'Mengirim foto...' : 'Ambil Foto'}
          </button>
          {missing.length > 1 && (
            <button type="button" disabled={!!busyCat} onClick={() => setSkipped(s => [...s.filter(k => k !== next.key), next.key])}
              className="mt-2 min-h-tap w-full text-body font-bold underline underline-offset-4 disabled:opacity-50">
              Lewati dulu, foto nanti
            </button>
          )}
        </section>
      ) : open ? (
        <section className="mb-5 flex items-center gap-4 bg-ok p-4 text-on-status">
          <StatusIcon tone="success" size={52} />
          <div><h2 className="text-title font-extrabold">Foto wajib sudah lengkap</h2><p className="text-body">Security akan memeriksa foto Anda. Tunggu arahan di pos security.</p></div>
        </section>
      ) : null}

      {/* Daftar semua foto */}
      <PhotoList title={`Dokumen & kendaraan (${doneCount} / ${required.length})`} cats={required} byCat={byCat} open={open} busyCat={busyCat}
        onShoot={openCamera} onRemove={remove} onPreview={setPreview} />

      {optionalGate.length > 0 && (
        <PhotoList title="Jika membawa kontainer" cats={optionalGate} byCat={byCat} open={open} busyCat={busyCat}
          onShoot={openCamera} onRemove={remove} onPreview={setPreview} />
      )}

      <details className="mb-4 border-t-[3px] border-ink" open={PROCESS_PHOTOS.some(c => byCat.has(c.key)) || a.total_koli !== null}>
        <summary className="cursor-pointer select-none py-3 text-lead font-extrabold">
          Foto {DIRECTION_SHORT[a.direction].toLowerCase()} & total koli <span className="text-note font-semibold text-mute">(diisi kerani)</span>
        </summary>
        <TotalKoliField value={a.total_koli} verb={DIRECTION_SHORT[a.direction]} size="lg" disabled={!open} onSave={saveKoli} />
        <p className="mb-3 mt-1 text-note text-mute">Isi jumlah koli setelah {DIRECTION_SHORT[a.direction].toLowerCase()} selesai, sesuai hitungan di lapangan.</p>
        <PhotoList cats={PROCESS_PHOTOS} byCat={byCat} open={open} busyCat={busyCat}
          onShoot={openCamera} onRemove={remove} onPreview={setPreview} bare />
      </details>

      <p className="text-note text-mute">{a.vendor_name} · {DIRECTION_SHORT[a.direction]} {MATERIAL_LABEL[a.material]} · {fmtDate(a.arrival_date)} · {DOCK_STATUS_LABEL[a.status]}</p>
      <p className="mt-2 text-note text-mute">Foto dikirim langsung ke security ASSA VCP. Jangan bagikan link ini ke orang lain.</p>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={e => { upload(e.target.files); e.target.value = ''; }} />

      {preview && <PhotoPreview url={preview} onClose={() => setPreview(null)} />}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-page text-ink">
      <div className="mx-auto max-w-md p-4">
        <header className="mb-4 border-b-[3px] border-ink pb-2">
          <p className="text-note text-mute">ASSA VCP · Loading Dock</p>
          <h1 className="text-title font-extrabold">Kirim foto armada</h1>
        </header>
        {children}
      </div>
    </main>
  );
}

interface ListProps {
  title?: string;
  cats: PhotoCategory[];
  byCat: Map<string, Photo[]>;
  open: boolean;
  busyCat: string | null;
  bare?: boolean;
  onShoot: (cat: string) => void;
  onRemove: (p: Photo) => void;
  onPreview: (url: string) => void;
}

// Satu baris per jenis foto: status, foto kecil, tombol kamera
function PhotoList({ title, cats, byCat, open, busyCat, bare, onShoot, onRemove, onPreview }: ListProps) {
  const rows = (
    <ul className="border-t border-line">
      {cats.map(c => {
        const list = byCat.get(c.key) || [];
        return (
          <li key={c.key} className="border-b border-line py-2">
            <div className="flex min-h-tap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-body font-bold">{c.label}</p>
                {list.length ? <StatusWord tone="success">Terkirim</StatusWord> : <StatusWord icon={<EmptyIcon />}>Belum ada</StatusWord>}
              </div>
              {open && (
                <button type="button" disabled={!!busyCat} onClick={() => onShoot(c.key)} aria-label={`${list.length ? 'Tambah foto' : 'Ambil foto'} ${c.label}`} className={`${BTN_SECONDARY} shrink-0`}>
                  <Camera size={18} aria-hidden /> {busyCat === c.key ? 'Mengirim...' : list.length ? 'Tambah' : 'Foto'}
                </button>
              )}
            </div>
            {list.length > 0 && (
              <div className="mt-1 flex gap-3 overflow-x-auto pb-1">
                {list.map(p => (
                  <div key={p.id} className="shrink-0">
                    <button type="button" onClick={() => onPreview(p.url)} aria-label={`Lihat foto ${c.label}`} className="block -outline-offset-4">
                      <img src={p.url} alt={c.label} loading="lazy" className="h-20 w-24 border border-line object-cover" />
                    </button>
                    <div className="flex min-h-6 items-center justify-between text-note tabular-nums">
                      {timeWib(p.taken_at)}
                      {open && p.source === 'DRIVER' && <button type="button" onClick={() => onRemove(p)} aria-label="Hapus foto" className={ICON_BTN}><Trash2 size={20} aria-hidden /></button>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
  return bare ? rows : <DccCard title={title}>{rows}</DccCard>;
}
