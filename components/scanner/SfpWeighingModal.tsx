'use client';
// Penimbangan box gudang SFP saat preparation (tab Monitoring), referensi PO + ETA (tanpa input DN).
// Per box: scan SN -> isi Actual Weight -> hasil hitung tampil langsung (NOT OK merah) -> simpan (jam & user login).
// Simpan = scan monitoring biasa untuk SN itu (Target Lot Progress naik) + simpan berat; tidak perlu scan 2x.
// Foto evidence berat & bottom terpisah dari box: ditambah kapan saja, jumlah bebas, disimpan per TANGGAL-PO-RIT
// (alur lapangan: 2 box ditimbang di timbangan kiri & kanan, foto angka timbangan, lalu bottom difoto saat box diangkat).
// Riwayat lintas PO + export ada di Dashboard > Outbound.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiScan } from '@/lib/apiClient';
import { uploadPhoto } from '@/lib/storage';
import { parseHMSBarcode } from '@/lib/utils';
import { SFP_TOLERANCE_PCT } from '@/config/sfpWeighing';
import {
  SFP_PHOTO_FOLDER, SFP_PHOTO_LABEL, calcSfp, fmtKg, fmtWib,
  type SfpPhoto, type SfpPhotoCategory, type SfpRecord,
} from '@/lib/sfpWeighing';
import Modal from './Modal';
import { SfpRecordTable, SfpSummary } from './SfpWeighingList';
import type { Notify } from './types';
import type { ScanOutcome } from './useScanQueue';

interface Props {
  po: string;
  rit: string;
  date: string; // arrival_date order (folder foto TANGGAL-PO-RIT)
  checkerName: string;
  notify: Notify;
  /** Scan monitoring biasa untuk SN ini (Target Lot Progress ikut naik). Selesai setelah operator menjawab konfirmasi (kalau ada).
   *  rejected = ditolak / dibatalkan, failed = belum terkirim -> berat tidak disimpan */
  onScan: (sn: string) => Promise<ScanOutcome>;
  /** Data timbang (dan scan box-nya) dihapus -> progres PO perlu dimuat ulang */
  onDeleted: () => void;
  onClose: () => void;
}

export default function SfpWeighingModal({ po, rit, date, checkerName, notify, onScan, onDeleted, onClose }: Props) {
  const [records, setRecords] = useState<SfpRecord[]>([]);
  const [photos, setPhotos] = useState<SfpPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [snRaw, setSnRaw] = useState('');
  const [actual, setActual] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<SfpPhotoCategory | null>(null);
  const snRef = useRef<HTMLInputElement>(null);
  const actualRef = useRef<HTMLInputElement>(null);

  const fetchData = useCallback(() =>
    api<{ rows: SfpRecord[]; photos: SfpPhoto[] }>(`/api/scanner/sfp-weighing?${new URLSearchParams({ po, rit })}`)
      .catch((e: Error) => {
        notify(`⚠️ Gagal memuat data penimbangan: ${e.message}`, 'warning', true);
        return null;
      }), [po, rit, notify]);

  useEffect(() => {
    let alive = true;
    fetchData().then(res => {
      if (!alive) return;
      if (res) { setRecords(res.rows); setPhotos(res.photos); }
      setLoading(false);
    });
    return () => { alive = false; };
  }, [fetchData]);

  const sn = snRaw.trim().toUpperCase();
  const parsed = useMemo(() => (sn ? parseHMSBarcode(sn) : null), [sn]);
  const valid = parsed?.isValid ? parsed : null;
  const actualNum = Number(actual.replace(',', '.'));
  const calc = valid && actual.trim() ? calcSfp(valid.grossWeight, valid.netWeight, actualNum, SFP_TOLERANCE_PCT) : null;
  const prev = valid ? records.find(r => r.serial_number.toUpperCase() === valid.serialNumber.toUpperCase()) : undefined;
  const bad = calc?.status === 'NOT OK';

  const onSnKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const p = parseHMSBarcode(e.currentTarget.value.trim().toUpperCase());
    if (!p.isValid) return notify(`❌ ${p.message}`, 'error');
    actualRef.current?.focus();
  };

  const submit = async () => {
    if (busy) return;
    if (!valid) return notify('❌ Scan Serial No (barcode 31 karakter) dulu.', 'error');
    if (!calc) return notify('❌ Isi Actual Weight (kg) hasil timbangan.', 'error');
    setBusy(true);
    try {
      // 1) Scan monitoring dulu (validasi LOT / over picking / fumigasi sama dengan scan biasa). Ditolak -> berat tidak disimpan.
      const scan = await onScan(valid.serialNumber);
      if (scan === 'rejected' || scan === 'failed') return;
      // 2) Simpan berat
      const { data: res } = await apiScan<{ row: SfpRecord; updated: boolean; scanned: boolean }>('/api/scanner/sfp-weighing', {
        method: 'POST', json: { po, rit, serial_number: valid.serialNumber, actual_weight_kg: actualNum },
      });
      const okMsg = res.row.status === 'OK' ? '✅ OK' : '⛔ NOT OK';
      const scanMsg = scan === 'saved' ? ' + scan tercatat' : '';
      notify(`${okMsg} · ${valid.lotCode} ${res.updated ? 'ditimbang ulang' : 'tersimpan'}${scanMsg}`, res.row.status === 'OK' ? 'success' : 'error', res.row.status === 'OK');
      setRecords(cur => [res.row, ...cur.filter(r => r.id !== res.row.id)]);
      setSnRaw(''); setActual('');
      setTimeout(() => snRef.current?.focus(), 0);
    } catch (e) {
      notify(`❌ Gagal simpan: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  // Beberapa foto sekaligus: masing-masing di-stamp, upload, lalu dicatat (gagal satu tidak membatalkan yang lain)
  const addPhotos = async (category: SfpPhotoCategory, files: FileList | null) => {
    const list = Array.from(files || []);
    if (list.length === 0) return;
    setUploading(category);
    let ok = 0;
    for (const file of list) {
      try {
        const url = await uploadPhoto(file, SFP_PHOTO_FOLDER(date, po, rit), category === 'WEIGHT' ? 'berat' : 'bottom',
          `Timbang SFP · PO ${po} · ETA ${rit.slice(0, 5)} · ${SFP_PHOTO_LABEL[category]}`);
        const { photo } = await api<{ photo: SfpPhoto }>('/api/scanner/sfp-weighing/photos', {
          method: 'POST', json: { po, rit, category, photo_url: url },
        });
        setPhotos(cur => [...cur, photo]);
        ok++;
      } catch (e) {
        notify(`❌ Gagal upload foto: ${e instanceof Error ? e.message : e}`, 'error');
      }
    }
    setUploading(null);
    if (ok > 0) notify(`✅ ${ok} ${SFP_PHOTO_LABEL[category].toLowerCase()} tersimpan`, 'success', true);
  };

  const removeRecord = async (r: SfpRecord) => {
    if (!window.confirm(`Hapus data timbang box ${r.serial_number}?\nScan monitoring box ini di PO ${po} ikut dihapus (Target Lot Progress berkurang).`)) return;
    try {
      const res = await api<{ scanDeleted: number }>(`/api/scanner/sfp-weighing?id=${r.id}`, { method: 'DELETE' });
      setRecords(cur => cur.filter(x => x.id !== r.id));
      notify(`🗑️ Data timbang dihapus${res.scanDeleted ? ' + scan box-nya' : ''}`, 'success', true);
      onDeleted();
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    }
  };

  const removePhoto = async (p: SfpPhoto) => {
    if (!window.confirm('Hapus foto ini?')) return;
    try {
      await api(`/api/scanner/sfp-weighing/photos?id=${p.id}`, { method: 'DELETE' });
      setPhotos(cur => cur.filter(x => x.id !== p.id));
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    }
  };

  const lbl = 'block text-note font-semibold text-mute mb-1';
  const inp = 'w-full min-h-12 border-2 border-mute px-3 font-semibold';
  const cell = (label: string, value: string, strong = false) => (
    <div className="flex justify-between gap-2 py-0.5">
      <span className="text-mute">{label}</span>
      <span className={`tabular-nums ${strong ? 'font-extrabold' : 'font-semibold'}`}>{value}</span>
    </div>
  );

  const photoGroup = (category: SfpPhotoCategory) => {
    const list = photos.filter(p => p.category === category);
    return (
      <div className="border border-line p-2">
        <div className="flex items-center justify-between mb-2">
          <span className="text-note font-bold text-ink">{SFP_PHOTO_LABEL[category]} <span className="text-mute">({list.length})</span></span>
          <label className={`min-h-tap px-3 inline-flex items-center text-note font-bold cursor-pointer ${uploading ? 'bg-track text-mute' : 'bg-ink text-page'}`}>
            {uploading === category ? 'Upload...' : 'Tambah foto'}
            <input type="file" accept="image/*" capture="environment" multiple className="hidden" disabled={!!uploading}
              onChange={e => { const f = e.target.files; addPhotos(category, f).finally(() => { e.target.value = ''; }); }} />
          </label>
        </div>
        {list.length === 0 ? <p className="text-note text-mute">Belum ada foto.</p> : (
          <div className="flex flex-wrap gap-2">
            {list.map(p => (
              <div key={p.id}>
                <a href={p.photo_url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.photo_url} alt={SFP_PHOTO_LABEL[category]} className="w-20 h-20 object-cover border border-line" />
                </a>
                <button onClick={() => removePhoto(p)} aria-label="Hapus foto"
                  className="mt-1 block min-h-tap w-20 border border-mute text-note font-bold">Hapus</button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal title="Timbang box SFP" onClose={onClose} wide>
      <p className="text-note text-mute mb-3">Referensi: PO <b>{po}</b> · ETA <b>{rit.slice(0, 5)}</b> · Tgl {date || '-'}</p>

      {/* 1. TIMBANG PER BOX */}
      <div className="border border-line p-3 mb-3">
        <div className="text-lead font-extrabold text-ink">1. Timbang box</div>
        <p className="text-note text-mute mb-2">Simpan timbangan otomatis juga mencatat scan monitoring box ini (Target Lot Progress ikut naik), jadi tidak perlu scan dua kali.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
          <div>
            <label className={lbl}>Serial No (scan barcode):</label>
            <input ref={snRef} value={snRaw} onChange={e => setSnRaw(e.target.value)} onKeyDown={onSnKey} autoFocus
              autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Scan SN box..."
              className={`${inp} font-mono text-sm ${parsed && !parsed.isValid ? 'border-red-400' : ''}`} />
            {parsed && !parsed.isValid && <span className="block text-note text-bad-ink mt-0.5">{parsed.message}</span>}
          </div>
          <div>
            <label className={lbl}>Actual Weight (kg):</label>
            <input ref={actualRef} type="text" inputMode="decimal" value={actual} onChange={e => setActual(e.target.value.replace(/[^0-9.,]/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
              placeholder="0.00" disabled={!valid}
              className={`${inp} text-xl text-center disabled:bg-soft ${bad ? 'border-red-500 text-bad-ink' : calc ? 'border-green-600' : ''}`} />
          </div>
        </div>

        {valid && (
          <div className="text-note bg-soft border border-line p-2 mb-2 grid grid-cols-3 gap-2">
            <div><span className="text-mute block">Item</span><b>{valid.lotCode}</b></div>
            <div><span className="text-mute block">Gross Weight</span><b className="tabular-nums">{fmtKg(valid.grossWeight)}</b></div>
            <div><span className="text-mute block">Net Weight</span><b className="tabular-nums">{fmtKg(valid.netWeight)}</b></div>
            {prev && (
              <div className="col-span-3 text-warn-ink bg-soft rounded p-1.5">
                Box ini sudah ditimbang {fmtWib(prev.weighed_at)} ({fmtKg(Number(prev.actual_weight_kg))} kg, {prev.status}). Simpan lagi = timbang ulang.
              </div>
            )}
          </div>
        )}

        {/* HASIL HITUNG LIVE */}
        <div className={`rounded-lg border-2 p-3 mb-3 text-note ${bad ? 'border-red-500 bg-red-50' : calc ? 'border-green-500 bg-green-50' : 'border-line bg-soft'}`}>
          <div className="flex items-center justify-between mb-2">
            <span className="font-bold text-ink">Hasil hitung (berbasis Net)</span>
            <span className={`px-3 py-1 font-extrabold text-sm ${bad ? 'bg-bad text-on-status' : calc ? 'bg-ok text-on-status' : 'bg-gray-200 text-mute'}`}>
              {calc ? calc.status : '—'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
            {cell('Carton Weight', fmtKg(calc?.cartonWeight))}
            {cell('Actual Net Weight', fmtKg(calc?.actualNetWeight), true)}
            {cell('GAP', fmtKg(calc?.gap), true)}
            {cell('GAP (%)', calc ? `${fmtKg(calc.gapPct)}%` : '—', true)}
            {cell('Tolerance (%)', `${fmtKg(SFP_TOLERANCE_PCT)}%`)}
            {cell('Tolerance (Weight)', fmtKg(calc?.toleranceWeight))}
            {cell('Top', fmtKg(calc?.top))}
            {cell('Bottom', fmtKg(calc?.bottom))}
          </div>
        </div>

        <button onClick={submit} disabled={busy || !calc} className="inline-flex w-full items-center justify-center gap-2 min-h-act bg-ink text-lead font-extrabold text-page disabled:opacity-60">
          {busy ? 'Menyimpan...' : 'Simpan Timbangan'}
        </button>
        <p className="text-note text-mute text-center mt-1">Tercatat sebagai: {checkerName.trim() || 'anon'}</p>
      </div>

      {/* 2. FOTO EVIDENCE (per TANGGAL-PO-RIT, jumlah bebas) */}
      <div className="border border-line p-3 mb-3 space-y-2">
        <div className="text-lead font-extrabold text-ink">2. Foto evidence PO ini</div>
        <p className="text-note text-mute">Tidak perlu per box: tambahkan foto angka timbangan dan kondisi bottom kapan saja, berapa pun jumlahnya.</p>
        {photoGroup('WEIGHT')}
        {photoGroup('BOTTOM')}
      </div>

      {/* 3. BOX SUDAH DITIMBANG */}
      <div className="space-y-2">
        <div className="text-lead font-extrabold text-ink">3. Box ditimbang di PO ini</div>
        {loading ? <p className="text-center text-note text-mute py-3">Memuat...</p> : (
          <>
            <SfpSummary rows={records} />
            <SfpRecordTable rows={records} showPo={false} onDelete={removeRecord} />
          </>
        )}
      </div>
    </Modal>
  );
}
