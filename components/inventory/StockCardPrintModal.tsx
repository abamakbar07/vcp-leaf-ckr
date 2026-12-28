'use client';

import React, { useMemo, useState } from 'react';
import { Printer, X, CheckSquare, Square } from 'lucide-react';
import { ACT_PRIMARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';

export interface StockCardItem {
  id?: string | number;
  location: string;
  lot_code: string;
  stock_box: number;
  /** Warehousing date unik (YYYY-MM-DD) stok di Zone + SKU ini */
  wh_dates?: string[];
}

interface StockCardPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: StockCardItem[];
}

// Kertas 200 mm: header + 28 baris. Zona yang LOT-nya lebih dari itu dilanjutkan ke lembar berikutnya, supaya tidak ada LOT terpotong.
const SINGLE_SHEET_ROWS = 28;
// Lembar bersambung menyisakan tempat untuk catatan bawah
const MULTI_SHEET_ROWS = 26;

type SheetRow =
  | { kind: 'lot'; no: number; item: StockCardItem }
  | { kind: 'blank'; no: number }
  | { kind: 'total'; lots: number; boxes: number };

/** Baris kartu stock satu lokasi, sudah dibagi per lembar */
function paginateSheet(items: StockCardItem[], blankRows: number): SheetRow[][] {
  const rows: SheetRow[] = items.map((item, i) => ({ kind: 'lot', no: i + 1, item }));
  for (let i = 0; i < blankRows; i++) rows.push({ kind: 'blank', no: items.length + i + 1 });
  if (items.length <= SINGLE_SHEET_ROWS) return [rows];

  const boxes = +items.reduce((t, i) => t + (Number(i.stock_box) || 0), 0).toFixed(2);
  rows.push({ kind: 'total', lots: items.length, boxes });
  const pages: SheetRow[][] = [];
  for (let i = 0; i < rows.length; i += MULTI_SHEET_ROWS) pages.push(rows.slice(i, i + MULTI_SHEET_ROWS));
  return pages;
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatMonthLabel(yyyyMm: string): string {
  const [yearStr, monthStr] = yyyyMm.split('-');
  const monthIdx = Number(monthStr) - 1;
  const shortYear = yearStr ? yearStr.slice(-2) : '';
  if (monthIdx >= 0 && monthIdx < 12) {
    return `${MONTH_SHORT[monthIdx]}-${shortYear}`;
  }
  return yyyyMm;
}

function formatYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return y && m && d ? `${d}/${m}/${y}` : ymd;
}

function formatGeneratedTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export default function StockCardPrintModal({
  isOpen,
  onClose,
  items,
}: StockCardPrintModalProps) {
  // Default bulan berjalan (YYYY-MM)
  const defaultMonth = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);
  const [mutationCount, setMutationCount] = useState<6 | 7>(7);
  const [blankRowCount, setBlankRowCount] = useState<number>(5);
  const [locationSearch, setLocationSearch] = useState<string>('');
  const [whFrom, setWhFrom] = useState<string>('');
  const [whTo, setWhTo] = useState<string>('');
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string>(() =>
    formatGeneratedTimestamp(new Date())
  );

  // Kelompokkan item per lokasi secara terurut
  const groupedByLocation = useMemo(() => {
    const map = new Map<string, StockCardItem[]>();

    items.forEach((item) => {
      const loc = (item.location || 'UNASSIGNED').trim().toUpperCase();
      if (!map.has(loc)) {
        map.set(loc, []);
      }
      map.get(loc)!.push(item);
    });

    // Sort lokasi & sort Lot No di dalam tiap lokasi
    const sortedEntries = Array.from(map.entries())
      .sort(([locA], [locB]) => locA.localeCompare(locB))
      .map(([loc, locItems]) => {
        const sortedItems = [...locItems].sort((a, b) =>
          a.lot_code.localeCompare(b.lot_code)
        );
        return [loc, sortedItems] as [string, StockCardItem[]];
      });

    return new Map(sortedEntries);
  }, [items]);

  const allLocations = useMemo(
    () => Array.from(groupedByLocation.keys()),
    [groupedByLocation]
  );

  // Warehousing date yang ada di stok (terbaru dulu) untuk pilihan cepat
  const availableWhDates = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => item.wh_dates?.forEach((d) => set.add(d)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items]);

  const isWhFilterActive = Boolean(whFrom || whTo);

  // Lokasi yang punya minimal 1 lot dengan warehousing date dalam rentang
  const whMatchedLocations = useMemo(() => {
    if (!isWhFilterActive) return null;
    const from = whFrom && whTo && whFrom > whTo ? whTo : whFrom;
    const to = whFrom && whTo && whFrom > whTo ? whFrom : whTo;
    const set = new Set<string>();
    groupedByLocation.forEach((locItems, loc) => {
      const hit = locItems.some((item) =>
        (item.wh_dates || []).some((d) => (!from || d >= from) && (!to || d <= to))
      );
      if (hit) set.add(loc);
    });
    return set;
  }, [groupedByLocation, isWhFilterActive, whFrom, whTo]);

  const filteredLocations = useMemo(() => {
    const q = locationSearch.trim().toLowerCase();
    return allLocations.filter(
      (loc) =>
        (!q || loc.toLowerCase().includes(q)) &&
        (!whMatchedLocations || whMatchedLocations.has(loc))
    );
  }, [allLocations, locationSearch, whMatchedLocations]);

  const handlePickWhDate = (value: string) => {
    setWhFrom(value);
    setWhTo(value);
  };

  const handleClearWhFilter = () => {
    setWhFrom('');
    setWhTo('');
  };

  const toggleLocation = (loc: string) => {
    setSelectedLocations((prev) =>
      prev.includes(loc) ? prev.filter((item) => item !== loc) : [...prev, loc]
    );
  };

  const handleSelectAllFiltered = () => {
    setSelectedLocations((prev) => {
      const combined = new Set([...prev, ...filteredLocations]);
      return Array.from(combined).sort((a, b) => a.localeCompare(b));
    });
  };

  const handleClearSelection = () => {
    setSelectedLocations([]);
  };

  const handlePrint = () => {
    if (selectedLocations.length === 0) return;

    setGeneratedAt(formatGeneratedTimestamp(new Date()));

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
        window.print();
        });
    });
  };

  if (!isOpen) return null;

  const mutationColumns = Array.from({ length: mutationCount }, (_, idx) => idx + 1);
  const sheets = selectedLocations.flatMap((loc) => {
    const locItems = groupedByLocation.get(loc) || [];
    const pages = paginateSheet(locItems, Math.max(0, blankRowCount));
    return pages.map((rows, i) => ({ loc, rows, page: i + 1, pageCount: pages.length }));
  });
  const formattedMonth = formatMonthLabel(selectedMonth);

  // Kalkulasi lebar kolom presisi dalam mm untuk total lebar 285mm (A4 Landscape - margin)
  const colWidths =
    mutationCount === 7
      ? {
          no: '7mm',
          lot: '16mm',
          stock: '14mm',
          tgl: '7.5mm',
          inQty: '6mm',
          outQty: '6mm',
          bal: '7.2mm',
          pic: '8mm',
        }
      : {
          no: '7mm',
          lot: '16mm',
          stock: '14mm',
          tgl: '8.5mm',
          inQty: '7mm',
          outQty: '7mm',
          bal: '8.5mm',
          pic: '9.5mm',
        };

    
        const printStyles = `
        @page {
            size: A4 landscape;
            margin: 5mm;
        }

        @media print {
            html,
            body {
            width: 100% !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            }

            /*
            * Sembunyikan elemen yang tidak memiliki
            * stock-card-print-root sebagai keturunannya.
            */
            body *:not(:has(#stock-card-print-root))
            :not(#stock-card-print-root *) {
            display: none !important;
            }

            /*
            * Lepaskan layout seluruh ancestor modal,
            * agar tidak membawa fixed/flex/overflow ke print.
            */
            body *:has(#stock-card-print-root) {
            display: contents !important;
            position: static !important;
            width: auto !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            transform: none !important;
            box-shadow: none !important;
            }

            #stock-card-print-root {
            display: block !important;
            position: static !important;
            width: 100% !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            }

            #stock-card-print-root > .stock-card-sheet {
            display: block !important;
            position: relative !important;

            box-sizing: border-box !important;
            width: 100% !important;
            height: 200mm !important;
            min-height: 200mm !important;
            max-height: 200mm !important;

            margin: 0 !important;
            padding: 4mm !important;

            overflow: hidden !important;
            box-shadow: none !important;
            border: none !important;

            break-inside: avoid !important;
            page-break-inside: avoid !important;

            break-after: page !important;
            page-break-after: always !important;
            }

            #stock-card-print-root > .stock-card-sheet:last-child {
            break-after: auto !important;
            page-break-after: auto !important;
            }

            #stock-card-print-root .stock-card-table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            }

            #stock-card-print-root table,
            #stock-card-print-root tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            }
        }
        `;


  return (
    <>
      <style>{printStyles}</style>
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 md:p-3" role="dialog" aria-modal="true" aria-labelledby="stock-card-title" data-dialog>
        <div className="flex h-dvh w-full max-w-7xl flex-col overflow-hidden border-t-4 border-ink bg-page text-ink md:h-[92vh]">
            {/* TOP MODAL BAR */}
            <div className="flex min-h-14 items-center justify-between gap-2 border-b border-line pl-4 pr-1">
            <div className="min-w-0 py-2">
                <h2 id="stock-card-title" className="text-title font-extrabold">
                    Print Kartu Stock (A4 Landscape)
                </h2>
                <p className="text-note text-mute max-md:hidden">
                    Lokasi dengan banyak LOT dicetak bersambung (Halaman 1/2, 2/2). Ada kolom PIC dan baris kosong untuk moving.
                </p>
            </div>
            <button
                type="button"
                onClick={onClose}
                className="grid h-12 w-12 flex-none place-items-center hover:bg-soft"
                aria-label="Tutup"
            >
                <X size={24} aria-hidden />
            </button>
            </div>

            {/* BODY: SIDEBAR PENGATURAN + AREA PREVIEW/PRINT (di HP bertumpuk) */}
            <div className="flex flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
            {/* PANEL PENGATURAN (KIRI) */}
            <div className="flex shrink-0 flex-col p-4 md:w-80 md:overflow-y-auto md:border-r md:border-line">
                {/* Parameter Form */}
                <div className="space-y-3 pb-4">
                <div>
                    <label htmlFor="sc-month" className={FIELD_LABEL}>
                    1. Periode bulan
                    </label>
                    <input
                    id="sc-month"
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className={FIELD}
                    />
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <div>
                    <label htmlFor="sc-mut" className={FIELD_LABEL}>
                        2. Kolom mutasi
                    </label>
                    <select
                        id="sc-mut"
                        value={mutationCount}
                        onChange={(e) => setMutationCount(Number(e.target.value) as 6 | 7)}
                        className={FIELD}
                    >
                        <option value={6}>6 Mutasi</option>
                        <option value={7}>7 Mutasi</option>
                    </select>
                    </div>

                    <div>
                    <label htmlFor="sc-blank" className={FIELD_LABEL}>
                        3. Baris kosong
                    </label>
                    <input
                        id="sc-blank"
                        type="number"
                        min={0}
                        max={20}
                        value={blankRowCount}
                        onChange={(e) =>
                        setBlankRowCount(Math.max(0, Math.min(20, Number(e.target.value))))
                        }
                        className={FIELD}
                    />
                    </div>
                </div>

                <div>
                    <div className="flex items-center justify-between">
                    <label htmlFor="sc-wh" className={FIELD_LABEL}>
                        4. Warehousing Date
                    </label>
                    {isWhFilterActive && (
                        <button
                        type="button"
                        onClick={handleClearWhFilter}
                        className="min-h-tap min-w-tap text-note font-bold underline underline-offset-4"
                        >
                        Hapus
                        </button>
                    )}
                    </div>
                    <select
                    id="sc-wh"
                    value={whFrom && whFrom === whTo ? whFrom : ''}
                    onChange={(e) => handlePickWhDate(e.target.value)}
                    className={`${FIELD} mb-2`}
                    >
                    <option value="">
                        {isWhFilterActive && whFrom !== whTo ? 'Rentang tanggal' : 'Semua tanggal'}
                    </option>
                    {availableWhDates.map((d) => (
                        <option key={d} value={d}>
                        {formatYmd(d)}
                        </option>
                    ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                    <input
                        type="date"
                        value={whFrom}
                        onChange={(e) => setWhFrom(e.target.value)}
                        aria-label="Warehousing date dari"
                        title="Warehousing date dari"
                        className={`${FIELD} !px-1.5`}
                    />
                    <input
                        type="date"
                        value={whTo}
                        onChange={(e) => setWhTo(e.target.value)}
                        aria-label="Warehousing date sampai"
                        title="Warehousing date sampai"
                        className={`${FIELD} !px-1.5`}
                    />
                    </div>
                    {isWhFilterActive && (
                    <p className="mt-1.5 text-note text-mute">
                        {whMatchedLocations?.size ?? 0} lokasi punya stok dengan warehousing date ini. Klik &quot;Semua&quot; untuk memilih semuanya.
                    </p>
                    )}
                </div>
                </div>

                {/* Pemilih Multiple Location */}
                <div className="flex flex-col md:min-h-64 md:flex-1">
                <div className="flex items-center justify-between border-t-[3px] border-ink">
                    <span className="text-note font-extrabold">
                    5. Pilih lokasi ({selectedLocations.length}/{allLocations.length})
                    </span>
                    <div className="flex text-note font-bold underline underline-offset-4">
                    <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        className="min-h-tap min-w-tap px-2"
                    >
                        Semua
                    </button>
                    <button
                        type="button"
                        onClick={handleClearSelection}
                        className="min-h-tap min-w-tap px-2"
                    >
                        Reset
                    </button>
                    </div>
                </div>

                <input
                    type="text"
                    value={locationSearch}
                    onChange={(e) => setLocationSearch(e.target.value)}
                    placeholder="Cari kode lokasi (HMS-A001)"
                    aria-label="Cari kode lokasi"
                    className={`${FIELD} placeholder:font-normal placeholder:text-mute`}
                />

                <div className="overflow-y-auto border border-t-0 border-mute max-md:max-h-64 md:min-h-32 md:flex-1">
                    {filteredLocations.length === 0 ? (
                    <p className="px-3 py-6 text-center text-note text-mute">
                        {isWhFilterActive
                        ? 'Tidak ada lokasi dengan warehousing date ini'
                        : 'Lokasi tidak ditemukan'}
                    </p>
                    ) : (
                    filteredLocations.map((loc) => {
                        const isChecked = selectedLocations.includes(loc);
                        const count = groupedByLocation.get(loc)?.length || 0;
                        return (
                        <button
                            key={loc}
                            type="button"
                            aria-pressed={isChecked}
                            onClick={() => toggleLocation(loc)}
                            className={`flex min-h-tap w-full items-center justify-between gap-2 border-b border-line px-2.5 text-left text-note -outline-offset-4 hover:bg-soft ${
                            isChecked ? 'bg-soft font-extrabold' : ''
                            }`}
                        >
                            <span className="flex items-center gap-2">
                            {isChecked ? (
                                <CheckSquare size={20} aria-hidden />
                            ) : (
                                <Square size={20} aria-hidden className="text-mute" />
                            )}
                            <span>{loc}</span>
                            </span>
                            <span className="tabular-nums text-mute">
                            {count} Lot
                            </span>
                        </button>
                        );
                    })
                    )}
                </div>
                </div>

                {/* Tombol Eksekusi Print */}
                <div className="mt-3">
                <button
                    type="button"
                    disabled={selectedLocations.length === 0}
                    onClick={handlePrint}
                    className={ACT_PRIMARY}
                >
                    <Printer size={22} aria-hidden />
                    Print {selectedLocations.length > 0 ? `${sheets.length} Lembar A4` : 'Kartu Stock'}
                </button>
                </div>
            </div>

            {/* AREA PREVIEW & PRINT TARGET (KANAN) */}
            {/* text-sm diwarisi kertas (tinggi baris): jangan diubah, hasil cetak ikut berubah */}
            <div className="bg-track p-3 text-sm max-md:overflow-x-auto md:flex-1 md:overflow-auto md:p-6">
                {selectedLocations.length === 0 ? (
                <div className="flex h-full min-h-40 flex-col items-center justify-center bg-page p-6 text-center">
                    <p className="text-lead font-extrabold">
                    Belum ada lokasi yang dipilih
                    </p>
                    <p className="mt-1 max-w-md text-note text-mute">
                    Pilih satu atau beberapa lokasi untuk membuat kartu stock (A4 landscape, 1 lokasi per lembar; bersambung kalau LOT banyak).
                    </p>
                </div>
                ) : (
                <div id="stock-card-print-root" className="space-y-8">
                    {sheets.map(({ loc, rows, page, pageCount }) => {
                    return (
                        <div
                            key={`${loc}-${page}`}
                            className="stock-card-sheet mx-auto bg-white p-4 shadow-md"
                        >
                        {/* HEADER KARTU STOCK */}
                        <div className="mb-2 flex items-stretch justify-between">
                            {/* Kiri: BULAN | Nov-26 | Generated */}
                            <table className="border-collapse border border-black text-xs">
                            <tbody>
                                <tr>
                                <td
                                    className="border border-black px-5 py-1.5 text-center font-bold uppercase tracking-wide text-white"
                                    style={{ backgroundColor: '#6B3410' }}
                                >
                                    BULAN
                                </td>
                                <td
                                    className="border border-black px-6 py-1.5 text-center text-sm font-extrabold text-black"
                                    style={{ backgroundColor: '#FDE8D7' }}
                                >
                                    {formattedMonth}
                                </td>
                                <td className="border border-black bg-white px-4 py-1.5 italic text-slate-700">
                                    Generated: {generatedAt}
                                </td>
                                {pageCount > 1 && (
                                <td className="border border-black bg-white px-4 py-1.5 text-center text-sm font-extrabold text-black">
                                    Halaman {page}/{pageCount}
                                </td>
                                )}
                                </tr>
                            </tbody>
                            </table>

                            {/* Kanan: LOKASI | HMS-A001 */}
                            <table className="border-collapse border border-black">
                            <tbody>
                                <tr>
                                <td
                                    className="border border-black px-6 py-1.5 text-center text-xs font-bold uppercase tracking-wider text-white"
                                    style={{ backgroundColor: '#6B3410' }}
                                >
                                    LOKASI
                                </td>
                                <td className="border border-black bg-white px-6 py-1 text-center text-xl font-black tracking-wide text-black">
                                    {loc}
                                </td>
                                </tr>
                            </tbody>
                            </table>
                        </div>

                        {/* TABEL MUTASI KARTU STOCK */}
                        <table
                            className="stock-card-table w-full border-collapse border-2 border-black text-black"
                            style={{ tableLayout: 'fixed' }}
                        >
                            <colgroup>
                            <col style={{ width: colWidths.no }} />
                            <col style={{ width: colWidths.lot }} />
                            <col style={{ width: colWidths.stock }} />
                            {mutationColumns.map((m) => (
                                <React.Fragment key={`col-${m}`}>
                                <col style={{ width: colWidths.tgl }} />
                                <col style={{ width: colWidths.inQty }} />
                                <col style={{ width: colWidths.outQty }} />
                                <col style={{ width: colWidths.bal }} />
                                <col style={{ width: colWidths.pic }} />
                                </React.Fragment>
                            ))}
                            </colgroup>

                            <thead>
                            {/* Header Tingkat 1 */}
                            <tr style={{ backgroundColor: '#EDEDED' }}>
                                <th
                                rowSpan={2}
                                className="border border-black px-0.5 py-1 text-center text-[10px] font-bold"
                                >
                                No
                                </th>
                                <th
                                rowSpan={2}
                                className="border border-black px-1 py-1 text-center text-[10px] font-bold leading-tight"
                                >
                                Lot No
                                <br />( SKU )
                                </th>
                                <th
                                rowSpan={2}
                                className="border-y border-l border-r-2 border-black px-0.5 py-1 text-center text-[9.5px] font-bold leading-tight"
                                >
                                Stock Awal
                                <br />( Box )
                                </th>
                                {mutationColumns.map((m) => (
                                <th
                                    key={`mut-head-${m}`}
                                    colSpan={5}
                                    className="border-y border-l-2 border-r-2 border-black py-0.5 text-center text-[10px] font-extrabold tracking-wide"
                                >
                                    MUTASI {m}
                                </th>
                                ))}
                            </tr>

                            {/* Header Tingkat 2 */}
                            <tr className="text-[8.5px] font-bold">
                                {mutationColumns.map((m) => (
                                <React.Fragment key={`mut-sub-${m}`}>
                                    <th
                                    className="border-y border-l-2 border-r border-black py-0.5 text-center"
                                    style={{ backgroundColor: '#FDE8D7' }}
                                    >
                                    TGL
                                    </th>
                                    <th
                                    className="border border-black py-0.5 text-center"
                                    style={{ backgroundColor: '#F3F4F6' }}
                                    >
                                    IN
                                    </th>
                                    <th
                                    className="border border-black py-0.5 text-center"
                                    style={{ backgroundColor: '#F3F4F6' }}
                                    >
                                    OUT
                                    </th>
                                    <th
                                    className="border border-black py-0.5 text-center"
                                    style={{ backgroundColor: '#F3F4F6' }}
                                    >
                                    Bal
                                    </th>
                                    <th
                                    className="border-y border-l border-r-2 border-black py-0.5 text-center"
                                    style={{ backgroundColor: '#E5E7EB' }}
                                    >
                                    PIC
                                    </th>
                                </React.Fragment>
                                ))}
                            </tr>
                            </thead>

                            <tbody>
                            {/* LOT terdaftar, lalu blank row untuk moving material di luar list, lalu total (hanya zona bersambung) */}
                            {rows.map((row) => row.kind === 'total' ? (
                                <tr key="total" className="h-[23px] text-[10px]" style={{ backgroundColor: '#EDEDED' }}>
                                <td colSpan={2} className="border border-black px-1 text-center font-extrabold">
                                    TOTAL ZONA
                                </td>
                                <td className="border-y border-l border-r-2 border-black px-1.5 text-right font-extrabold">
                                    {row.boxes}
                                </td>
                                <td colSpan={mutationCount * 5} className="border border-black px-1.5 font-bold">
                                    Total seluruh zona {loc}: {row.lots} LOT, {row.boxes} box ({pageCount} halaman)
                                </td>
                                </tr>
                            ) : (
                                <tr key={row.no} className="h-[23px] text-[10px]">
                                <td className={`border border-black px-0.5 text-center ${row.kind === 'lot' ? 'font-bold' : 'font-semibold text-slate-600'}`}>
                                    {row.no}
                                </td>
                                <td className="truncate border border-black px-1.5 font-bold">
                                    {row.kind === 'lot' && row.item.lot_code}
                                </td>
                                <td className="border-y border-l border-r-2 border-black px-1.5 text-right font-bold">
                                    {row.kind === 'lot' && row.item.stock_box}
                                </td>
                                {mutationColumns.map((m) => (
                                    <React.Fragment key={`cell-${m}`}>
                                    <td className="border-y border-l-2 border-r border-black" />
                                    <td className="border border-black" />
                                    <td className="border border-black" />
                                    <td className="border border-black" />
                                    <td className="border-y border-l border-r-2 border-black" />
                                    </React.Fragment>
                                ))}
                                </tr>
                            ))}
                            </tbody>
                        </table>

                        {/* Catatan Bawah Form */}
                        <div className="mt-1 flex items-center justify-between text-[8.5px] text-slate-600">
                            <span>
                            *Kolom Mutasi: <strong>TGL</strong> (dd/mm), <strong>IN/OUT</strong> (Box),{' '}
                            <strong>Bal</strong> (Sisa Box), <strong>PIC</strong> (Paraf/Inisial). Baris kosong bawah untuk moving material di luar daftar.
                            </span>
                            <span className="font-semibold">Lokasi: {loc}</span>
                        </div>
                        </div>
                    );
                    })}
                </div>
                )}
            </div>
            </div>
        </div>
      </div>
    </>
  );
}