/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { uploadPhoto } from '@/lib/storage';
import Modal from './Modal';
import { Notify } from './types';

interface Props {
  po: string;
  rit: string;
  whId: string;
  totalTargetCT: number;
  checkerName: string;
  notify: Notify;
  onClose: () => void;
}

const TABLE = 'vcp-op-staging_monitoring_logs';
type PhotoKey = 'photo_serrico_out_url' | 'photo_serrico_in_url' | 'photo_mori_url';
type Existing = Partial<Record<PhotoKey | 'nomor_kain_mori' | 'serrico_trap_qty' | 'inspected_by', any>>;

// Gabung nama inspektor tanpa duplikat: "Budi" + "Andi" -> "Budi, Andi"
const mergeNames = (prev: string | null | undefined, next: string) =>
  Array.from(new Set([...(prev || '').split(',').map(s => s.trim()).filter(s => s && s !== 'anon'), next])).join(', ');

// Evidence monitoring bisa diisi bertahap (partial):
//  1. Serrico ditempel per PO -> foto serrico luar/dalam disimpan dulu
//  2. Kain mori menutup -> nomor + foto kain mori menyusul
// Data lama untuk PO+RIT yang sama dimuat lalu di-update, bukan insert baris baru.
export default function MonitoringModal({ po, rit, whId, totalTargetCT, checkerName, notify, onClose }: Props) {
  const [loading, setLoading] = useState(true);
  const [existing, setExisting] = useState<Existing | null>(null);
  const [kainMori, setKainMori] = useState('');
  const [photos, setPhotos] = useState<Record<PhotoKey, File | null>>({ photo_serrico_out_url: null, photo_serrico_in_url: null, photo_mori_url: null });
  const [busy, setBusy] = useState(false);

  // Saran default: 1 serrico trap per 20 CT (dibulatkan ke atas); user bisa ubah manual
  const defaultSerricoQty = Math.ceil(totalTargetCT / 20);
  const [serricoInput, setSerricoInput] = useState(String(defaultSerricoQty));
  const serricoQty = Number(serricoInput);

  useEffect(() => {
    let alive = true;
    supabase.from(TABLE).select('*').eq('po_number', po).eq('arrival_time', rit)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) notify(`⚠️ Gagal memuat data monitoring: ${error.message}`, 'warning', true);
        const rows = (data || []) as any[];
        if (rows.length > 0) {
          // Kalau ada beberapa baris lama, ambil nilai terisi terakhir per kolom
          const merged: Existing = {};
          rows.forEach(r => {
            (['photo_serrico_out_url', 'photo_serrico_in_url', 'photo_mori_url', 'nomor_kain_mori', 'serrico_trap_qty', 'inspected_by'] as const)
              .forEach(k => { if (r[k] !== null && r[k] !== undefined && r[k] !== '') merged[k] = r[k]; });
          });
          setExisting(merged);
          if (merged.nomor_kain_mori) setKainMori(String(merged.nomor_kain_mori));
          if (merged.serrico_trap_qty !== undefined) setSerricoInput(String(merged.serrico_trap_qty));
        }
        setLoading(false);
      });
    return () => { alive = false; };
  }, [po, rit, notify]);

  const setPhoto = (k: PhotoKey, f: File | null) => setPhotos(p => ({ ...p, [k]: f }));
  const has = (k: PhotoKey) => !!photos[k] || !!existing?.[k];
  const serricoDone = has('photo_serrico_out_url') && has('photo_serrico_in_url');
  const moriDone = has('photo_mori_url') && !!kainMori.trim();
  const doneCount = (['photo_serrico_out_url', 'photo_serrico_in_url', 'photo_mori_url'] as PhotoKey[]).filter(k => !!existing?.[k]).length;

  const submit = async () => {
    const newPhotos = (Object.keys(photos) as PhotoKey[]).filter(k => photos[k]);
    const moriChanged = kainMori.trim() !== String(existing?.nomor_kain_mori || '');
    const qtyChanged = existing ? String(existing.serrico_trap_qty ?? '') !== serricoInput.trim() : false;
    if (newPhotos.length === 0 && !moriChanged && !qtyChanged) {
      return notify('⚠️ Belum ada foto / data baru untuk disimpan.', 'warning');
    }
    if (serricoInput.trim() === '' || !Number.isInteger(serricoQty) || serricoQty < 0) {
      return notify('❌ Serrico Qty harus berupa angka bulat ≥ 0!', 'error');
    }
    if (photos.photo_mori_url && !kainMori.trim()) {
      return notify('❌ Isi Nomor Kain Mori sebelum simpan foto kain mori!', 'error');
    }
    setBusy(true);
    try {
      const prefix: Record<PhotoKey, string> = { photo_mori_url: 'mori', photo_serrico_out_url: 'serrico_out', photo_serrico_in_url: 'serrico_in' };
      const patch: Record<string, any> = {
        serrico_trap_qty: serricoQty,
        inspected_by: mergeNames(existing?.inspected_by, checkerName.trim() || 'anon'),
      };
      if (kainMori.trim()) patch.nomor_kain_mori = kainMori.trim();
      for (const k of newPhotos) patch[k] = await uploadPhoto(photos[k], po, prefix[k]);

      if (existing) {
        const { data, error } = await supabase.from(TABLE).update(patch)
          .eq('po_number', po).eq('arrival_time', rit).select('po_number');
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('Data monitoring tidak ter-update (cek izin UPDATE / RLS tabel monitoring).');
      } else {
        const { error } = await supabase.from(TABLE).insert([{
          po_number: po, arrival_time: rit, wh_id: whId || 'WH01', total_box: totalTargetCT, ...patch,
        }]);
        if (error) throw error;
      }
      const complete = serricoDone && moriDone;
      notify(complete ? '✅ Monitoring lengkap tersimpan!' : '✅ Tersimpan sebagian. Lanjutkan sisanya nanti.', 'success');
      onClose();
    } catch (err: any) {
      notify(`❌ Error Upload: ${err.message}`, 'error');
    } finally { setBusy(false); }
  };

  const photoField = (k: PhotoKey, label: string) => {
    const saved = existing?.[k] as string | undefined;
    const picked = photos[k];
    return (
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs font-bold text-gray-500">{label}</label>
          {saved && !picked && <span className="text-[10px] font-bold text-green-700">✅ Sudah ada</span>}
          {picked && <span className="text-[10px] font-bold text-blue-700">🆕 Siap disimpan</span>}
        </div>
        <div className="flex items-center gap-2">
          {saved && !picked && (
            <a href={saved} target="_blank" rel="noreferrer" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={saved} alt={label} className="w-14 h-14 object-cover rounded-md border border-gray-200" />
            </a>
          )}
          <label className={`flex-1 min-h-12 flex items-center justify-center text-center text-xs font-semibold rounded-md border-2 border-dashed cursor-pointer px-2 ${
            picked ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-gray-300 text-gray-600'}`}>
            {picked ? `📷 ${picked.name}` : saved ? '📷 Ganti foto' : '📷 Ambil foto'}
            <input type="file" accept="image/*" capture="environment" className="hidden"
              onChange={e => setPhoto(k, e.target.files?.[0] || null)} />
          </label>
        </div>
      </div>
    );
  };

  const stepBadge = (done: boolean) => (
    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${done ? 'bg-green-100 text-green-900' : 'bg-gray-200 text-gray-600'}`}>
      {done ? 'LENGKAP' : 'BELUM'}
    </span>
  );

  return (
    <Modal title={`📸 Monitoring Staging (PO: ${po})`} onClose={onClose}>
      {loading ? (
        <p className="text-center text-sm text-gray-500 py-6">⏳ Memuat data monitoring...</p>
      ) : (
        <>
          <p className="text-[11px] text-gray-500 mb-3">
            Bisa diisi bertahap: simpan foto serrico dulu, kain mori menyusul. Foto tersimpan: <strong>{doneCount}/3</strong>
            {existing?.inspected_by ? <> · oleh {existing.inspected_by}</> : null}
          </p>

          {/* TAHAP 1: SERRICO */}
          <div className="border border-gray-200 rounded-lg p-3 mb-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-sm text-gray-800">1. Serrico Trap</span>
              {stepBadge(serricoDone)}
            </div>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1">Total Box:</label>
                <input readOnly value={totalTargetCT} className="w-full min-h-12 border-2 border-gray-200 bg-gray-100 rounded-lg px-3 font-semibold" />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1">Serrico Qty:</label>
                <input type="number" inputMode="numeric" min={0} step={1} value={serricoInput}
                  onChange={e => setSerricoInput(e.target.value)}
                  className="w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold" />
                <span className="block text-[10px] text-gray-400 mt-0.5">Saran: {defaultSerricoQty}</span>
              </div>
            </div>
            {photoField('photo_serrico_out_url', '📷 Foto Serrico (Luar)')}
            {photoField('photo_serrico_in_url', '📷 Foto Serrico (Dalam)')}
          </div>

          {/* TAHAP 2: KAIN MORI */}
          <div className="border border-gray-200 rounded-lg p-3 mb-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-sm text-gray-800">2. Kain Mori (penutup)</span>
              {stepBadge(moriDone)}
            </div>
            <div className="mb-3">
              <label className="block text-xs font-bold text-gray-500 mb-1">Nomor Kain Mori:</label>
              <input type="text" value={kainMori} onChange={e => setKainMori(e.target.value)} placeholder="Contoh: KM-0812"
                className="w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold" />
            </div>
            {photoField('photo_mori_url', '📷 Foto Material + Kain Mori')}
          </div>

          <button onClick={submit} disabled={busy} className="w-full min-h-12 rounded-lg bg-blue-600 text-white font-bold disabled:opacity-60">
            {busy ? '⏳ Mengunggah Data...' : '💾 Simpan'}
          </button>
          <p className="text-[10px] text-gray-400 text-center mt-1">Tercatat sebagai: {checkerName.trim() || 'anon'}</p>
        </>
      )}
    </Modal>
  );
}
