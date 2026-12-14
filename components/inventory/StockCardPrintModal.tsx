'use client';

import React, { useMemo, useState } from 'react';
import { Printer, X, CheckSquare, Square, Search, FileSpreadsheet } from 'lucide-react';

export interface StockCardItem {
  id?: string | number;
  location: string;
  lot_code: string;
  stock_box: number;
  /** Tanggal fumigasi unik (YYYY-MM-DD) stok di Zone + SKU ini */
  fum_dates?: string[];
}

interface StockCardPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: StockCardItem[];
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
  const [fumFrom, setFumFrom] = useState<string>('');
  const [fumTo, setFumTo] = useState<string>('');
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

  // Tanggal fumigasi yang ada di stok (terbaru dulu) untuk pilihan cepat
  const availableFumDates = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => item.fum_dates?.forEach((d) => set.add(d)));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items]);

  const isFumFilterActive = Boolean(fumFrom || fumTo);

  // Lokasi yang punya minimal 1 lot dengan tanggal fumigasi dalam rentang
  const fumMatchedLocations = useMemo(() => {
    if (!isFumFilterActive) return null;
    const from = fumFrom && fumTo && fumFrom > fumTo ? fumTo : fumFrom;
    const to = fumFrom && fumTo && fumFrom > fumTo ? fumFrom : fumTo;
    const set = new Set<string>();
    groupedByLocation.forEach((locItems, loc) => {
      const hit = locItems.some((item) =>
        (item.fum_dates || []).some((d) => (!from || d >= from) && (!to || d <= to))
      );
      if (hit) set.add(loc);
    });
    return set;
  }, [groupedByLocation, isFumFilterActive, fumFrom, fumTo]);

  const filteredLocations = useMemo(() => {
    const q = locationSearch.trim().toLowerCase();
    return allLocations.filter(
      (loc) =>
        (!q || loc.toLowerCase().includes(q)) &&
        (!fumMatchedLocations || fumMatchedLocations.has(loc))
    );
  }, [allLocations, locationSearch, fumMatchedLocations]);

  const handlePickFumDate = (value: string) => {
    setFumFrom(value);
    setFumTo(value);
  };

  const handleClearFumFilter = () => {
    setFumFrom('');
    setFumTo('');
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
  const blankRowsArray = Array.from({ length: Math.max(0, blankRowCount) }, (_, idx) => idx);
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs">
        <div className="flex h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            {/* TOP MODAL BAR */}
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-3.5 text-white">
            <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="h-5 w-5 text-amber-400" />
                <div>
                <h2 className="text-base font-bold leading-tight">
                    Print Kartu Stock Gudang (A4 Landscape)
                </h2>
                <p className="text-xs text-slate-300">
                    1 Lokasi = 1 Lembar Kertas A4 • Dilengkapi kolom PIC & Blank Row Moving
                </p>
                </div>
            </div>
            <button
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
                aria-label="Tutup"
            >
                <X className="h-5 w-5" />
            </button>
            </div>

            {/* BODY: SIDEBAR PENGATURAN + AREA PREVIEW/PRINT */}
            <div className="flex flex-1 overflow-hidden">
            {/* PANEL PENGATURAN (KIRI) */}
            <div className="flex w-80 shrink-0 flex-col border-r border-slate-200 bg-slate-50 p-4">
                {/* Parameter Form */}
                <div className="space-y-3 border-b border-slate-200 pb-4">
                <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                    1. Periode Bulan
                    </label>
                    <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                        2. Kolom Mutasi
                    </label>
                    <select
                        value={mutationCount}
                        onChange={(e) => setMutationCount(Number(e.target.value) as 6 | 7)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    >
                        <option value={6}>6 Mutasi</option>
                        <option value={7}>7 Mutasi</option>
                    </select>
                    </div>

                    <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                        3. Blank Row
                    </label>
                    <input
                        type="number"
                        min={0}
                        max={20}
                        value={blankRowCount}
                        onChange={(e) =>
                        setBlankRowCount(Math.max(0, Math.min(20, Number(e.target.value))))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                    </div>
                </div>

                <div>
                    <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-bold uppercase text-slate-600">
                        4. Tanggal Fumigasi
                    </label>
                    {isFumFilterActive && (
                        <button
                        type="button"
                        onClick={handleClearFumFilter}
                        className="text-xs font-semibold text-rose-600 hover:underline"
                        >
                        Hapus
                        </button>
                    )}
                    </div>
                    <select
                    value={fumFrom && fumFrom === fumTo ? fumFrom : ''}
                    onChange={(e) => handlePickFumDate(e.target.value)}
                    className="mb-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    >
                    <option value="">
                        {isFumFilterActive && fumFrom !== fumTo ? 'Rentang tanggal' : 'Semua tanggal'}
                    </option>
                    {availableFumDates.map((d) => (
                        <option key={d} value={d}>
                        {formatYmd(d)}
                        </option>
                    ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                    <input
                        type="date"
                        value={fumFrom}
                        onChange={(e) => setFumFrom(e.target.value)}
                        aria-label="Fumigasi dari"
                        title="Fumigasi dari"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                    <input
                        type="date"
                        value={fumTo}
                        onChange={(e) => setFumTo(e.target.value)}
                        aria-label="Fumigasi sampai"
                        title="Fumigasi sampai"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                    </div>
                    {isFumFilterActive && (
                    <p className="mt-1 text-[11px] text-slate-500">
                        {fumMatchedLocations?.size ?? 0} lokasi punya stok dengan tanggal fumigasi ini. Klik &quot;Semua&quot; untuk memilih semuanya.
                    </p>
                    )}
                </div>
                </div>

                {/* Pemilih Multiple Location */}
                <div className="mt-3 flex flex-1 flex-col overflow-hidden">
                <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-600">
                    5. Pilih Lokasi ({selectedLocations.length}/{allLocations.length})
                    </span>
                    <div className="flex gap-2 text-xs font-semibold">
                    <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        className="text-blue-600 hover:underline"
                    >
                        Semua
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                        type="button"
                        onClick={handleClearSelection}
                        className="text-rose-600 hover:underline"
                    >
                        Reset
                    </button>
                    </div>
                </div>

                <div className="relative mb-2">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                    type="text"
                    value={locationSearch}
                    onChange={(e) => setLocationSearch(e.target.value)}
                    placeholder="Cari kode lokasi (HMS-A001)..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs focus:border-blue-500 focus:outline-none"
                    />
                </div>

                <div className="flex-1 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5">
                    {filteredLocations.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                        {isFumFilterActive
                        ? 'Tidak ada lokasi dengan tanggal fumigasi ini'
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
                            onClick={() => toggleLocation(loc)}
                            className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                            isChecked
                                ? 'bg-blue-50 font-bold text-blue-900'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                            {isChecked ? (
                                <CheckSquare className="h-4 w-4 text-blue-600" />
                            ) : (
                                <Square className="h-4 w-4 text-slate-400" />
                            )}
                            <span>{loc}</span>
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {count} Lot
                            </span>
                        </button>
                        );
                    })
                    )}
                </div>
                </div>

                {/* Tombol Eksekusi Print */}
                <div className="mt-4 pt-2">
                <button
                    type="button"
                    disabled={selectedLocations.length === 0}
                    onClick={handlePrint}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                    <Printer className="h-4 w-4" />
                    Print {selectedLocations.length > 0 ? `${selectedLocations.length} Lembar A4` : 'Kartu Stock'}
                </button>
                </div>
            </div>

            {/* AREA PREVIEW & PRINT TARGET (KANAN) */}
            <div className="flex-1 overflow-auto bg-slate-200/80 p-6">
                {selectedLocations.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white/60 p-8 text-center">
                    <Printer className="mb-3 h-10 w-10 text-slate-400" />
                    <p className="text-sm font-bold text-slate-700">
                    Belum Ada Lokasi yang Dipilih
                    </p>
                    <p className="mt-1 max-w-md text-xs text-slate-500">
                    Centang satu atau beberapa lokasi di panel sebelah kiri untuk membuat form Kartu Stock otomatis (1 lokasi per halaman A4 Landscape).
                    </p>
                </div>
                ) : (
                <div id="stock-card-print-root" className="space-y-8">
                    {selectedLocations.map((loc) => {
                    const locItems = groupedByLocation.get(loc) || [];

                    return (
                        <div
                            key={loc}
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
                            {/* Baris Item Terdaftar */}
                            {locItems.map((item, idx) => (
                                <tr key={`${loc}-${item.lot_code}-${idx}`} className="h-[23px] text-[10px]">
                                <td className="border border-black px-0.5 text-center font-bold">
                                    {idx + 1}
                                </td>
                                <td className="truncate border border-black px-1.5 font-bold">
                                    {item.lot_code}
                                </td>
                                <td className="border-y border-l border-r-2 border-black px-1.5 text-right font-bold">
                                    {item.stock_box}
                                </td>
                                {mutationColumns.map((m) => (
                                    <React.Fragment key={`cell-${idx}-${m}`}>
                                    <td className="border-y border-l-2 border-r border-black" />
                                    <td className="border border-black" />
                                    <td className="border border-black" />
                                    <td className="border border-black" />
                                    <td className="border-y border-l border-r-2 border-black" />
                                    </React.Fragment>
                                ))}
                                </tr>
                            ))}

                            {/* Blank Rows untuk Operation Moving Material di luar list */}
                            {blankRowsArray.map((bIdx) => {
                                const rowNum = locItems.length + bIdx + 1;
                                return (
                                <tr key={`${loc}-blank-${bIdx}`} className="h-[23px] text-[10px]">
                                    <td className="border border-black px-0.5 text-center font-semibold text-slate-600">
                                    {rowNum}
                                    </td>
                                    <td className="border border-black px-1.5" />
                                    <td className="border-y border-l border-r-2 border-black px-1.5" />
                                    {mutationColumns.map((m) => (
                                    <React.Fragment key={`blank-cell-${bIdx}-${m}`}>
                                        <td className="border-y border-l-2 border-r border-black" />
                                        <td className="border border-black" />
                                        <td className="border border-black" />
                                        <td className="border border-black" />
                                        <td className="border-y border-l border-r-2 border-black" />
                                    </React.Fragment>
                                    ))}
                                </tr>
                                );
                            })}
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