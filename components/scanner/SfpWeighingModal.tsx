'use client';
// Penimbangan box gudang SFP saat preparation (tab Monitoring). Per box: scan SN -> isi Actual Weight -> hasil
// hitung tampil langsung (NOT OK merah) -> foto timbang + foto bottom (wajib) -> simpan dengan DN, jam & user login.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/apiClient';
import { uploadPhoto } from '@/lib/storage';
import { parseHMSBarcode } from '@/lib/utils';
import { SFP_TOLERANCE_PCT } from '@/config/sfpWeighing';
import { SFP_PHOTO_FOLDER, calcSfp, fmtKg, fmtWib, type SfpRecord } from '@/lib/sfpWeighing';
import { SegmentedTabs } from '@/components/ui/Tabs';
import Modal from './Modal';
import { MonitorPhotoField } from './MonitorFields';
import SfpWeighingList, { SfpRecordTable, SfpSummary } from './SfpWeighingList';
import type { Notify } from './types';

interface Props {
  po: string;
  rit: string;
  checkerName: string;
  notify: Notify;
  onClose: () => void;
}

type Tab = 'weigh' | 'history';

export default function SfpWeighingModal({ po, rit, checkerName, notify, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('weigh');
  const [records, setRecords] = useState<SfpRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [dn, setDn] = useState('');
  const [snRaw, setSnRaw] = useState('');
  const [actual, setActual] = useState('');
  const [photoWeigh, setPhotoWeigh] = useState<File | null>(null);
  const [photoBottom, setPhotoBottom] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const snRef = useRef<HTMLInputElement>(null);
  const actualRef = useRef<HTMLInputElement>(null);

  const fetchRecords = useCallback((withDn: boolean) => {
    const q = new URLSearchParams({ po, rit });
    if (withDn) q.set('dn', '1');
    return api<{ rows: SfpRecord[]; dnSuggest: string | null }>(`/api/scanner/sfp-weighing?${q}`)
      .catch((e: Error) => {
        notify(`⚠️ Gagal memuat data penimbangan: ${e.message}`, 'warning', true);
        return null;
      });
  }, [po, rit, notify]);

  useEffect(() => {
    let alive = true;
    fetchRecords(true).then(res => {
      if (!alive) return;
      if (res) {
        setRecords(res.rows);
        if (res.dnSuggest) setDn(cur => cur || res.dnSuggest || '');
      }
      setLoading(false);
    });
    return () => { alive = false; };
  }, [fetchRecords]);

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

  const reset = () => {
    setSnRaw(''); setActual(''); setPhotoWeigh(null); setPhotoBottom(null);
    setTimeout(() => snRef.current?.focus(), 0);
  };

  const submit = async () => {
    if (!dn.trim()) return notify('❌ Isi No. DN dulu.', 'error');
    if (!valid) return notify('❌ Scan Serial No (barcode 31 karakter) dulu.', 'error');
    if (!calc) return notify('❌ Isi Actual Weight (kg) hasil timbangan.', 'error');
    if (!photoWeigh && !prev?.photo_weighing_url) return notify('❌ Foto saat penimbangan wajib.', 'error');
    if (!photoBottom && !prev?.photo_bottom_url) return notify('❌ Foto kondisi bottom box wajib.', 'error');
    setBusy(true);
    try {
      const folder = SFP_PHOTO_FOLDER(po);
      const ctx = `Timbang SFP · PO ${po} · ETA ${rit} · ${valid.serialNumber}`;
      const photos: Record<string, string | null> = {
        photo_weighing_url: await uploadPhoto(photoWeigh, folder, 'timbang', `${ctx} · ${fmtKg(actualNum)} kg`),
        photo_bottom_url: await uploadPhoto(photoBottom, folder, 'bottom', `${ctx} · Bottom`),
      };
      const res = await api<{ row: SfpRecord; updated: boolean; scanned: boolean }>('/api/scanner/sfp-weighing', {
        method: 'POST',
        json: { po, rit, dn_number: dn.trim(), serial_number: valid.serialNumber, actual_weight_kg: actualNum, photos },
      });
      const okMsg = res.row.status === 'OK' ? '✅ OK' : '⛔ NOT OK';
      if (!res.scanned) notify(`⚠️ ${okMsg} tersimpan, tapi SN ini belum di-scan di PO ${po}. Cek box-nya.`, 'warning');
      else notify(`${okMsg} · ${valid.lotCode} ${res.updated ? 'ditimbang ulang' : 'tersimpan'}`, res.row.status === 'OK' ? 'success' : 'error');
      reset();
      const fresh = await fetchRecords(false);
      if (fresh) setRecords(fresh.rows);
    } catch (e) {
      notify(`❌ Gagal simpan: ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(false); }
  };

  const lbl = 'block text-xs font-bold text-gray-500 mb-1';
  const inp = 'w-full min-h-12 border-2 border-gray-300 rounded-lg px-3 font-semibold';
  const cell = (label: string, value: string, strong = false) => (
    <div className="flex justify-between gap-2 py-0.5">
      <span className="text-gray-500">{label}</span>
      <span className={`tabular-nums ${strong ? 'font-extrabold' : 'font-semibold'}`}>{value}</span>
    </div>
  );

  return (
    <Modal title={`⚖️ Penimbangan Box SFP (PO: ${po})`} onClose={onClose} accent="border-indigo-500" wide>
      <SegmentedTabs className="mb-3" ariaLabel="Penimbangan" value={tab} onChange={setTab}
        items={[{ key: 'weigh', label: '⚖️ Timbang' }, { key: 'history', label: '📋 Riwayat & Export' }]} />

      {tab === 'weigh' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <div>
              <label className={lbl}>No. DN:</label>
              <input value={dn} onChange={e => setDn(e.target.value.toUpperCase())} placeholder="Contoh: SA0003..." className={`${inp} uppercase`} />
            </div>
            <div>
              <label className={lbl}>Serial No (scan barcode):</label>
              <input ref={snRef} value={snRaw} onChange={e => setSnRaw(e.target.value)} onKeyDown={onSnKey} autoFocus
                autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Scan SN box..."
                className={`${inp} font-mono text-sm ${parsed && !parsed.isValid ? 'border-red-400' : ''}`} />
              {parsed && !parsed.isValid && <span className="block text-[11px] text-red-600 mt-0.5">{parsed.message}</span>}
            </div>
          </div>

          {valid && (
            <div className="text-xs bg-gray-50 border border-gray-200 rounded-lg p-2 mb-3 grid grid-cols-3 gap-2">
              <div><span className="text-gray-500 block">Item</span><b>{valid.lotCode}</b></div>
              <div><span className="text-gray-500 block">Gross Weight</span><b className="tabular-nums">{fmtKg(valid.grossWeight)}</b></div>
              <div><span className="text-gray-500 block">Net Weight</span><b className="tabular-nums">{fmtKg(valid.netWeight)}</b></div>
              {prev && (
                <div className="col-span-3 text-amber-800 bg-amber-50 rounded p-1.5">
                  ⚠️ Box ini sudah ditimbang {fmtWib(prev.weighed_at)} ({fmtKg(Number(prev.actual_weight_kg))} kg, {prev.status}). Simpan lagi = timbang ulang (data lama diganti).
                </div>
              )}
            </div>
          )}

          <div className="mb-3">
            <label className={lbl}>Actual Weight (kg, hasil timbangan):</label>
            <input ref={actualRef} type="text" inputMode="decimal" value={actual} onChange={e => setActual(e.target.value.replace(/[^0-9.,]/g, ''))}
              placeholder="0.00" disabled={!valid}
              className={`${inp} text-2xl text-center disabled:bg-gray-100 ${bad ? 'border-red-500 text-red-700' : calc ? 'border-green-600' : ''}`} />
          </div>

          {/* HASIL HITUNG LIVE */}
          <div className={`rounded-lg border-2 p-3 mb-3 text-xs ${bad ? 'border-red-500 bg-red-50' : calc ? 'border-green-500 bg-green-50' : 'border-gray-200 bg-gray-50'}`}>
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-gray-700">Hasil hitung (berbasis Net)</span>
              <span className={`px-3 py-1 rounded-md font-extrabold text-sm ${bad ? 'bg-red-600 text-white' : calc ? 'bg-green-700 text-white' : 'bg-gray-200 text-gray-500'}`}>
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

          <MonitorPhotoField label="📷 Foto saat penimbangan (wajib)" saved={prev?.photo_weighing_url} picked={photoWeigh} onPick={setPhotoWeigh} />
          <MonitorPhotoField label="📷 Foto kondisi bottom box (wajib)" saved={prev?.photo_bottom_url} picked={photoBottom} onPick={setPhotoBottom} />

          <button onClick={submit} disabled={busy} className="w-full min-h-12 rounded-lg bg-indigo-600 text-white font-bold disabled:opacity-60">
            {busy ? '⏳ Menyimpan...' : '💾 Simpan Timbangan'}
          </button>
          <p className="text-[10px] text-gray-400 text-center mt-1">Tercatat sebagai: {checkerName.trim() || 'anon'}</p>

          <div className="mt-4 border-t border-gray-200 pt-3 space-y-2">
            <div className="font-bold text-sm text-gray-800">Box ditimbang di PO ini (ETA {rit})</div>
            {loading ? <p className="text-center text-xs text-gray-500 py-3">⏳ Memuat...</p> : (
              <>
                <SfpSummary rows={records} />
                <SfpRecordTable rows={records} showPo={false} />
              </>
            )}
          </div>
        </>
      ) : (
        <SfpWeighingList defaultPo={po} notify={(m, t) => notify(m, t, true)} />
      )}
    </Modal>
  );
}
