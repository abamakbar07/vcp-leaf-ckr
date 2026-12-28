/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import DataTable, { useDataTable } from '@/components/ui/DataTable';
import { getVal, readFirstSheet, writeWorkbook, SKU_TEMPLATE } from '@/lib/excel';
import { DEFAULT_MATERIAL_TYPE, DEFAULT_STD_NET, normalizeMaterialType, saveSkuRows, updateSkuRow, type SkuMasterRow } from '@/lib/sku';
import { ACT_PRIMARY, ACT_SECONDARY, BTN_SECONDARY } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import SkuAddForm from './SkuAddForm';
import { CheckLabel, DropZone, Flag, Notice, Section, type Tone } from './ui';

interface Props {
  rows: SkuMasterRow[];
  hasTypeColumn: boolean;
  onSaved: () => void;
  notify: (msg: string, type?: ToastType) => void;
  /** SKU dari Import Order yang belum terdaftar */
  wanted: string[];
  onBackToOrder: () => void;
}

// Satu baris hasil baca file. undefined = kolom itu tidak ada / sel kosong -> nilai lama di database dipertahankan
interface DraftRow { lot_code: string; std?: number; type?: string }
type DraftStatus = 'BARU' | 'UBAH' | 'SAMA';

const WEIGHT_KEYS = ['std_net_weight_kg', 'net_weight', 'net', 'weight', 'berat'];
const TYPE_KEYS = ['material_type', 'material type', 'type material', 'type', 'tipe material', 'tipe', 'jenis'];
const LOT_KEYS = ['lot_code', 'lot', 'sku', 'item'];
const PAGE_SIZE = 100;
const STATUS_ORDER: DraftStatus[] = ['BARU', 'UBAH', 'SAMA'];
const STATUS_TONE: Record<DraftStatus, Tone> = { BARU: 'success', UBAH: 'warning', SAMA: 'neutral' };

interface PreviewRow {
  lot_code: string; std: number; type: string | null; cur: SkuMasterRow | undefined;
  stdChanged: boolean; typeChanged: boolean; status: DraftStatus; defaultedStd: boolean; defaultedType: boolean;
}
const pcol = createColumnHelper<PreviewRow>();
const PREVIEW_COLUMNS = [
  pcol.accessor('lot_code', { header: 'SKU / Lot Code', meta: { filter: 'text', className: 'font-bold' } }),
  pcol.accessor('std', {
    header: 'Net Std', meta: { filter: 'range' },
    cell: ({ row: { original: p } }) => <>{p.stdChanged ? <><span className="text-mute line-through">{p.cur!.std_net_weight_kg}</span> → <strong>{p.std}</strong></> : p.std} kg</>,
  }),
  pcol.accessor(p => p.type ?? '', {
    id: 'type', header: 'Material Type', meta: { filter: 'select' },
    cell: ({ row: { original: p } }) => p.typeChanged ? <><span className="text-mute line-through">{p.cur!.material_type ?? '-'}</span> → <strong>{p.type ?? '-'}</strong></> : (p.type ?? '-'),
  }),
  pcol.accessor('status', {
    header: 'Status', meta: { filter: 'select', selectOrder: STATUS_ORDER },
    sortingFn: (a, b) => STATUS_ORDER.indexOf(a.original.status) - STATUS_ORDER.indexOf(b.original.status),
    cell: ({ getValue }) => <Flag tone={STATUS_TONE[getValue()]}>{getValue()}</Flag>,
  }),
];
const scol = createColumnHelper<SkuMasterRow>();

const hasHeader = (row: Record<string, any>, keys: string[]) =>
  Object.keys(row).some(h => keys.some(k => h.trim().toLowerCase() === k.toLowerCase()));

export default function SkuMasterSection({ rows, hasTypeColumn, onSaved, notify, wanted, onBackToOrder }: Props) {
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
    const type = d.type ?? cur?.material_type ?? (!cur && hasTypeColumn ? DEFAULT_MATERIAL_TYPE : null); // type wajib di database
    const stdChanged = !!cur && std !== cur.std_net_weight_kg;
    const typeChanged = !!cur && type !== (cur.material_type ?? null);
    const status: DraftStatus = !cur ? 'BARU' : stdChanged || typeChanged ? 'UBAH' : 'SAMA';
    return { lot_code: d.lot_code, std, type, cur, stdChanged, typeChanged, status, defaultedStd: !cur && d.std === undefined, defaultedType: !cur && hasTypeColumn && d.type === undefined };
  }), [draft, current, hasTypeColumn]);

  const counts = useMemo(() => ({
    baru: preview.filter(p => p.status === 'BARU').length,
    ubah: preview.filter(p => p.status === 'UBAH').length,
    sama: preview.filter(p => p.status === 'SAMA').length,
    defaulted: preview.filter(p => p.defaultedStd).length,
    defaultedType: preview.filter(p => p.defaultedType).length,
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
      await saveSkuRows(toSave.map(payload));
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
      if (!t) { notify('⚠️ Material type tidak boleh kosong.', 'warning'); return clear(); }
      update = { material_type: t };
    } else {
      const w = parseFloat(raw);
      if (!(w > 0)) { notify('⚠️ Berat standar harus lebih dari 0.', 'warning'); return clear(); }
      if (w === r.std_net_weight_kg) return clear();
      update = { std_net_weight_kg: w };
    }
    setSavingLot(r.lot_code);
    try {
      await updateSkuRow(r.lot_code, update);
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
            aria-label={`Net std ${r.lot_code}`} className="w-24 min-h-tap border border-mute bg-white px-2 font-semibold lg:min-h-9" />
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
            aria-label={`Material type ${r.lot_code}`} className="w-40 min-h-tap border border-mute bg-white px-2 font-semibold uppercase lg:min-h-9" />
        ) : <span className="text-mute">-</span>;
      },
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [edits, savingLot, hasTypeColumn, rows]);

  const skuTable = useDataTable({ data: listed, columns: skuColumns, getRowId: r => r.lot_code, pageSize: PAGE_SIZE, initialSorting: [{ id: 'lot_code', desc: false }] });
  const previewTable = useDataTable({ data: preview, columns: PREVIEW_COLUMNS, getRowId: p => p.lot_code, pageSize: PAGE_SIZE });

  const downloadCurrent = () =>
    writeWorkbook([{ name: 'SKU Master', rows: rows.map(r => ({ lot_code: r.lot_code, std_net_weight_kg: r.std_net_weight_kg, material_type: r.material_type ?? '' })) }], 'SKU_Master_Current.xlsx');


  return (
    <Section title="SKU Master"
      note={<><strong>{rows.length}</strong> SKU terdaftar{hasTypeColumn && <>, <strong>{noTypeCount}</strong> belum punya type</>}.</>}
      actions={<>
        <button type="button" onClick={() => writeWorkbook([{ name: 'SKU Master', rows: SKU_TEMPLATE }], 'Template_SKU_Master.xlsx')} className={BTN_SECONDARY}><Download size={16} aria-hidden /> Template</button>
        <button type="button" onClick={downloadCurrent} disabled={rows.length === 0} className={BTN_SECONDARY}><Download size={16} aria-hidden /> SKU Saat Ini</button>
      </>}>
      {!hasTypeColumn && (
        <Notice tone="warning" className="mb-3">
          Kolom <code>material_type</code> belum ada di database. Jalankan <code className="break-all">supabase/migrations/20261201_sku_material_type.sql</code> di Supabase SQL Editor.
        </Notice>
      )}

      <SkuAddForm current={current} knownTypes={knownTypes} hasTypeColumn={hasTypeColumn} onSaved={onSaved} wanted={wanted} onBackToOrder={onBackToOrder} />

      <h3 className="mt-6 mb-2 text-body font-extrabold text-ink">Upload banyak SKU dari Excel</h3>
      <DropZone inputRef={fileRef} onFiles={f => onFile(f[0])} label="Pilih file SKU Master" hint="Kolom lot_code + std_net_weight_kg dan/atau material_type" />
      <p className="mt-2 max-w-[90ch] text-note text-mute">
        SKU yang sudah ada diperbarui, SKU baru ditambahkan. Kolom yang tidak ada di file tidak mengubah nilai lama
        (file berisi <em>lot_code + material_type</em> saja tidak menyentuh berat).
      </p>

      {draft.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 flex flex-wrap items-center gap-x-4 text-note">
            <span className="font-extrabold text-ink">Preview ({draft.length} SKU):</span>
            <span className="font-bold text-ok-ink">{counts.baru} baru</span>
            <span className="font-bold text-warn-ink">{counts.ubah} diubah</span>
            <span className="text-mute">{counts.sama} sama</span>
            <CheckLabel checked={onlyChanged} onChange={setOnlyChanged}>Simpan hanya yang berubah</CheckLabel>
          </div>
          <p className="mb-3 text-note text-mute">
            File berisi kolom: {[fileCols.weight && 'berat', fileCols.type && 'material type'].filter(Boolean).join(' + ')}.
            {counts.defaulted > 0 && <strong className="text-warn-ink"> {counts.defaulted} SKU baru tanpa berat di file dipakai default {DEFAULT_STD_NET} kg.</strong>}
            {counts.defaultedType > 0 && <strong className="text-warn-ink"> {counts.defaultedType} SKU baru tanpa type di file dipakai type {DEFAULT_MATERIAL_TYPE}.</strong>}
          </p>
          <DataTable table={previewTable} maxHeightClass="max-h-72" tableClassName="w-full text-xs sm:text-note whitespace-nowrap" searchPlaceholder="Cari SKU / type di preview..." emptyText="Preview kosong." />
          <p className="mt-1 mb-3 text-note text-mute">Filter hanya untuk melihat: tombol Simpan tetap memproses semua baris preview{onlyChanged ? ' yang berubah' : ''}.</p>
          <div className="grid grid-cols-[1fr_2fr] gap-2.5">
            <button type="button" onClick={() => setDraft([])} disabled={saving} className={ACT_SECONDARY}>Batal</button>
            <button type="button" onClick={save} disabled={saving} className={ACT_PRIMARY}>{saving ? 'Menyimpan...' : `Simpan ${toSave.length} SKU`}</button>
          </div>
        </div>
      )}

      {/* Daftar SKU + edit manual */}
      <div className="mt-6">
        <h3 className="mb-2 text-note font-extrabold text-ink">Daftar SKU</h3>
        <datalist id="skuTypeList">{knownTypes.map(t => <option key={t} value={t} />)}</datalist>
        <DataTable
          table={skuTable}
          maxHeightClass="max-h-80"
          searchPlaceholder="Cari SKU / type: LB8333 LQ9223 atau LAMINA..."
          emptyText="Tidak ada SKU yang cocok."
          toolbarExtra={hasTypeColumn && <CheckLabel checked={onlyNoType} onChange={setOnlyNoType}>Belum ada type ({noTypeCount})</CheckLabel>}
        />
        <p className="mt-1 text-note text-mute">Edit langsung di sel lalu Enter / pindah kolom untuk menyimpan, Esc untuk batal.</p>
      </div>
    </Section>
  );
}
