/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useState } from 'react';
import { uploadPhoto } from '@/lib/storage';
import { MONITOR_PHOTO_KEYS, PRELOAD_PHOTO_FOLDER, monitorProgress, type MonitorPhotoKey } from '@/lib/preloadMonitoring';
import Modal from './Modal';
import { MonitorPhotoField, StepBadge } from './MonitorFields';
import { Notify } from './types';

export interface PreloadRow {
  po_number: string; arrival_time: string; total_box: number | null; serrico_trap_qty: number | null;
  beetle_found: number | null; nomor_kain_mori: string | null; inspected_by: string | null;
  photo_serrico_out_url: string | null; photo_serrico_in_url: string | null; photo_mori_url: string | null;
}

interface Props {
  po: string;
  rit: string;
  whId: string;
  totalBox: number;          // jumlah box staging PO ini (dari scan picking)
  existing: PreloadRow | null;
  stagingMori: string | null; // nomor kain mori dari monitoring staging (awal); tidak diinput ulang di sini
  checkerName: string;
  notify: Notify;
  onClose: () => void;
  onSaved: (row: PreloadRow) => void;
}

const PREFIX: Record<MonitorPhotoKey, string> = { photo_serrico_out_url: 'serrico_out', photo_serrico_in_url: 'serrico_in', photo_mori_url: 'mori' };
const STAMP_LABEL: Record<MonitorPhotoKey, string> = { photo_serrico_out_url: 'Serrico luar', photo_serrico_in_url: 'Serrico dalam', photo_mori_url: 'Kain mori' };

// Monitoring kain mori SEBELUM LOADING, per PO + RIT. Alur sama dengan monitoring staging (bisa bertahap):
//  1. Cek serrico trap PO (foto luar/dalam) + jumlah temuan beetle
//  2. Kain mori penutup (nomor + foto)
// Disimpan lewat API (tabel vcp-op-preload_monitoring_logs), PIC otomatis dari user login.
export default function PreloadMonitoringModal({ po, rit, whId, totalBox, existing, stagingMori, checkerName, notify, onClose, onSaved }: Props) {
  const defaultSerricoQty = Math.ceil(totalBox / 20);
  const [serricoInput, setSerricoInput] = useState(String(existing?.serrico_trap_qty ?? defaultSerricoQty));
  const [beetleInput, setBeetleInput] = useState(String(existing?.beetle_found ?? 0));
  const kainMori = stagingMori || existing?.nomor_kain_mori || '';
  const [photos, setPhotos] = useState<Record<MonitorPhotoKey, File | null>>({ photo_serrico_out_url: null, photo_serrico_in_url: null, photo_mori_url: null });
  const [busy, setBusy] = useState(false);

  const has = (k: MonitorPhotoKey) => !!photos[k] || !!existing?.[k];
  const serricoDone = has('photo_serrico_out_url') && has('photo_serrico_in_url');
  const moriDone = has('photo_mori_url') && !!kainMori.trim();
  const saved = monitorProgress(existing);
  const beetle = Number(beetleInput);

  const submit = async () => {
    const newPhotos = MONITOR_PHOTO_KEYS.filter(k => photos[k]);
    const changed = !existing || newPhotos.length > 0
      || (!!stagingMori && stagingMori !== (existing.nomor_kain_mori || ''))
      || serricoInput.trim() !== String(existing.serrico_trap_qty ?? '')
      || beetleInput.trim() !== String(existing.beetle_found ?? 0);
    if (!changed) return notify('⚠️ Belum ada foto / data baru untuk disimpan.', 'warning');
    const qty = Number(serricoInput);
    if (serricoInput.trim() === '' || !Number.isInteger(qty) || qty < 0) return notify('❌ Serrico Qty harus berupa angka bulat ≥ 0!', 'error');
    if (beetleInput.trim() === '' || !Number.isInteger(beetle) || beetle < 0) return notify('❌ Temuan beetle harus berupa angka bulat ≥ 0!', 'error');
    if (photos.photo_mori_url && !stagingMori) return notify('❌ Nomor kain mori belum ada di monitoring staging PO ini. Isi dulu di tab Monitoring.', 'error');

    setBusy(true);
    try {
      const urls: Partial<Record<MonitorPhotoKey, string>> = {};
      for (const k of newPhotos) {
        const what = k === 'photo_mori_url' && stagingMori ? `${STAMP_LABEL[k]} ${stagingMori}` : STAMP_LABEL[k];
        const url = await uploadPhoto(photos[k], PRELOAD_PHOTO_FOLDER(po), PREFIX[k], `Pre-loading · PO ${po} · ETA ${rit} · ${what}`);
        if (url) urls[k] = url;
      }
      const res = await fetch('/api/scanner/preload-monitoring', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          po, rit, wh_id: whId, total_box: totalBox, serrico_trap_qty: qty, beetle_found: beetle,
          photos: urls,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      const done = monitorProgress(j.row).complete;
      notify(beetle > 0
        ? `⚠️ Tersimpan. Ada ${beetle} temuan beetle di PO ${po}, laporkan ke supervisor.`
        : done ? '✅ Monitoring pre-loading lengkap tersimpan!' : '✅ Tersimpan sebagian. Lanjutkan sisanya nanti.',
      beetle > 0 ? 'warning' : 'success');
      onSaved(j.row);
    } catch (err: any) {
      notify(`❌ Error simpan monitoring: ${err.message}`, 'error');
    } finally { setBusy(false); }
  };

  const field = (k: MonitorPhotoKey, label: string) => (
    <MonitorPhotoField label={label} saved={existing?.[k]} picked={photos[k]} onPick={f => setPhotos(p => ({ ...p, [k]: f }))} />
  );
  const inputCls = 'w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold';

  return (
    <Modal title={`🧺 Monitoring Sebelum Loading (PO: ${po})`} onClose={onClose} accent="border-orange-500">
      <p className="text-[11px] text-gray-500 mb-3">
        ETA {rit} · Bisa diisi bertahap. Foto tersimpan: <strong>{saved.photos}/3</strong>
        {existing?.inspected_by ? <> · oleh {existing.inspected_by}</> : null}
      </p>

      <div className="border border-gray-200 rounded-lg p-3 mb-3">
        <div className="flex items-center justify-between mb-2">
          <span className="font-bold text-sm text-gray-800">1. Serrico Trap &amp; Beetle</span>
          <StepBadge done={serricoDone} />
        </div>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1">Total Box:</label>
            <input readOnly value={totalBox} className="w-full min-h-12 border-2 border-gray-200 bg-gray-100 rounded-lg px-3 font-semibold" />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1">Serrico Qty:</label>
            <input type="number" inputMode="numeric" min={0} step={1} value={serricoInput}
              onChange={e => setSerricoInput(e.target.value)} className={inputCls} />
            <span className="block text-[10px] text-gray-400 mt-0.5">Saran: {defaultSerricoQty}</span>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1">Temuan Beetle:</label>
            <input type="number" inputMode="numeric" min={0} step={1} value={beetleInput}
              onChange={e => setBeetleInput(e.target.value)}
              className={`${inputCls} ${beetle > 0 ? 'border-red-500 bg-red-50 text-red-700' : ''}`} />
            <span className={`block text-[10px] mt-0.5 ${beetle > 0 ? 'text-red-600 font-bold' : 'text-gray-400'}`}>
              {beetle > 0 ? 'Ada temuan!' : 'Normal: 0'}
            </span>
          </div>
        </div>
        {field('photo_serrico_out_url', '📷 Foto Serrico (Luar)')}
        {field('photo_serrico_in_url', '📷 Foto Serrico (Dalam)')}
      </div>

      <div className="border border-gray-200 rounded-lg p-3 mb-3">
        <div className="flex items-center justify-between mb-2">
          <span className="font-bold text-sm text-gray-800">2. Kain Mori (penutup)</span>
          <StepBadge done={moriDone} />
        </div>
        <div className="mb-3">
          <label className="block text-xs font-bold text-gray-500 mb-1">Nomor Kain Mori (dari monitoring staging):</label>
          <div className={`w-full min-h-12 flex items-center rounded-lg px-3 font-semibold border-2 ${
            kainMori ? 'border-gray-200 bg-gray-100' : 'border-red-300 bg-red-50 text-red-700 text-xs'}`}>
            {kainMori || 'Belum ada. Isi nomor kain mori di tab Monitoring (monitoring staging) dulu.'}
          </div>
        </div>
        {field('photo_mori_url', '📷 Foto Material + Kain Mori')}
      </div>

      <button onClick={submit} disabled={busy} className="w-full min-h-12 rounded-lg bg-orange-600 text-white font-bold disabled:opacity-60">
        {busy ? '⏳ Mengunggah Data...' : '💾 Simpan'}
      </button>
      <p className="text-[10px] text-gray-400 text-center mt-1">Tercatat sebagai: {checkerName.trim() || 'user login'}</p>
    </Modal>
  );
}
