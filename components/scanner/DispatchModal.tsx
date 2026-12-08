/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { uploadPhoto } from '@/lib/storage';
import Modal from './Modal';
import {
  DISPATCH_EXTRA_FOLDER, DISPATCH_PHOTO_CATEGORIES, dispatchPhotoLabel,
  type DispatchPhoto, type DispatchPhotoCategory,
} from '@/lib/dispatchPhotos';
import { Notify } from './types';

interface Props {
  whId: string;
  loadDate: string;
  loadRit: string;
  allLoaded: boolean; // foto AFTER hanya aktif kalau semua box sudah masuk truk
  checkerName: string;
  notify: Notify;
  onClose: () => void;
  onDone: () => void; // dipanggil hanya kalau ke-4 foto sudah lengkap
}

type PhotoKey = 'outBefore' | 'inBefore' | 'outAfter' | 'inAfter';

const COLUMN: Record<PhotoKey, string> = {
  outBefore: 'photo_trap_out_before_url',
  inBefore: 'photo_trap_in_before_url',
  outAfter: 'photo_trap_out_after_url',
  inAfter: 'photo_trap_in_after_url',
};
const LABEL: Record<PhotoKey, string> = {
  outBefore: '📷 Trap Luar (BEFORE)',
  inBefore: '📷 Trap Dalam (BEFORE)',
  outAfter: '📷 Trap Luar (AFTER)',
  inAfter: '📷 Trap Dalam (AFTER)',
};
const PREFIX: Record<PhotoKey, string> = {
  outBefore: 'trap_out_before', inBefore: 'trap_in_before', outAfter: 'trap_out_after', inAfter: 'trap_in_after',
};

export default function DispatchModal({ whId, loadDate, loadRit, allLoaded, checkerName, notify, onClose, onDone }: Props) {
  const wh = whId || 'WH01';
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [existing, setExisting] = useState<Partial<Record<PhotoKey, string>>>({});
  const [ritNum, setRitNum] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [container, setContainer] = useState('');
  const [saved, setSaved] = useState({ rit: '', vehicle: '', container: '' });
  // Foto tambahan (kondisi container, surat jalan, lainnya): yang sudah tersimpan + antrean yang belum diupload
  const [extras, setExtras] = useState<DispatchPhoto[]>([]);
  const [pending, setPending] = useState<{ id: number; category: DispatchPhotoCategory; note: string; file: File }[]>([]);
  const [extraCat, setExtraCat] = useState<DispatchPhotoCategory>('CONTAINER_BEFORE');
  const [extraNote, setExtraNote] = useState('');
  const [files, setFiles] = useState<Record<PhotoKey, File | null>>({ outBefore: null, inBefore: null, outAfter: null, inAfter: null });
  const [busy, setBusy] = useState(false);

  // Cari sesi dispatch yang sudah ada untuk WH + tanggal + RIT ini (lewat orders.dispatch_id)
  useEffect(() => {
    (async () => {
      try {
        const { data: ord, error } = await supabase.from('vcp-op-orders').select('dispatch_id')
          .eq('arrival_date', loadDate).eq('arrival_time', loadRit).eq('wh_id', wh)
          .not('dispatch_id', 'is', null).limit(1);
        if (error) throw error;
        const id = ord?.[0]?.dispatch_id;
        if (id) {
          const { data: sess, error: e2 } = await supabase.from('vcp-op-outbound_dispatch_sessions').select('*').eq('id', id).single();
          if (e2) throw e2;
          setSessionId(sess.id);
          setRitNum(sess.rit_number || '');
          setVehicle(sess.vehicle_number || '');
          setContainer(sess.container_number || '');
          setSaved({ rit: sess.rit_number || '', vehicle: sess.vehicle_number || '', container: sess.container_number || '' });
          const res = await fetch(`/api/scanner/dispatch-photos?dispatch_id=${sess.id}`, { cache: 'no-store' });
          const j = await res.json().catch(() => ({}));
          if (res.ok) setExtras(j.photos || []);
          else notify(`⚠️ Gagal memuat foto tambahan: ${j.error || res.status}`, 'warning', true);
          const ex: Partial<Record<PhotoKey, string>> = {};
          (Object.keys(COLUMN) as PhotoKey[]).forEach(k => { if (sess[COLUMN[k]]) ex[k] = sess[COLUMN[k]]; });
          setExisting(ex);
        }
      } catch (err: any) {
        notify(`❌ Gagal cek data dispatch: ${err.message}`, 'error');
      } finally { setLoadingExisting(false); }
    })();
  }, [wh, loadDate, loadRit, notify]);

  const setFile = (k: PhotoKey) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFiles(f => ({ ...f, [k]: e.target.files?.[0] || null }));

  const submit = async () => {
    const rn = ritNum.trim();
    const veh = vehicle.trim();
    if (!rn || !veh) return notify('❌ No. RIT dan Plat Kendaraan wajib diisi!', 'error');

    const cont = container.trim().toUpperCase();
    const keys = (Object.keys(COLUMN) as PhotoKey[]).filter(k => files[k]);
    const infoChanged = !!sessionId && (rn !== saved.rit || veh !== saved.vehicle || cont !== saved.container);
    if (keys.length === 0 && pending.length === 0 && !infoChanged) return notify('❌ Pilih minimal 1 foto baru untuk disimpan.', 'error');

    setBusy(true);
    try {
      const folder = `dispatch_${wh}_${loadDate}_${loadRit}`;
      const urls: Partial<Record<PhotoKey, string>> = {};
      for (const k of keys) {
        const url = await uploadPhoto(files[k], folder, PREFIX[k]);
        if (url) urls[k] = url;
      }
      const patch: Record<string, string> = {};
      (Object.keys(urls) as PhotoKey[]).forEach(k => { patch[COLUMN[k]] = urls[k] as string; });

      let sid = sessionId;
      if (sessionId) {
        // Lanjutan: update hanya kolom foto yang baru + data RIT/plat/container
        const { error } = await supabase.from('vcp-op-outbound_dispatch_sessions')
          .update({ rit_number: rn, vehicle_number: veh, container_number: cont || null, ...patch }).eq('id', sessionId);
        if (error) throw error;
      } else {
        // Simpanan pertama: buat sesi, lalu link semua PO dengan tanggal + RIT + WHID yang sama
        const { data: sess, error } = await supabase.from('vcp-op-outbound_dispatch_sessions').insert([{
          dispatch_code: `DISP-${Date.now()}-${rn.replace(/\s+/g, '')}`,
          wh_id: wh, rit_number: rn, vehicle_number: veh, container_number: cont || null, eta_time: loadRit,
          created_by: checkerName.trim() || 'anon', ...patch,
        }]).select().single();
        if (error) throw error;
        const { error: errOrder } = await supabase.from('vcp-op-orders').update({ dispatch_id: sess.id })
          .eq('arrival_date', loadDate).eq('arrival_time', loadRit).eq('wh_id', wh);
        if (errOrder) throw errOrder;
        sid = Number(sess.id);
        setSessionId(sid);
      }
      setSaved({ rit: rn, vehicle: veh, container: cont });
      setExisting(e => ({ ...e, ...urls }));
      setFiles({ outBefore: null, inBefore: null, outAfter: null, inAfter: null });

      // Foto tambahan: upload satu per satu; yang gagal tetap di antrean supaya bisa dicoba lagi
      const failed: typeof pending = [];
      for (const p of pending) {
        try {
          const url = await uploadPhoto(p.file, DISPATCH_EXTRA_FOLDER(sid as number), p.category.toLowerCase());
          const res = await fetch('/api/scanner/dispatch-photos', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dispatch_id: sid, category: p.category, note: p.note, url }),
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
          setExtras(x => [...x, j.photo]);
        } catch (err: any) {
          failed.push(p);
          notify(`❌ Foto ${dispatchPhotoLabel(p.category)} gagal disimpan: ${err.message}`, 'error');
        }
      }
      setPending(failed);
      if (failed.length > 0) return;

      const merged = { ...existing, ...urls };
      const complete = (Object.keys(COLUMN) as PhotoKey[]).every(k => merged[k]);
      if (complete) {
        notify('🎉 Proses Muat Truk Selesai 100%!', 'success');
        onDone();
      } else {
        const sisa = (Object.keys(COLUMN) as PhotoKey[]).filter(k => !merged[k]).length;
        notify(`💾 Foto tersimpan. Sisa ${sisa} foto belum diambil, bisa dilanjutkan nanti.`, 'success');
        onClose();
      }
    } catch (err: any) {
      notify(`❌ Error Dispatch: ${err.message}`, 'error');
    } finally { setBusy(false); }
  };

  const addPending = (file: File | null | undefined) => {
    if (!file) return;
    if (extraCat === 'OTHER' && !extraNote.trim()) return notify('❌ Isi keterangan dulu untuk evidence lainnya.', 'error');
    setPending(p => [...p, { id: Date.now(), category: extraCat, note: extraNote.trim(), file }]);
    setExtraNote('');
  };

  const removeExtra = async (photo: DispatchPhoto) => {
    if (!confirm(`Hapus foto ${dispatchPhotoLabel(photo.category)}?`)) return;
    try {
      const res = await fetch(`/api/scanner/dispatch-photos?id=${photo.id}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      setExtras(x => x.filter(e => e.id !== photo.id));
      notify('🗑️ Foto dihapus.', 'success', true);
    } catch (err: any) { notify(`❌ Gagal hapus foto: ${err.message}`, 'error'); }
  };

  const photoField = (k: PhotoKey) => {
    const isAfter = k === 'outAfter' || k === 'inAfter';
    const locked = isAfter && !allLoaded && !existing[k];
    return (
      <div key={k} className="flex-1 min-w-[140px]">
        <label className="block text-[11px] font-bold text-gray-500 mb-1">
          {LABEL[k]} {existing[k] && <span className="text-green-700">✅ sudah ada</span>}
        </label>
        {existing[k] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={existing[k]} alt={LABEL[k]} className="w-full h-20 object-cover rounded-md mb-1 border border-gray-200" />
        )}
        <input type="file" accept="image/*" capture="environment" onChange={setFile(k)} disabled={locked}
          className="w-full text-xs p-1.5 border-2 border-dashed border-gray-300 rounded-md disabled:opacity-40" />
        {existing[k] && <p className="text-[10px] text-gray-400 mt-0.5">Pilih foto lagi untuk mengganti.</p>}
        {locked && <p className="text-[10px] text-orange-600 mt-0.5">Aktif setelah semua box masuk truk.</p>}
      </div>
    );
  };

  return (
    <Modal title="🚚 Foto Serrico & Dispatch" onClose={onClose} accent="border-orange-500">
      {loadingExisting ? (
        <p className="text-center text-gray-500 py-6">⏳ Mengecek data dispatch...</p>
      ) : (
        <>
          {sessionId && (
            <div className="mb-3 text-xs bg-blue-50 border border-blue-200 rounded-md p-2 text-blue-900">
              Melanjutkan sesi dispatch yang sudah tersimpan. Hanya foto baru yang diunggah.
            </div>
          )}
          <div className="flex gap-2 mb-3">
            <div className="flex-1">
              <label className="block text-xs font-bold text-gray-500 mb-1">No. RIT:</label>
              <input type="text" value={ritNum} onChange={e => setRitNum(e.target.value)} placeholder="Contoh: RIT 1"
                className="w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold" />
            </div>
            <div className="flex-1">
              <label className="block text-xs font-bold text-gray-500 mb-1">Plat Kendaraan:</label>
              <input type="text" value={vehicle} onChange={e => setVehicle(e.target.value)} placeholder="Contoh: B 1234 CD"
                className="w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold" />
            </div>
          </div>
          <div className="mb-3">
            <label className="block text-xs font-bold text-gray-500 mb-1">No. Container <span className="font-normal text-gray-400">(opsional)</span>:</label>
            <input type="text" value={container} onChange={e => setContainer(e.target.value)} placeholder="Contoh: TGHU 1234567"
              className="w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold uppercase" />
          </div>
          <hr className="border-dashed border-gray-300 my-3" />
          <div className="text-xs font-bold text-gray-700 mb-2">Foto Trap Serrico</div>
          <div className="flex flex-wrap gap-2 mb-2">{photoField('outBefore')}{photoField('inBefore')}</div>
          <div className="flex flex-wrap gap-2 mb-4">{photoField('outAfter')}{photoField('inAfter')}</div>

          <hr className="border-dashed border-gray-300 my-3" />
          <div className="text-xs font-bold text-gray-700 mb-1">Foto Lainnya <span className="font-normal text-gray-400">(kondisi container, surat jalan, evidence lain)</span></div>
          {extras.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 mb-2">
              {extras.map(x => (
                <li key={x.id} className="relative">
                  <a href={x.url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={x.url} alt={dispatchPhotoLabel(x.category)} className="w-full h-20 object-cover rounded-md border border-gray-200" />
                  </a>
                  <div className="text-[10px] leading-tight text-gray-600 mt-0.5">{dispatchPhotoLabel(x.category)}{x.note ? ` · ${x.note}` : ''}</div>
                  <button type="button" onClick={() => removeExtra(x)} aria-label="Hapus foto"
                    className="absolute top-1 right-1 w-7 h-7 rounded-full bg-white/90 border border-gray-300 text-xs">✕</button>
                </li>
              ))}
            </ul>
          )}
          {pending.length > 0 && (
            <ul className="mb-2 space-y-1">
              {pending.map(p => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-[11px] bg-blue-50 border border-blue-200 rounded-md px-2 py-1">
                  <span className="min-w-0 truncate">🆕 {dispatchPhotoLabel(p.category)}{p.note ? ` · ${p.note}` : ''}</span>
                  <button type="button" onClick={() => setPending(list => list.filter(i => i.id !== p.id))} className="text-red-600 font-bold px-1">✕</button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-2 mb-2">
            <select value={extraCat} onChange={e => setExtraCat(e.target.value as DispatchPhotoCategory)}
              className="w-full min-h-11 border-2 border-gray-300 rounded-lg px-2 text-xs font-semibold bg-white">
              {DISPATCH_PHOTO_CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            <input type="text" value={extraNote} onChange={e => setExtraNote(e.target.value)} maxLength={200}
              placeholder={extraCat === 'OTHER' ? 'Keterangan (wajib)' : 'Keterangan (opsional)'}
              className="w-full min-h-11 border-2 border-gray-300 rounded-lg px-2 text-xs" />
          </div>
          <label className="mb-4 flex min-h-11 items-center justify-center rounded-md border-2 border-dashed border-gray-300 text-xs font-semibold text-gray-600 cursor-pointer">
            📷 Tambah foto {dispatchPhotoLabel(extraCat)}
            <input type="file" accept="image/*" capture="environment" className="hidden"
              onChange={e => { addPending(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button onClick={submit} disabled={busy} className="w-full min-h-12 rounded-lg bg-green-700 text-white font-bold disabled:opacity-60">
            {busy ? '⏳ Menyimpan...' : '💾 Simpan Foto'}
          </button>
        </>
      )}
    </Modal>
  );
}