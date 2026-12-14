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
import TotalKoliField from './TotalKoliField';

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
      setMsg({ text: '✅ Foto terkirim.', ok: true });
    } catch (e) {
      setMsg({ text: `❌ ${e instanceof Error ? e.message : 'Upload gagal'}. Coba lagi.`, ok: false });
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
      setMsg({ text: '✅ Total koli tersimpan.', ok: true });
      return true;
    } catch (e) {
      setMsg({ text: `❌ ${e instanceof Error ? e.message : 'Gagal menyimpan'}. Coba lagi.`, ok: false });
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
      setMsg({ text: `❌ ${e instanceof Error ? e.message : 'Gagal menghapus'}`, ok: false });
    }
  };

  if (error && !a) {
    return (
      <Page>
        <div className="bg-white rounded-xl border border-red-200 p-5 text-center">
          <div className="text-3xl mb-2">⚠️</div>
          <p className="font-bold text-red-800">{error}</p>
        </div>
      </Page>
    );
  }
  if (!a) return <Page><div className="p-10 text-center text-gray-400">⏳ Memuat...</div></Page>;

  const open = a.open;
  const pct = required.length ? Math.round((doneCount / required.length) * 100) : 100;

  return (
    <Page>
      {/* Identitas armada */}
      <section className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] text-gray-500">No. antrian</div>
            <div className="text-3xl font-black tabular-nums leading-none">{a.queue_no}</div>
          </div>
          <span className="px-2 py-1 rounded bg-gray-100 text-[11px] font-extrabold">{DOCK_STATUS_LABEL[a.status]}</span>
        </div>
        <div className="mt-2 text-lg font-extrabold">{a.vehicle_no}</div>
        <div className="text-xs text-gray-600">{a.vendor_name} · {DIRECTION_SHORT[a.direction]} {MATERIAL_LABEL[a.material]} · {fmtDate(a.arrival_date)}</div>
        {(a.chamber || a.dock_no) && (
          <div className="mt-2 rounded-md bg-indigo-50 border border-indigo-200 px-3 py-2 text-sm font-extrabold text-indigo-900">
            Tujuan: {a.chamber}{a.dock_no ? ` · Dock ${a.dock_no}` : ''}
          </div>
        )}
      </section>

      {!open && (
        <p className="mb-3 rounded-lg bg-gray-100 border border-gray-200 p-3 text-sm font-semibold text-gray-700">
          Kedatangan ini sudah selesai / dibatalkan. Foto hanya bisa dilihat.
        </p>
      )}

      {/* Progres foto wajib */}
      <section className="mb-3">
        <div className="flex justify-between text-xs font-bold text-gray-700 mb-1">
          <span>Foto wajib</span><span>{doneCount} / {required.length}</span>
        </div>
        <div className="h-3 rounded-full bg-gray-200 overflow-hidden">
          <div className={`h-full ${pct === 100 ? 'bg-green-600' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
        </div>
      </section>

      {msg && <p className={`mb-3 rounded-md p-2 text-sm font-bold ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>{msg.text}</p>}

      {/* Langkah berikutnya: satu foto, satu tombol besar */}
      {open && next ? (
        <section className="bg-white rounded-xl border-2 border-amber-400 p-4 mb-4 shadow-sm">
          <div className="text-xs font-bold text-amber-700">Foto {required.indexOf(next) + 1} dari {required.length}</div>
          <h2 className="text-2xl font-black mt-0.5">{next.label}</h2>
          {next.hint && <p className="text-sm text-gray-600 mt-1">{next.hint}</p>}
          <button type="button" disabled={!!busyCat} onClick={() => openCamera(next.key)}
            className="mt-4 w-full min-h-16 rounded-xl bg-gray-900 text-white text-lg font-extrabold disabled:opacity-60">
            {busyCat === next.key ? '⏳ Mengirim foto...' : '📷 Ambil Foto'}
          </button>
          {missing.length > 1 && (
            <button type="button" disabled={!!busyCat} onClick={() => setSkipped(s => [...s.filter(k => k !== next.key), next.key])}
              className="mt-2 w-full min-h-10 text-sm font-bold text-gray-500 underline">
              Lewati dulu, foto nanti
            </button>
          )}
        </section>
      ) : open ? (
        <section className="bg-green-50 rounded-xl border-2 border-green-500 p-4 mb-4 text-center">
          <div className="text-3xl">✅</div>
          <div className="text-lg font-extrabold text-green-900">Foto wajib sudah lengkap</div>
          <p className="text-sm text-green-800 mt-1">Security akan memeriksa foto Anda. Tunggu arahan di pos security.</p>
        </section>
      ) : null}

      {/* Daftar semua foto */}
      <PhotoList title="Dokumen & kendaraan" cats={required} byCat={byCat} open={open} busyCat={busyCat}
        onShoot={openCamera} onRemove={remove} onPreview={setPreview} />

      {optionalGate.length > 0 && (
        <PhotoList title="Jika membawa kontainer" cats={optionalGate} byCat={byCat} open={open} busyCat={busyCat}
          onShoot={openCamera} onRemove={remove} onPreview={setPreview} />
      )}

      <details className="mb-4 bg-white rounded-xl border border-gray-200" open={PROCESS_PHOTOS.some(c => byCat.has(c.key)) || a.total_koli !== null}>
        <summary className="cursor-pointer select-none p-3 text-sm font-extrabold">
          Foto proses {DIRECTION_SHORT[a.direction].toLowerCase()} & total koli <span className="font-semibold text-gray-500">(kerani)</span>
        </summary>
        <div className="px-3 pb-1">
          <div className="pb-3 border-b border-gray-100">
            <TotalKoliField value={a.total_koli} verb={DIRECTION_SHORT[a.direction]} size="lg" disabled={!open} onSave={saveKoli} />
            <p className="text-[11px] text-gray-500 mt-1">Isi jumlah koli setelah {DIRECTION_SHORT[a.direction].toLowerCase()} selesai, sesuai hitungan di lapangan.</p>
          </div>
          <PhotoList cats={PROCESS_PHOTOS} byCat={byCat} open={open} busyCat={busyCat}
            onShoot={openCamera} onRemove={remove} onPreview={setPreview} bare />
        </div>
      </details>

      <p className="text-[11px] text-gray-500 text-center">Foto dikirim langsung ke security ASSA VCP. Jangan bagikan link ini ke orang lain.</p>

      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={e => { upload(e.target.files); e.target.value = ''; }} />

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-2" onClick={() => setPreview(null)}>
          <img src={preview} alt="Preview" className="max-w-full max-h-full object-contain" />
        </div>
      )}
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <div className="max-w-md mx-auto p-4">
        <header className="mb-3 text-center">
          <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">ASSA VCP · Loading Dock</div>
          <h1 className="text-xl font-extrabold">Foto Evidence Armada</h1>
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

// Satu baris per jenis foto: status ✓, thumbnail, tombol kamera
function PhotoList({ title, cats, byCat, open, busyCat, bare, onShoot, onRemove, onPreview }: ListProps) {
  const rows = (
    <ul className="divide-y divide-gray-100">
      {cats.map(c => {
        const list = byCat.get(c.key) || [];
        const busy = busyCat === c.key;
        return (
          <li key={c.key} className="py-2.5 flex items-center gap-3">
            <span className={`flex-none w-7 h-7 rounded-full flex items-center justify-center text-sm font-black ${list.length ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-500'}`}>
              {list.length ? '✓' : ''}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold leading-tight">{c.label}</div>
              {list.length > 0 && (
                <div className="flex gap-1.5 mt-1 overflow-x-auto">
                  {list.map(p => (
                    <div key={p.id} className="relative flex-none">
                      <img src={p.url} alt={c.label} loading="lazy" onClick={() => onPreview(p.url)}
                        className="w-14 h-14 object-cover rounded border border-gray-200" />
                      <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] text-center">{timeWib(p.taken_at)}</span>
                      {open && p.source === 'DRIVER' && (
                        <button type="button" onClick={() => onRemove(p)} aria-label="Hapus foto"
                          className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold">×</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {open && (
              <button type="button" disabled={!!busyCat} onClick={() => onShoot(c.key)}
                className={`flex-none min-h-11 px-3 rounded-lg text-xs font-extrabold disabled:opacity-50 ${list.length ? 'border border-gray-300 bg-white' : 'bg-gray-900 text-white'}`}>
                {busy ? '⏳' : list.length ? '+ Foto' : '📷 Foto'}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
  if (bare) return rows;
  return (
    <section className="bg-white rounded-xl border border-gray-200 px-3 pt-2 pb-1 mb-3">
      {title && <h3 className="text-xs font-extrabold uppercase tracking-wide text-gray-600 pt-1">{title}</h3>}
      {rows}
    </section>
  );
}
