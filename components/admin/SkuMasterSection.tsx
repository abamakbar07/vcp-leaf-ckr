/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { getVal, readFirstSheet, writeWorkbook, SKU_TEMPLATE } from '@/lib/excel';
import { DEFAULT_STD_NET, normalizeMaterialType, type SkuMasterRow } from '@/lib/sku';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  rows: SkuMasterRow[];
  hasTypeColumn: boolean;
  onSaved: () => void;
  notify: (msg: string, type?: ToastType) => void;
}

// Satu baris hasil baca file. undefined = kolom itu tidak ada / sel kosong -> nilai lama di database dipertahankan
interface DraftRow { lot_code: string; std?: number; type?: string }
type DraftStatus = 'BARU' | 'UBAH' | 'SAMA';

const WEIGHT_KEYS = ['std_net_weight_kg', 'net_weight', 'net', 'weight', 'berat'];
const TYPE_KEYS = ['material_type', 'material type', 'type material', 'type', 'tipe material', 'tipe', 'jenis'];
const LOT_KEYS = ['lot_code', 'lot', 'sku', 'item'];
const SHOW_LIMIT = 300;

const hasHeader = (row: Record<string, any>, keys: string[]) =>
  Object.keys(row).some(h => keys.some(k => h.trim().toLowerCase() === k.toLowerCase()));

export default function SkuMasterSection({ rows, hasTypeColumn, onSaved, notify }: Props) {
  const [draft, setDraft] = useState<DraftRow[]>([]);
  const [fileCols, setFileCols] = useState({ weight: false, type: false });
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  const [onlyNoType, setOnlyNoType] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [savingLot, setSavingLot] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const current = useMemo(() => new Map(rows.map(r => [r.lot_code, r] as const)), [rows]);
  const knownTypes = useMemo(() => Array.from(new Set(rows.map(r => r.material_type).filter(Boolean) as string[])).sort(), [rows]);
  const noTypeCount = useMemo(() => rows.filter(r => !r.material_type).length, [rows]);

  const onFile = async (file: File) => {
    try {
      const raw = await readFirstSheet(file);
      if (raw.length === 0) return notify('❌ File SKU Master kosong!', 'error');
      const weightCol = hasHeader(raw[0], WEIGHT_KEYS);
      const typeCol = hasHeader(raw[0], TYPE_KEYS);
      if (!weightCol && !typeCol) return notify('❌ Butuh minimal satu kolom: std_net_weight_kg atau material_type.', 'error');

      const agg = new Map<string, DraftRow>(); // SKU dobel di file: baris terakhir menang
      raw.forEach(row => {
        const lot = String(getVal(row, LOT_KEYS)).trim();
        if (!lot) return;
        const d: DraftRow = { lot_code: lot };
        if (weightCol) { const w = parseFloat(getVal(row, WEIGHT_KEYS)); if (w > 0) d.std = w; }
        if (typeCol) { const t = normalizeMaterialType(getVal(row, TYPE_KEYS)); if (t) d.type = t; }
        agg.set(lot, { ...agg.get(lot), ...d });
      });
      if (agg.size === 0) return notify('❌ Kolom SKU / Lot Code tidak terdeteksi!', 'error');
      setFileCols({ weight: weightCol, type: typeCol });
      setDraft(Array.from(agg.values()));
      if (typeCol && !hasTypeColumn) notify('⚠️ Kolom material_type belum ada di database. Jalankan migration 20261201_sku_material_type.sql dulu.', 'warning');
    } catch (err: any) { notify(`❌ Gagal membaca file SKU: ${err.message}`, 'error'); }
    if (fileRef.current) fileRef.current.value = '';
  };

  // Gabungkan nilai file dengan data yang sudah ada -> hasil akhir + status per baris
  const preview = useMemo(() => draft.map(d => {
    const cur = current.get(d.lot_code);
    const std = d.std ?? cur?.std_net_weight_kg ?? DEFAULT_STD_NET;
    const type = d.type ?? cur?.material_type ?? null;
    const stdChanged = !!cur && std !== cur.std_net_weight_kg;
    const typeChanged = !!cur && type !== (cur.material_type ?? null);
    const status: DraftStatus = !cur ? 'BARU' : stdChanged || typeChanged ? 'UBAH' : 'SAMA';
    return { lot_code: d.lot_code, std, type, cur, stdChanged, typeChanged, status, defaultedStd: !cur && d.std === undefined };
  }), [draft, current]);

  const counts = useMemo(() => ({
    baru: preview.filter(p => p.status === 'BARU').length,
    ubah: preview.filter(p => p.status === 'UBAH').length,
    sama: preview.filter(p => p.status === 'SAMA').length,
    defaulted: preview.filter(p => p.defaultedStd).length,
  }), [preview]);

  const toSave = useMemo(() => preview.filter(p => !onlyChanged || p.status !== 'SAMA'), [preview, onlyChanged]);

  const payload = (p: { lot_code: string; std: number; type: string | null }) => ({
    lot_code: p.lot_code,
    std_net_weight_kg: p.std,
    ...(hasTypeColumn ? { material_type: p.type } : {}),
  });

  const save = async () => {
    if (toSave.length === 0) return notify('ℹ️ Tidak ada perubahan untuk disimpan.', 'warning');
    setSaving(true);
    try {
      const data = toSave.map(payload);
      for (let i = 0; i < data.length; i += 500) {
        const { error } = await supabase.from('vcp-op-sku_master').upsert(data.slice(i, i + 500), { onConflict: 'lot_code' });
        if (error) throw error;
      }
      notify(`🎉 SKU Master diperbarui: ${counts.baru} baru, ${counts.ubah} diubah.`, 'success');
      setDraft([]);
      onSaved();
    } catch (err: any) { notify(`❌ Gagal simpan SKU: ${err.message}`, 'error'); }
    finally { setSaving(false); }
  };

  // Edit manual satu SKU langsung di tabel
  const saveRow = async (r: SkuMasterRow, field: 'type' | 'weight') => {
    const key = `${r.lot_code}:${field}`;
    const raw = edits[key];
    if (raw === undefined) return;
    const clear = () => setEdits(p => { const n = { ...p }; delete n[key]; return n; });
    let update: Record<string, any>;
    if (field === 'type') {
      const t = normalizeMaterialType(raw);
      if (t === r.material_type) return clear();
      update = { material_type: t };
    } else {
      const w = parseFloat(raw);
      if (!(w > 0)) { notify('⚠️ Berat standar harus lebih dari 0.', 'warning'); return clear(); }
      if (w === r.std_net_weight_kg) return clear();
      update = { std_net_weight_kg: w };
    }
    setSavingLot(r.lot_code);
    try {
      const { error } = await supabase.from('vcp-op-sku_master').update(update).eq('lot_code', r.lot_code);
      if (error) throw error;
      clear();
      onSaved();
    } catch (err: any) { notify(`❌ Gagal simpan ${r.lot_code}: ${err.message}`, 'error'); }
    finally { setSavingLot(null); }
  };

  const listed = useMemo(() => {
    const needles = q.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
    return rows.filter(r =>
      (!onlyNoType || !r.material_type) &&
      (needles.length === 0 || needles.some(n => r.lot_code.toLowerCase().includes(n) || (r.material_type || '').toLowerCase().includes(n))));
  }, [rows, q, onlyNoType]);

  const downloadCurrent = () =>
    writeWorkbook([{ name: 'SKU Master', rows: rows.map(r => ({ lot_code: r.lot_code, std_net_weight_kg: r.std_net_weight_kg, material_type: r.material_type ?? '' })) }], 'SKU_Master_Current.xlsx');

  const chip = (s: DraftStatus) => s === 'BARU' ? 'bg-green-100 text-green-900' : s === 'UBAH' ? 'bg-orange-100 text-orange-900' : 'bg-gray-200 text-gray-600';

  return (
    <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-4">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <h2 className="font-bold text-base text-gray-900">1. SKU Master: Net Weight &amp; Material Type</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => writeWorkbook([{ name: 'SKU Master', rows: SKU_TEMPLATE }], 'Template_SKU_Master.xlsx')} className="px-3 min-h-10 rounded-md border border-gray-300 text-xs font-bold bg-white">📥 Template</button>
          <button onClick={downloadCurrent} disabled={rows.length === 0} className="px-3 min-h-10 rounded-md border border-gray-300 text-xs font-bold bg-white disabled:opacity-50">📤 SKU Saat Ini</button>
          {draft.length > 0 && (
            <button onClick={save} disabled={saving} className="px-3 min-h-10 rounded-md bg-green-700 text-white text-xs font-bold disabled:opacity-60">
              {saving ? '⏳...' : `💾 Simpan ${toSave.length} SKU`}
            </button>
          )}
        </div>
      </div>

      <p className="text-xs text-gray-500 mb-2">
        Kolom: <strong>lot_code</strong> + <strong>std_net_weight_kg</strong> dan/atau <strong>material_type</strong>.
        Terdaftar <strong>{rows.length}</strong> SKU{hasTypeColumn && <>, <strong>{noTypeCount}</strong> belum punya type</>}.
        Upload bersifat update: SKU yang sudah ada diperbarui, SKU baru ditambahkan, dan kolom yang tidak ada di file tidak mengubah nilai lama
        (upload file berisi <em>lot_code + material_type</em> saja aman untuk mengisi type tanpa menyentuh berat).
      </p>
      {!hasTypeColumn && (
        <div className="mb-2 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
          ⚠️ Kolom <code>material_type</code> belum ada di database. Jalankan <code>supabase/migrations/20261201_sku_material_type.sql</code> di Supabase SQL Editor.
        </div>
      )}

      <div onClick={() => fileRef.current?.click()}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
        className="border-2 border-dashed border-amber-500 bg-amber-50 rounded-lg p-6 text-center cursor-pointer font-bold text-gray-800">
        🏷️ Drag &amp; Drop / Klik untuk Upload File SKU Master
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      </div>

      {draft.length > 0 && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm mb-1">
            <span className="font-bold text-gray-600">Preview ({draft.length} SKU):</span>
            <span className="text-green-700 font-bold">{counts.baru} baru</span>
            <span className="text-orange-700 font-bold">{counts.ubah} diubah</span>
            <span className="text-gray-500">{counts.sama} sama</span>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
              <input type="checkbox" className="accent-gray-900" checked={onlyChanged} onChange={e => setOnlyChanged(e.target.checked)} />
              Simpan hanya yang berubah
            </label>
            <button onClick={() => setDraft([])} className="text-xs font-bold text-red-700 underline">Batal</button>
          </div>
          <div className="text-[11px] text-gray-500 mb-1">
            File berisi kolom: {[fileCols.weight && 'berat', fileCols.type && 'material type'].filter(Boolean).join(' + ')}.
            {counts.defaulted > 0 && <span className="text-orange-700 font-semibold"> {counts.defaulted} SKU baru tanpa berat di file dipakai default {DEFAULT_STD_NET} kg.</span>}
          </div>
          <div className="max-h-72 overflow-auto border border-gray-200 rounded-md">
            <table className="w-full text-xs whitespace-nowrap">
              <thead className="bg-gray-900 text-white sticky top-0"><tr><th className="p-2 text-left">SKU / Lot Code</th><th className="p-2 text-left">Net Std</th><th className="p-2 text-left">Material Type</th><th className="p-2 text-left">Status</th></tr></thead>
              <tbody>
                {preview.slice(0, SHOW_LIMIT).map(p => (
                  <tr key={p.lot_code} className="border-b">
                    <td className="p-2 font-bold">{p.lot_code}</td>
                    <td className="p-2">{p.stdChanged ? <><span className="text-gray-400 line-through">{p.cur!.std_net_weight_kg}</span> → <strong>{p.std}</strong></> : p.std} kg</td>
                    <td className="p-2">{p.typeChanged ? <><span className="text-gray-400 line-through">{p.cur!.material_type ?? '-'}</span> → <strong>{p.type ?? '-'}</strong></> : (p.type ?? '-')}</td>
                    <td className="p-2"><span className={`px-2 py-0.5 rounded font-bold ${chip(p.status)}`}>{p.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.length > SHOW_LIMIT && <div className="text-[11px] text-gray-500 mt-1">Menampilkan {SHOW_LIMIT} dari {preview.length} baris (semua tetap diproses).</div>}
        </div>
      )}

      {/* Daftar SKU + edit manual */}
      <div className="mt-4 border-t border-gray-200 pt-3">
        <div className="flex flex-wrap items-end gap-2 mb-2">
          <div className="flex-1 min-w-48">
            <label className="block text-xs font-bold text-gray-500 mb-1">Cari SKU / type</label>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="LB8333 LQ9223 atau LAMINA..." className="w-full min-h-10 border border-gray-300 rounded-md p-2 bg-white text-sm font-semibold" />
          </div>
          {hasTypeColumn && (
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold min-h-10 cursor-pointer">
              <input type="checkbox" className="accent-gray-900" checked={onlyNoType} onChange={e => setOnlyNoType(e.target.checked)} /> Belum ada type ({noTypeCount})
            </label>
          )}
        </div>
        <datalist id="skuTypeList">{knownTypes.map(t => <option key={t} value={t} />)}</datalist>
        <div className="max-h-80 overflow-auto border border-gray-200 rounded-md">
          <table className="w-full text-xs">
            <thead className="bg-gray-900 text-white sticky top-0"><tr><th className="p-2 text-left">SKU</th><th className="p-2 text-left">Net Std (kg)</th><th className="p-2 text-left">Material Type</th></tr></thead>
            <tbody>
              {listed.length === 0 && <tr><td colSpan={3} className="p-3 text-center text-gray-500">Tidak ada SKU yang cocok.</td></tr>}
              {listed.slice(0, SHOW_LIMIT).map(r => {
                const kT = `${r.lot_code}:type`, kW = `${r.lot_code}:weight`;
                const onKey = (field: 'type' | 'weight') => (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } else if (e.key === 'Escape') { setEdits(p => { const n = { ...p }; delete n[`${r.lot_code}:${field}`]; return n; }); (e.target as HTMLInputElement).blur(); } };
                return (
                  <tr key={r.lot_code} className="border-b">
                    <td className="p-2 font-bold">{r.lot_code}</td>
                    <td className="p-2">
                      <input type="number" inputMode="decimal" step="any" min="0" value={edits[kW] ?? String(r.std_net_weight_kg)} disabled={savingLot === r.lot_code}
                        onChange={e => setEdits(p => ({ ...p, [kW]: e.target.value }))} onBlur={() => saveRow(r, 'weight')} onKeyDown={onKey('weight')}
                        className="w-24 min-h-9 border border-gray-300 rounded-md px-2 bg-white font-semibold" />
                    </td>
                    <td className="p-2">
                      {hasTypeColumn ? (
                        <input list="skuTypeList" value={edits[kT] ?? (r.material_type ?? '')} placeholder="-" disabled={savingLot === r.lot_code}
                          onChange={e => setEdits(p => ({ ...p, [kT]: e.target.value }))} onBlur={() => saveRow(r, 'type')} onKeyDown={onKey('type')}
                          className="w-40 min-h-9 border border-gray-300 rounded-md px-2 bg-white font-semibold uppercase" />
                      ) : <span className="text-gray-400">-</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="text-[11px] text-gray-500 mt-1">
          Edit langsung di sel lalu Enter / pindah kolom untuk menyimpan, Esc untuk batal.
          {listed.length > SHOW_LIMIT && ` Menampilkan ${SHOW_LIMIT} dari ${listed.length}: persempit pencarian.`}
        </div>
      </div>
    </section>
  );
}
