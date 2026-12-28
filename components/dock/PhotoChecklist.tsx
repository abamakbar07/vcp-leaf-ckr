'use client';
/* eslint-disable @next/next/no-img-element */
// Daftar foto per kategori: ambil foto (kamera belakang) -> kompres + upload -> simpan ke API.
import { useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { EmptyIcon, ICON_BTN, StatusWord } from '@/components/dcc/ui';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
import type { PhotoCategory } from '@/config/dockTimeslot';
import { uploadDockPhoto } from '@/lib/storage';
import type { ArrivalDetail, DockPhoto } from '@/lib/dock/types';
import { PhotoPreview, api, timeWib, type Notify } from './ui';

interface Props {
  arrivalId: number;
  categories: PhotoCategory[];
  photos: DockPhoto[];
  /** kategori wajib yang belum ada (ditandai merah) */
  missing?: string[];
  disabled?: boolean;
  notify: Notify;
  onChange: (a: ArrivalDetail) => void;
  /** konteks yang di-burn ke foto, mis. "Antrian A-01 · B 1234 XY" */
  stampContext?: string;
}

export default function PhotoChecklist({ arrivalId, categories, photos, missing = [], disabled, notify, onChange, stampContext }: Props) {
  const [busyCat, setBusyCat] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const upload = async (category: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusyCat(category);
    try {
      let last: ArrivalDetail | null = null;
      for (const file of Array.from(files)) {
        const label = categories.find(c => c.key === category)?.label || category;
        const url = await uploadDockPhoto(file, arrivalId, category, [stampContext, label].filter(Boolean).join(' · '));
        last = (await api<{ arrival: ArrivalDetail }>(`/api/dock/arrivals/${arrivalId}/photos`, { method: 'POST', json: { category, url } })).arrival;
      }
      if (last) onChange(last);
      notify('✅ Foto tersimpan.', 'success');
    } catch (e) {
      notify(`❌ Upload gagal: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusyCat(null); }
  };

  const remove = async (p: DockPhoto) => {
    if (!confirm('Hapus foto ini?')) return;
    try {
      onChange((await api<{ arrival: ArrivalDetail }>(`/api/dock/arrivals/${arrivalId}/photos?photoId=${p.id}`, { method: 'DELETE' })).arrival);
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    }
  };

  return (
    <>
      <ul className="border-t border-line">
        {categories.map(c => {
          const list = photos.filter(p => p.category === c.key);
          const isMissing = missing.includes(c.key);
          const busy = busyCat === c.key;
          return (
            <li key={c.key} data-photo={c.key} className="border-b border-line py-2">
              <div className="flex min-h-tap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-body font-bold">{c.label}</p>
                  {list.length ? <StatusWord tone="success">{list.length} foto</StatusWord>
                    : isMissing ? <StatusWord tone="error">Belum ada, wajib</StatusWord>
                    : <StatusWord icon={<EmptyIcon />}>Belum ada</StatusWord>}
                </div>
                <label className={`${list.length || !isMissing ? BTN_SECONDARY : BTN_PRIMARY} shrink-0 cursor-pointer focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus ${disabled || busy ? 'pointer-events-none opacity-50' : ''}`}>
                  <Camera size={18} aria-hidden /> {busy ? 'Mengirim...' : list.length ? 'Tambah' : 'Ambil foto'}
                  <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={`Foto ${c.label}`} disabled={disabled || busy}
                    onChange={e => { upload(c.key, e.target.files); e.target.value = ''; }} />
                </label>
              </div>
              {list.length > 0 && (
                <div className="mt-1 flex gap-3 overflow-x-auto pb-1">
                  {list.map(p => (
                    <div key={p.id} className="shrink-0">
                      <button type="button" onClick={() => setPreview(p.url)} aria-label={`Lihat foto ${c.label}`} className="block -outline-offset-4">
                        <img src={p.url} alt={c.label} loading="lazy" className="h-20 w-24 border border-line object-cover" />
                      </button>
                      <div className="flex items-center justify-between text-note tabular-nums">
                        <span>{timeWib(p.taken_at)}{p.source === 'DRIVER' && <strong className="block">DRIVER</strong>}</span>
                        {!disabled && <button type="button" onClick={() => remove(p)} aria-label="Hapus foto" className={ICON_BTN}><Trash2 size={20} aria-hidden /></button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {preview && <PhotoPreview url={preview} onClose={() => setPreview(null)} />}
    </>
  );
}
