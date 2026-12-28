'use client';
// Tabel reusable berbasis TanStack Table: sorting per kolom, filter per kolom, pencarian global,
// atur kolom yang tampil, dan pagination opsional. Semua diproses di sisi client.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFacetedMinMaxValues,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type FilterFn,
  type Row,
  type RowData,
  type SortingState,
  type Table,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, ListFilter, X } from 'lucide-react';

export type FilterKind = 'text' | 'select' | 'range';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Jenis filter kolom: teks (cari), pilihan (dropdown nilai unik), atau rentang angka (min/max) */
    filter?: FilterKind;
    /** Nama kolom untuk menu "Kolom" & placeholder filter, kalau header bukan string */
    label?: string;
    /** Kelas tambahan untuk <td> dan <th> */
    className?: string;
    headerClassName?: string;
    align?: 'left' | 'center' | 'right';
    /** Urutan opsi dropdown filter (default: alfabetis) */
    selectOrder?: string[];
  }
  interface FilterFns {
    textAny: FilterFn<unknown>;
    selectEq: FilterFn<unknown>;
    numRange: FilterFn<unknown>;
  }
}

const tokens = (v: unknown) => String(v ?? '').trim().toLowerCase().split(/[\s,]+/).filter(Boolean);

/** Teks: beberapa kata dipisah spasi/koma = cocok salah satu (mis. "LB8333 LQ9223") */
const textAny: FilterFn<unknown> = (row, id, value) => {
  const needles = tokens(value);
  if (needles.length === 0) return true;
  const hay = String(row.getValue(id) ?? '').toLowerCase();
  return needles.some(n => hay.includes(n));
};
textAny.autoRemove = v => tokens(v).length === 0;

const selectEq: FilterFn<unknown> = (row, id, value) => value === undefined || value === '' || String(row.getValue(id) ?? '') === value;
selectEq.autoRemove = v => v === undefined || v === '';

const numRange: FilterFn<unknown> = (row, id, value: [number | undefined, number | undefined]) => {
  const n = Number(row.getValue(id));
  const [min, max] = value ?? [];
  if (min !== undefined && !(n >= min)) return false;
  if (max !== undefined && !(n <= max)) return false;
  return true;
};
numRange.autoRemove = (v?: [number | undefined, number | undefined]) => !v || (v[0] === undefined && v[1] === undefined);

const FILTER_FNS = { textAny, selectEq, numRange };
const FN_BY_KIND: Record<FilterKind, keyof typeof FILTER_FNS> = { text: 'textAny', select: 'selectEq', range: 'numRange' };

export interface UseDataTableOptions<T> {
  data: T[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  getRowId?: (row: T, index: number) => string;
  /** Aktifkan pagination dengan ukuran halaman ini; kosongkan untuk menampilkan semua baris */
  pageSize?: number;
  initialSorting?: SortingState;
  initialVisibility?: VisibilityState;
  getRowCanExpand?: (row: Row<T>) => boolean;
}

export function useDataTable<T>({ data, columns, getRowId, pageSize, initialSorting = [], initialVisibility = {}, getRowCanExpand }: UseDataTableOptions<T>): Table<T> {
  // Tambahkan filterFn sesuai meta.filter supaya definisi kolom cukup menulis meta: { filter: 'select' }
  const cols = useMemo(() => columns.map(c => {
    const kind = c.meta?.filter;
    return {
      ...c,
      ...(kind && !c.filterFn ? { filterFn: FN_BY_KIND[kind] } : {}),
      ...(!kind && c.enableColumnFilter === undefined ? { enableColumnFilter: false } : {}),
    } as ColumnDef<T, unknown>;
  }), [columns]);

  // eslint-disable-next-line react-hooks/incompatible-library
  return useReactTable<T>({
    data,
    columns: cols,
    getRowId,
    filterFns: FILTER_FNS as Record<string, FilterFn<T>>,
    globalFilterFn: FILTER_FNS.textAny as FilterFn<T>,
    // Pencarian global ikut semua kolom yang punya nilai (accessor), apa pun tipenya
    getColumnCanGlobalFilter: col => col.columnDef.enableGlobalFilter !== false && !!col.accessorFn,
    initialState: { sorting: initialSorting, columnVisibility: initialVisibility, ...(pageSize ? { pagination: { pageIndex: 0, pageSize } } : {}) },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getFacetedMinMaxValues: getFacetedMinMaxValues(),
    ...(pageSize ? { getPaginationRowModel: getPaginationRowModel() } : {}),
    getRowCanExpand,
    autoResetExpanded: false,
    // Data dashboard di-refresh berkala: jangan lompat ke halaman 1 setiap refresh
    autoResetPageIndex: false,
  });
}

/** Ada filter (kolom / global) yang sedang aktif? Pencarian yang hanya berisi spasi / koma tidak dihitung. */
export const hasActiveFilter = <T,>(table: Table<T>) => table.getState().columnFilters.length > 0 || tokens(table.getState().globalFilter).length > 0;

const colLabel = <T,>(c: Column<T, unknown>) => c.columnDef.meta?.label ?? (typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id);
const alignCls = (a?: 'left' | 'center' | 'right') => (a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left');

function ColumnFilter<T>({ column, onChanged }: { column: Column<T, unknown>; onChanged: () => void }) {
  const kind = column.columnDef.meta?.filter;
  const value = column.getFilterValue();
  const setValue = (v: unknown) => { column.setFilterValue(v); onChanged(); };
  const inputCls = 'w-full min-w-0 min-h-tap border border-mute bg-white px-1.5 text-xs font-semibold text-gray-900';

  if (kind === 'select') {
    const order = column.columnDef.meta?.selectOrder;
    const counts = new Map<string, number>();
    column.getFacetedUniqueValues().forEach((n, v) => { const k = String(v ?? ''); if (k) counts.set(k, (counts.get(k) ?? 0) + n); });
    const opts = Array.from(counts.keys()).sort((a, b) => {
      if (order) return (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999);
      return a.localeCompare(b, 'id', { numeric: true });
    });
    return (
      <select value={(value as string) ?? ''} onChange={e => setValue(e.target.value || undefined)} className={`${inputCls} min-w-[88px]`}>
        <option value="">Semua</option>
        {opts.map(o => <option key={o} value={o}>{o} ({counts.get(o)})</option>)}
      </select>
    );
  }

  if (kind === 'range') {
    const [min, max] = (value as [number | undefined, number | undefined]) ?? [];
    const [fMin, fMax] = column.getFacetedMinMaxValues() ?? [];
    const set = (i: 0 | 1, raw: string) => {
      const next: [number | undefined, number | undefined] = [min, max];
      next[i] = raw === '' ? undefined : Number(raw);
      setValue(next);
    };
    return (
      <div className="flex gap-1 min-w-[112px]">
        <input type="number" inputMode="decimal" value={min ?? ''} onChange={e => set(0, e.target.value)} placeholder={fMin !== undefined ? `≥ ${+Number(fMin).toFixed(2)}` : 'min'} className={inputCls} />
        <input type="number" inputMode="decimal" value={max ?? ''} onChange={e => set(1, e.target.value)} placeholder={fMax !== undefined ? `≤ ${+Number(fMax).toFixed(2)}` : 'max'} className={inputCls} />
      </div>
    );
  }

  return <input value={(value as string) ?? ''} onChange={e => setValue(e.target.value)} placeholder="Cari..." className={`${inputCls} min-w-[80px]`} />;
}

export interface DataTableProps<T> {
  table: Table<T>;
  emptyText?: ReactNode;
  loading?: boolean;
  loadingText?: ReactNode;
  /** Kelas wrapper area scroll (mis. 'max-h-[520px]') */
  maxHeightClass?: string;
  tableClassName?: string;
  searchPlaceholder?: string;
  /** Tampilkan baris filter per kolom sejak awal */
  defaultShowFilters?: boolean;
  /** Elemen tambahan di kanan toolbar */
  toolbarExtra?: ReactNode;
  rowClassName?: (row: Row<T>) => string;
  onRowClick?: (row: Row<T>) => void;
  /** Isi baris detail ketika baris di-expand (row.toggleExpanded()) */
  renderSubRow?: (row: Row<T>) => ReactNode;
}

export default function DataTable<T>({
  table, emptyText = 'Tidak ada data.', loading, loadingText = 'Memuat...', maxHeightClass = 'max-h-[520px]', tableClassName = 'w-full text-xs sm:text-note',
  searchPlaceholder = 'Cari di semua kolom...', defaultShowFilters = false, toolbarExtra, rowClassName, onRowClick, renderSubRow,
}: DataTableProps<T>) {
  const [showFilters, setShowFilters] = useState(defaultShowFilters);
  const leaf = table.getVisibleLeafColumns();
  const filterable = table.getAllLeafColumns().some(c => c.getCanFilter());
  const active = hasActiveFilter(table);
  const sorted = table.getState().sorting.length > 0;
  const total = table.getCoreRowModel().rows.length;
  const filtered = table.getFilteredRowModel().rows.length;
  const rows = table.getRowModel().rows;
  const paginated = !!table.options.getPaginationRowModel;
  const { pageIndex, pageSize } = table.getState().pagination;
  const pageCount = Math.max(1, table.getPageCount());
  // Data bisa menyusut (refresh / hapus) -> jangan tertinggal di halaman kosong
  const safeIndex = Math.min(pageIndex, pageCount - 1);
  useEffect(() => { if (paginated && safeIndex !== pageIndex) table.setPageIndex(safeIndex); }, [paginated, safeIndex, pageIndex, table]);

  const btn = 'inline-flex min-h-tap min-w-tap items-center justify-center gap-1.5 border border-mute bg-page px-3 text-note font-semibold text-ink hover:bg-soft disabled:opacity-40';
  const resetFilters = () => { table.resetColumnFilters(true); table.setGlobalFilter(''); table.setPageIndex(0); };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <input
          value={(table.getState().globalFilter as string) ?? ''}
          onChange={e => { table.setGlobalFilter(e.target.value); table.setPageIndex(0); }}
          placeholder={searchPlaceholder}
          className="flex-1 min-w-[160px] min-h-tap border border-mute bg-white px-2.5 text-note font-semibold"
        />
        {filterable && (
          <button type="button" onClick={() => setShowFilters(s => !s)} className={`${btn} ${showFilters ? '!bg-ink !text-page !border-ink' : ''}`}>
            <ListFilter size={16} aria-hidden /> Filter kolom{table.getState().columnFilters.length > 0 ? ` (${table.getState().columnFilters.length})` : ''}
          </button>
        )}
        <details className="relative">
          <summary className={`${btn} list-none cursor-pointer select-none`}><Columns3 size={16} aria-hidden /> Kolom</summary>
          <div className="absolute right-0 z-30 mt-1 w-48 max-h-72 overflow-auto border-2 border-ink bg-page p-2 shadow-lg">
            {table.getAllLeafColumns().filter(c => c.getCanHide()).map(c => (
              <label key={c.id} className="flex min-h-tap items-center gap-2 text-note font-semibold cursor-pointer">
                <input type="checkbox" className="accent-gray-900" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} /> {colLabel(c)}
              </label>
            ))}
          </div>
        </details>
        {(active || sorted) && (
          <button type="button" onClick={() => { resetFilters(); table.resetSorting(true); }} className={btn}><X size={16} aria-hidden /> Reset</button>
        )}
        {toolbarExtra}
        <span className="ml-auto text-xs text-mute">{active ? `${filtered} dari ${total}` : total} baris{sorted && ' · shift+klik header untuk sort bertingkat'}</span>
      </div>

      <div className={`${maxHeightClass} overflow-auto border-y border-line`}>
        <table className={tableClassName}>
          <thead className="sticky top-0 z-10 bg-soft text-ink shadow-[inset_0_-3px_0_var(--ink)]">
            {table.getHeaderGroups().map(hg => (
              <tr key={hg.id}>
                {hg.headers.map(h => {
                  const meta = h.column.columnDef.meta;
                  const canSort = h.column.getCanSort();
                  const dir = h.column.getIsSorted();
                  const idx = h.column.getSortIndex();
                  return (
                    <th key={h.id} colSpan={h.colSpan} className={`p-2 ${alignCls(meta?.align)} ${meta?.headerClassName ?? ''}`}
                      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}>
                      {h.isPlaceholder ? null : canSort ? (
                        <button type="button" onClick={h.column.getToggleSortingHandler()} title="Klik untuk sort, shift+klik untuk sort bertingkat"
                          className={`inline-flex min-h-tap items-center gap-1 lg:min-h-8 font-bold hover:underline ${dir ? 'underline underline-offset-4' : ''}`}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {dir === 'asc' ? <ArrowUp size={14} aria-hidden /> : dir === 'desc' ? <ArrowDown size={14} aria-hidden /> : <ArrowUpDown size={14} aria-hidden className="text-mute" />}
                          <span className="text-xs">{dir && table.getState().sorting.length > 1 ? idx + 1 : ''}</span>
                        </button>
                      ) : flexRender(h.column.columnDef.header, h.getContext())}
                    </th>
                  );
                })}
              </tr>
            ))}
            {showFilters && filterable && (
              <tr>
                {leaf.map(c => (
                  <th key={c.id} className="px-1.5 py-1 font-normal align-top">{c.getCanFilter() ? <ColumnFilter column={c} onChanged={() => table.setPageIndex(0)} /> : null}</th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {loading && <tr><td colSpan={leaf.length} className="p-4 text-center text-gray-500">{loadingText}</td></tr>}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={leaf.length} className="p-4 text-center text-gray-500">
                {active && total > 0 ? <>Tidak ada baris yang cocok dengan filter. <button type="button" onClick={resetFilters} className="underline font-bold">Reset filter</button></> : emptyText}
              </td></tr>
            )}
            {!loading && rows.map(row => (
              <Fragment key={row.id}>
                <tr onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`border-b ${onRowClick ? 'cursor-pointer hover:bg-soft' : ''} ${rowClassName?.(row) ?? ''}`}>
                  {row.getVisibleCells().map(cell => (
                    <td key={cell.id} className={`p-2 ${alignCls(cell.column.columnDef.meta?.align)} ${cell.column.columnDef.meta?.className ?? ''}`}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
                {renderSubRow && row.getIsExpanded() && (
                  <tr className="bg-gray-50 border-b"><td colSpan={leaf.length} className="p-3">{renderSubRow(row)}</td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {paginated && (
        <div className="flex flex-wrap justify-end items-center gap-2 mt-2 text-note text-mute">
          <label className="inline-flex items-center gap-1">Per halaman
            <select value={pageSize} onChange={e => { table.setPageSize(Number(e.target.value)); table.setPageIndex(0); }} className="min-h-tap border border-mute bg-white px-1 font-bold text-gray-700">
              {[25, 50, 100, 200].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => table.setPageIndex(0)} disabled={safeIndex === 0} className={btn}>«</button>
          <button type="button" onClick={() => table.setPageIndex(safeIndex - 1)} disabled={safeIndex === 0} className={btn}>‹</button>
          <span>Hal {safeIndex + 1} / {pageCount}</span>
          <button type="button" onClick={() => table.setPageIndex(safeIndex + 1)} disabled={safeIndex >= pageCount - 1} className={btn}>›</button>
          <button type="button" onClick={() => table.setPageIndex(pageCount - 1)} disabled={safeIndex >= pageCount - 1} className={btn}>»</button>
        </div>
      )}
    </div>
  );
}
