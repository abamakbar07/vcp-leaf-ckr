/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useMemo, useRef, useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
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
const PAGE_SIZE = 100;
const STATUS_ORDER: DraftStatus[] = ['BARU', 'UBAH', 'SAMA'];
const chip = (s: DraftStatus) => s === 'BARU' ? 'bg-green-100 text-green-900' : s === 'UBAH' ? 'bg-orange-100 text-orange-900' : 'bg-gray-200 text-gray-600';

interface PreviewRow {
  lot_code: string; std: number; type: string | null; cur: SkuMasterRow | undefined;
  stdChanged: boolean; typeChanged: boolean; status: DraftStatus; defaultedStd: boolean;
}
const pcol = createColumnHelper<PreviewRow>();
const PREVIEW_COLUMNS = [
  pcol.accessor('lot_code', { header: 'SKU / Lot Code', meta: { filter: 'text', className: 'font-bold' } }),
  pcol.accessor('std', {
    header: 'Net Std', meta: { filter: 'range' },
    cell: ({ row: { original: p } }) => <>{p.stdChanged ? <><span className="text-gray-400 line-through">{p.cur!.std_net_weight_kg}</span> → <strong>{p.std}</strong></> : p.std} kg</>,
  }),
  pcol.accessor(p => p.type ?? '', {
    id: 'type', header: 'Material Type', meta: { filter: 'select' },
    cell: ({ row: { original: p } }) => p.typeChanged ? <><span className="text-gray-400 line-through">{p.cur!.material_type ?? '-'}</span> → <strong>{p.type ?? '-'}</strong></> : (p.type ?? '-'),
  }),
  pcol.accessor('status', {
    header: 'Status', meta: { filter: 'select', selectOrder: STATUS_ORDER },
    sortingFn: (a, b) => STATUS_ORDER.indexOf(a.original.status) - STATUS_ORDER.indexOf(b.original.status),
    cell: ({ getValue }) => <span className={`px-2 py-0.5 rounded font-bold ${chip(getValue())}`}>{getValue()}</span>,
  }),
];
const scol = createColumnHelper<SkuMasterRow>();

const hasHeader = (row: Record<string, any>, keys: string[]) =>
  Object.keys(row).some(h => keys.some(k => h.trim().toLowerCase() === k.toLowerCase()));

export default function SkuMasterSection({ rows, hasTypeColumn, onSaved, notify }: Props) {
  const [draft, setDraft] = useState<DraftRow[]>([]);
  const [fileCols, setFileCols] = useState({ weight: false, type: false });
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [saving, setSaving] = useState(false);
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
  const preview = useMemo((): PreviewRow[] => draft.map(d => {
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

  const listed = useMemo(() => rows.filter(r => !onlyNoType || !r.material_type), [rows, onlyNoType]);

  const onKey = (r: SkuMasterRow, field: 'type' | 'weight') => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
    else if (e.key === 'Escape') { setEdits(p => { const n = { ...p }; delete n[`${r.lot_code}:${field}`]; return n; }); (e.target as HTMLInputElement).blur(); }
  };

  const skuColumns = useMemo(() => [
    scol.accessor('lot_code', { header: 'SKU', meta: { filter: 'text', className: 'font-bold' } }),
    scol.accessor('std_net_weight_kg', {
      header: 'Net Std (kg)', meta: { filter: 'range' },
      cell: ({ row: { original: r } }) => {
        const kW = `${r.lot_code}:weight`;
        return (
          <input type="number" inputMode="decimal" step="any" min="0" value={edits[kW] ?? String(r.std_net_weight_kg)} disabled={savingLot === r.lot_code}
            onChange={e => setEdits(p => ({ ...p, [kW]: e.target.value }))} onBlur={() => saveRow(r, 'weight')} onKeyDown={onKey(r, 'weight')}
            className="w-24 min-h-9 border border-gray-300 rounded-md px-2 bg-white font-semibold" />
        );
      },
    }),
    scol.accessor(r => r.material_type ?? '', {
      id: 'material_type', header: 'Material Type', meta: { filter: 'select' },
      cell: ({ row: { original: r } }) => {
        const kT = `${r.lot_code}:type`;
        return hasTypeColumn ? (
          <input list="skuTypeList" value={edits[kT] ?? (r.material_type ?? '')} placeholder="-" disabled={savingLot === r.lot_code}
            onChange={e => setEdits(p => ({ ...p, [kT]: e.target.value }))} onBlur={() => saveRow(r, 'type')} onKeyDown={onKey(r, 'type')}
            className="w-40 min-h-9 border border-gray-300 rounded-md px-2 bg-white font-semibold uppercase" />
        ) : <span className="text-gray-400">-</span>;
      },
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [edits, savingLot, hasTypeColumn, rows]);

  const skuTable = useDataTable({ data: listed, columns: skuColumns, getRowId: r => r.lot_code, pageSize: PAGE_SIZE, initialSorting: [{ id: 'lot_code', desc: false }] });
  const previewTable = useDataTable({ data: preview, columns: PREVIEW_COLUMNS, getRowId: p => p.lot_code, pageSize: PAGE_SIZE });

  const downloadCurrent = () =>
    writeWorkbook([{ name: 'SKU Master', rows: rows.map(r => ({ lot_code: r.lot_code, std_net_weight_kg: r.std_net_weight_kg, material_type: r.material_type ?? '' })) }], 'SKU_Master_Current.xlsx');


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
          <DataTable table={previewTable} maxHeightClass="max-h-72" tableClassName="w-full text-xs whitespace-nowrap" searchPlaceholder="Cari SKU / type di preview..." emptyText="Preview kosong." />
          <div className="text-[11px] text-gray-500 mt-1">Filter hanya untuk melihat: tombol Simpan tetap memproses semua baris preview{onlyChanged ? ' yang berubah' : ''}.</div>
        </div>
      )}

      {/* Daftar SKU + edit manual */}
      <div className="mt-4 border-t border-gray-200 pt-3">
        <datalist id="skuTypeList">{knownTypes.map(t => <option key={t} value={t} />)}</datalist>
        <DataTable
          table={skuTable}
          maxHeightClass="max-h-80"
          searchPlaceholder="Cari SKU / type: LB8333 LQ9223 atau LAMINA..."
          emptyText="Tidak ada SKU yang cocok."
          toolbarExtra={hasTypeColumn && (
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold min-h-8 cursor-pointer">
              <input type="checkbox" className="accent-gray-900" checked={onlyNoType} onChange={e => setOnlyNoType(e.target.checked)} /> Belum ada type ({noTypeCount})
            </label>
          )}
        />
        <div className="text-[11px] text-gray-500 mt-1">Edit langsung di sel lalu Enter / pindah kolom untuk menyimpan, Esc untuk batal.</div>
      </div>
    </section>
  );
}
