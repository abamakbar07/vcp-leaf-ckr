'use client';
/* eslint-disable @next/next/no-img-element */
// Grid slot foto per kategori: ambil foto (kamera belakang) -> kompres + upload -> simpan ke API.
import { useState } from 'react';
import type { PhotoCategory } from '@/config/dockTimeslot';
import { uploadDockPhoto } from '@/lib/storage';
import type { ArrivalDetail, DockPhoto } from '@/lib/dock/types';
import { api, timeWib, type Notify } from './ui';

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
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {categories.map(c => {
          const list = photos.filter(p => p.category === c.key);
          const isMissing = missing.includes(c.key);
          const busy = busyCat === c.key;
          return (
            <div key={c.key} className={`rounded-lg border p-2 ${list.length ? 'border-green-300 bg-green-50' : isMissing ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-white'}`}>
              <div className="flex items-start justify-between gap-1 mb-1">
                <span className="text-[11px] font-bold leading-tight">{list.length ? '✓ ' : ''}{c.label}{isMissing && <span className="text-red-600"> *</span>}</span>
                {list.length > 0 && <span className="text-[10px] text-gray-500">{list.length}</span>}
              </div>
              {list.length > 0 && (
                <div className="flex gap-1 overflow-x-auto mb-1">
                  {list.map(p => (
                    <div key={p.id} className="relative flex-none">
                      <img src={p.url} alt={c.label} loading="lazy" onClick={() => setPreview(p.url)}
                        className="w-16 h-16 object-cover rounded border border-gray-200 cursor-zoom-in" />
                      <span className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-[9px] text-center">{timeWib(p.taken_at)}</span>
                      {p.source === 'DRIVER' && <span className="absolute top-0 left-0 px-1 rounded-br bg-indigo-700 text-white text-[8px] font-bold">DRIVER</span>}
                      {!disabled && (
                        <button type="button" onClick={() => remove(p)} aria-label="Hapus foto"
                          className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-bold">×</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <label className={`flex items-center justify-center min-h-9 rounded-md text-[11px] font-bold cursor-pointer ${disabled || busy ? 'bg-gray-200 text-gray-500 pointer-events-none' : 'bg-gray-900 text-white'}`}>
                {busy ? '⏳ Upload...' : list.length ? '📷 Tambah' : '📷 Ambil foto'}
                <input type="file" accept="image/*" capture="environment" className="hidden" disabled={disabled || busy}
                  onChange={e => { upload(c.key, e.target.files); e.target.value = ''; }} />
              </label>
            </div>
          );
        })}
      </div>

      {preview && (
        <div className="fixed inset-0 z-[1100] bg-black/90 flex items-center justify-center p-2" onClick={() => setPreview(null)}>
          <img src={preview} alt="Preview" className="max-w-full max-h-full object-contain" />
        </div>
      )}
    </>
  );
}
