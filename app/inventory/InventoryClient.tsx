
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import {
  Fragment,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
} from 'react';

import { supabase } from '@/lib/supabaseClient';
import StockCardPrintModal, {
  StockCardItem,
} from '@/components/inventory/StockCardPrintModal';
import { writeWorkbook } from '@/lib/excel';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { FIELD, FIELD_LABEL } from '@/components/ui/styles';
import IbSearchPanel from '@/components/inventory/IbSearchPanel';
import { loadSkuMaps } from '@/lib/sku';
import { useToast } from '@/components/ui/Toast';

import {
  DEFAULT_FUM_LIMIT,
  daysBetween,
  fmtDate,
  ibStaleness,
  loadCurrentSnapshot,
  loadFumigationLimit,
  todayIso,
  type SnapshotMeta,
} from '@/lib/inventory';

// ============================================================
// TYPES
// ============================================================

interface SumRow {
  customer_id: string | null;
  sku: string;
  sku_desc: string | null;
  total_avail: number;
  eligible: number;
  expired: number;
  no_date: number;
  locations: number;
}

interface DetailRow {
  id: number;
  customer_id: string | null;
  sku: string;
  zone_id: string | null;
  zone_group: string | null;
  serial_no: string | null;
  fumigation_date_eff: string | null;
  fum_from_registry: boolean;
  qty_fm: number;
  qty_availed: number;
  inventory_type: string | null;
}

interface StockCardSourceRow {
  id: number;
  zone_id: string | null;
  sku: string | null;
  qty_availed: number | string | null;
}

// ============================================================
// CONSTANTS & HELPERS
// ============================================================

const PAGE_SIZE = 1000;

const nf = (n: number) =>
  Number(n.toFixed(2)).toLocaleString('id-ID');

const normalizeText = (value: unknown): string =>
  String(value ?? '').trim();

// ============================================================
// MAIN PAGE
// ============================================================

export default function InventoryPage() {
  const { notify, toast } = useToast();

  // ----------------------------------------------------------
  // INVENTORY SNAPSHOT
  // ----------------------------------------------------------

  const [meta, setMeta] = useState<SnapshotMeta | null>(null);
  const [limit, setLimit] = useState(DEFAULT_FUM_LIMIT);
  const [today, setToday] = useState('');
  const [delivery, setDelivery] = useState('');

  // ----------------------------------------------------------
  // INVENTORY SUMMARY
  // ----------------------------------------------------------

  const [rows, setRows] = useState<SumRow[]>([]);
  const [loading, setLoading] = useState(false);

  const [customer, setCustomer] = useState('');
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [typeMap, setTypeMap] = useState<Map<string, string>>(new Map());
  const [tab, setTab] = useState<'summary' | 'search'>('summary');

  const [view, setView] = useState<
    'all' | 'valid' | 'expired' | 'nodate'
  >('all');

  // ----------------------------------------------------------
  // INVENTORY DETAIL
  // ----------------------------------------------------------

  const [open, setOpen] = useState<string | null>(null);

  const [detail, setDetail] = useState<
    Record<string, DetailRow[] | 'loading'>
  >({});

  // ----------------------------------------------------------
  // SERIAL NUMBER LOOKUP
  // ----------------------------------------------------------

  const [sn, setSn] = useState('');
  const [snRows, setSnRows] = useState<DetailRow[] | null>(null);

  // ----------------------------------------------------------
  // STOCK CARD PRINT
  // ----------------------------------------------------------

  const [isPrintStockCardOpen, setIsPrintStockCardOpen] =
    useState(false);

  const [stockCardItems, setStockCardItems] = useState<
    StockCardItem[]
  >([]);

  const [loadingStockCard, setLoadingStockCard] = useState(false);

  // ==========================================================
  // INITIALIZATION
  // ==========================================================

  useEffect(() => {
    let cancelled = false;

    const initialize = async () => {
      const now = todayIso();

      setToday(now);
      setDelivery(now);

      const [snapshot, fumLimit] = await Promise.all([
        loadCurrentSnapshot(),
        loadFumigationLimit(),
      ]);

      if (cancelled) return;

      setMeta(snapshot);
      setLimit(fumLimit);
      loadSkuMaps().then(m => { if (!cancelled) setTypeMap(m.types); }).catch(() => {});
    };

    void initialize();

    return () => {
      cancelled = true;
    };
  }, []);

  // ==========================================================
  // LOAD INVENTORY SUMMARY
  // ==========================================================

  const load = useCallback(async () => {
    if (!delivery) return;

    setLoading(true);
    setOpen(null);
    setDetail({});

    try {
      const { data, error } = await supabase.rpc(
        'inventory_summary',
        {
          p_delivery: delivery,
          p_limit: limit,
        }
      );

      if (error) throw error;

      const mappedRows: SumRow[] = (data || []).map(
        (r: any) => ({
          ...r,
          total_avail: Number(r.total_avail) || 0,
          eligible: Number(r.eligible) || 0,
          expired: Number(r.expired) || 0,
          no_date: Number(r.no_date) || 0,
          locations: Number(r.locations) || 0,
        })
      );

      setRows(mappedRows);
    } catch (err: any) {
      notify(
        `❌ Gagal memuat stok: ${err.message || 'Unknown error'}`,
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [delivery, limit, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  // ==========================================================
  // STOCK CARD DATA FETCHING
  // ==========================================================

  const fetchStockCardItems = useCallback(async (): Promise<
    StockCardItem[]
  > => {
    const aggregated = new Map<
      string,
      {
        id: string;
        location: string;
        lot_code: string;
        stock_box: number;
      }
    >();

    let from = 0;

    while (true) {
      const to = from + PAGE_SIZE - 1;

      const { data, error } = await supabase
        .from('inventory_balance_current')
        .select('id, zone_id, sku, qty_availed')
        .gt('qty_availed', 0)
        .order('id', { ascending: true })
        .range(from, to);

      if (error) {
        throw error;
      }

      const batch = (data || []) as StockCardSourceRow[];

      for (const row of batch) {
        const location =
          normalizeText(row.zone_id).toUpperCase() ||
          'UNASSIGNED';

        const lotCode = normalizeText(row.sku) || '-';

        const quantity = Number(row.qty_availed) || 0;

        if (quantity <= 0) continue;

        // One stock card row per Location + SKU.
        const key = `${location}::${lotCode}`;

        const existing = aggregated.get(key);

        if (existing) {
          existing.stock_box += quantity;
        } else {
          aggregated.set(key, {
            id: key,
            location,
            lot_code: lotCode,
            stock_box: quantity,
          });
        }
      }

      // No more records to retrieve.
      if (batch.length < PAGE_SIZE) {
        break;
      }

      from += PAGE_SIZE;
    }

    return Array.from(aggregated.values()).sort(
      (a, b) =>
        a.location.localeCompare(b.location) ||
        a.lot_code.localeCompare(b.lot_code)
    );
  }, []);

  // ==========================================================
  // PRINT STOCK CARD HANDLER
  // ==========================================================

  const handlePrintStockCard = async () => {
    if (loadingStockCard) return;

    setLoadingStockCard(true);

    try {
      const items = await fetchStockCardItems();

      if (items.length === 0) {
        setStockCardItems([]);
        notify(
          '⚠️ Tidak ada stok tersedia untuk dicetak.',
          'warning'
        );
        return;
      }

      setStockCardItems(items);
      setIsPrintStockCardOpen(true);

      notify(
        `✅ ${items.length.toLocaleString('id-ID')} kombinasi lokasi dan SKU berhasil dimuat.`,
        'success'
      );
    } catch (err: any) {
      console.error('Stock Card Fetch Error:', err);

      notify(
        `❌ Gagal mengambil data Stock Card: ${
          err.message || 'Unknown error'
        }`,
        'error'
      );
    } finally {
      setLoadingStockCard(false);
    }
  };

  // ==========================================================
  // FILTER & SUMMARY
  // ==========================================================

  const customers = useMemo(
    () =>
      Array.from(
        new Set(rows.map((r) => r.customer_id || '-'))
      ).sort(),
    [rows]
  );

  const filtered = useMemo(() => {
    const needle = q
      .trim()
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);

    return rows.filter((r) => {
      const matchesCustomer =
        !customer || (r.customer_id || '-') === customer;

      const matchesSearch =
        needle.length === 0 ||
        needle.some(
          (n) =>
            (r.sku || '').toLowerCase().includes(n) ||
            (r.sku_desc || '').toLowerCase().includes(n)
        );

      const matchesType = !typeFilter || typeMap.get(r.sku) === typeFilter;

      const matchesView =
        view === 'all' ||
        (view === 'valid' && r.eligible > 0) ||
        (view === 'expired' && r.expired > 0) ||
        (view === 'nodate' && r.no_date > 0);

      return matchesCustomer && matchesSearch && matchesType && matchesView;
    });
  }, [rows, customer, q, view, typeFilter, typeMap]);

  const typeOptions = useMemo(() => Array.from(new Set(typeMap.values())).sort(), [typeMap]);

  const tot = useMemo(
    () =>
      filtered.reduce(
        (a, r) => ({
          total: a.total + r.total_avail,
          eligible: a.eligible + r.eligible,
          expired: a.expired + r.expired,
          noDate: a.noDate + r.no_date,
        }),
        {
          total: 0,
          eligible: 0,
          expired: 0,
          noDate: 0,
        }
      ),
    [filtered]
  );

  // ==========================================================
  // LOAD SKU DETAIL
  // ==========================================================

  const toggle = async (r: SumRow) => {
    const key = `${r.customer_id}|${r.sku}`;

    if (open === key) {
      setOpen(null);
      return;
    }

    setOpen(key);

    if (detail[key]) return;

    setDetail((d) => ({
      ...d,
      [key]: 'loading',
    }));

    try {
      let query: any = supabase
        .from('inventory_balance_current')
        .select(
          'id, customer_id, sku, zone_id, zone_group, serial_no, fumigation_date_eff, fum_from_registry, qty_fm, qty_availed, inventory_type'
        )
        .eq('sku', r.sku)
        .gt('qty_availed', 0);

      query = r.customer_id
        ? query.eq('customer_id', r.customer_id)
        : query.is('customer_id', null);

      const { data, error } = await query
        .order('id')
        .limit(5000);

      if (error) throw error;

      setDetail((d) => ({
        ...d,
        [key]: (data || []) as DetailRow[],
      }));
    } catch (err: any) {
      notify(
        `❌ Gagal memuat lokasi: ${err.message}`,
        'error'
      );

      setDetail((d) => {
        const next = { ...d };
        delete next[key];
        return next;
      });
    }
  };

  // ==========================================================
  // SERIAL NUMBER LOOKUP
  // ==========================================================

  const lookupSn = async (
    e: KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key !== 'Enter') return;

    const value = sn.trim();

    if (!value) return;

    try {
      const { data, error } = await supabase
        .from('inventory_balance_current')
        .select(
          'id, customer_id, sku, zone_id, zone_group, serial_no, fumigation_date_eff, fum_from_registry, qty_fm, qty_availed, inventory_type'
        )
        .eq('serial_no', value);

      if (error) throw error;

      setSnRows((data || []) as DetailRow[]);

      if (!data || data.length === 0) {
        notify(
          '⚠️ SN tidak ditemukan di IB aktif.',
          'warning'
        );
      }
    } catch (err: any) {
      notify(`❌ ${err.message}`, 'error');
    }
  };

  // ==========================================================
  // FUMIGATION STATUS
  // ==========================================================

  const statusOf = (date: string | null) => {
    if (!date) {
      return {
        label: 'TANPA TGL',
        cls: 'bg-gray-200 text-gray-700',
        age: null as number | null,
      };
    }

    const age = daysBetween(date, delivery);

    return age > limit
      ? {
          label: `> ${limit} HARI`,
          cls: 'bg-red-100 text-red-800',
          age,
        }
      : {
          label: 'VALID',
          cls: 'bg-green-100 text-green-900',
          age,
        };
  };

  // ==========================================================
  // GROUP INVENTORY DETAIL
  // ==========================================================

  const grouped = (list: DetailRow[]) => {
    const map = new Map<
      string,
      {
        loc: string;
        zone: string;
        date: string | null;
        fromReg: boolean;
        type: string;
        qty: number;
        boxes: number;
      }
    >();

    list.forEach((r) => {
      const key = `${r.zone_id}|${r.fumigation_date_eff}|${r.inventory_type}`;

      const group = map.get(key) || {
        loc: r.zone_id || '-',
        zone: r.zone_group || '-',
        date: r.fumigation_date_eff,
        fromReg: r.fum_from_registry,
        type: r.inventory_type || '-',
        qty: 0,
        boxes: 0,
      };

      group.qty += Number(r.qty_availed) || 0;
      group.boxes += 1;

      map.set(key, group);
    });

    const rank = (date: string | null) => {
      if (!date) return 2;
      return daysBetween(date, delivery) > limit ? 1 : 0;
    };

    return Array.from(map.values()).sort(
      (a, b) =>
        rank(a.date) - rank(b.date) ||
        String(a.date).localeCompare(String(b.date)) ||
        a.loc.localeCompare(b.loc)
    );
  };

  // ==========================================================
  // EXCEL EXPORT
  // ==========================================================

  const exportSummary = () =>
    writeWorkbook(
      [
        {
          name: 'Stok IB',
          rows: filtered.map((r) => ({
            Customer: r.customer_id,
            SKU: r.sku,
            'Type Material': typeMap.get(r.sku) || '',
            Deskripsi: r.sku_desc,
            'Stok tersedia': r.total_avail,
            [`Valid (<=${limit} hr)`]: r.eligible,
            [`> ${limit} hr`]: r.expired,
            'Tanpa tgl fumigasi': r.no_date,
            'Jumlah lokasi': r.locations,
          })),
        },
      ],
      `Stok_IB_${meta?.as_of_date ?? 'x'}_kirim_${delivery}.xlsx`
    );

  // ==========================================================
  // DISPLAY HELPERS
  // ==========================================================

  const stale = ibStaleness(meta?.as_of_date ?? null, today);

  const inp = FIELD;

  const lbl = FIELD_LABEL;

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <PageContainer>
      {toast}
      <PageHeader title="Inventory" description="Stok Inventory Balance (IB) per SKU, umur fumigasi terhadap tanggal pengiriman & kartu stock." />

      <Suspense
        fallback={
          <div className="p-4 text-gray-400">
            Memuat halaman stok IB...
          </div>
        }
      >
        {/* ================================================
            SNAPSHOT INFORMATION
        ================================================= */}

        <div
          className={`rounded-lg border p-3 mb-4 text-sm ${
            meta
              ? stale.stale
                ? 'bg-red-50 border-red-200'
                : 'bg-green-50 border-green-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          {meta ? (
            <>
              <span className="font-bold">
                IB per {fmtDate(meta.as_of_date)}
              </span>
              {' · '}
              {meta.row_count.toLocaleString('id-ID')} baris
              {' · '}
              diunggah{' '}
              {meta.finalized_at
                ? new Date(meta.finalized_at).toLocaleString('id-ID')
                : '-'}
              {' oleh '}
              {meta.uploaded_by}

              {stale.stale && (
                <span className="block text-red-700 font-bold text-xs mt-0.5">
                  ⚠️ IB sudah {stale.days} hari tidak di-update.
                  Angka di bawah bisa tidak sesuai kondisi gudang.
                </span>
              )}
            </>
          ) : (
            <span className="font-bold text-amber-900">
              Belum ada IB aktif. Upload di menu Admin → Inventory Balance.
            </span>
          )}
        </div>

        {/* ================================================
            TANGGAL PENGIRIMAN (acuan umur fumigasi) + TAB
        ================================================= */}

        <div className="flex flex-wrap items-end gap-3 mb-3">
          <div className="w-44">
            <label className={lbl}>Tanggal pengiriman</label>
            <input
              type="date"
              value={delivery}
              onChange={(e) => e.target.value && setDelivery(e.target.value)}
              className={inp}
            />
          </div>

          <SegmentedTabs
            fullWidth={false}
            ariaLabel="Tampilan inventory"
            items={[{ key: 'summary', label: 'Ringkasan SKU' }, { key: 'search', label: 'Cari Detail' }]}
            value={tab}
            onChange={setTab}
          />
        </div>

        {tab === 'search' && (
          <IbSearchPanel
            delivery={delivery}
            limit={limit}
            customers={customers}
            typeMap={typeMap}
            notify={notify}
          />
        )}

        {tab === 'summary' && (
          <>

        {/* ================================================
            FILTER
        ================================================= */}

        <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 mb-4 grid grid-cols-2 md:grid-cols-5 gap-2">
          <div>
            <label className={lbl}>Type Material</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className={inp}
            >
              <option value="">Semua</option>
              {typeOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={lbl}>Customer ID (IB)</label>
            <select
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
              className={inp}
            >
              <option value="">Semua</option>
              {customers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={lbl}>Cari SKU / deskripsi</label>
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="LQ8516 LQ8694 ..."
              className={inp}
            />
          </div>

          <div>
            <label className={lbl}>Tampilkan</label>
            <select
              value={view}
              onChange={(e) =>
                setView(e.target.value as typeof view)
              }
              className={inp}
            >
              <option value="all">Semua SKU</option>
              <option value="valid">Ada stok valid</option>
              <option value="expired">Ada stok &gt; {limit} hari</option>
              <option value="nodate">Ada stok tanpa tgl fumigasi</option>
            </select>
          </div>

          {/* Aksi: baris sendiri di bawah filter (sebelumnya berdesakan di 1 kolom pada HP) */}
          <div className="col-span-2 md:col-span-5 flex flex-wrap items-end gap-2 md:justify-end">
            <button
              onClick={() => void load()}
              disabled={loading}
              className="flex-1 md:flex-none min-h-10 px-4 whitespace-nowrap rounded-md bg-amber-600 text-white font-bold text-xs disabled:opacity-60"
            >
              {loading ? '⏳' : '🔄 Refresh'}
            </button>

            <button
              onClick={exportSummary}
              disabled={filtered.length === 0}
              className="flex-1 md:flex-none min-h-10 px-4 whitespace-nowrap rounded-md bg-green-700 text-white font-bold text-xs disabled:opacity-50"
            >
              📥 Excel
            </button>

            <button
              type="button"
              onClick={() => void handlePrintStockCard()}
              disabled={loadingStockCard}
              className="inline-flex min-h-10 grow basis-full sm:basis-auto md:grow-0 whitespace-nowrap items-center justify-center gap-2 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loadingStockCard ? '⏳ Loading...' : '🖨 Print Kartu Stock'}
            </button>
          </div>

          <p className="col-span-2 md:col-span-5 text-[11px] text-gray-500">
            Valid = stok tersedia dengan umur fumigasi ≤{' '}
            <strong>{limit} hari</strong> pada tanggal pengiriman di
            atas (umur = tgl pengiriman − tgl fumigasi). Stok yang
            sudah berstatus STAGE di WMS (tidak tersedia) tidak dihitung.
          </p>
        </div>

        {/* ================================================
            SERIAL NUMBER LOOKUP
        ================================================= */}

        <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 mb-4">
          <label className={lbl}>
            Cek satu Serial Number (scan / ketik lalu Enter)
          </label>

          <input
            type="text"
            value={sn}
            onChange={(e) => setSn(e.target.value)}
            onKeyDown={lookupSn}
            placeholder="31 karakter..."
            className={`${inp} font-mono`}
          />

          {snRows && snRows.length > 0 && (
            <div className="mt-2 overflow-auto border border-gray-200 rounded-md">
              <table className="w-full text-xs whitespace-nowrap">
                <thead className="bg-gray-900 text-white">
                  <tr>
                    <th className="p-2 text-left">SKU</th>
                    <th className="p-2 text-left">Customer</th>
                    <th className="p-2 text-left">Lokasi</th>
                    <th className="p-2 text-left">Qty</th>
                    <th className="p-2 text-left">Tgl fumigasi</th>
                    <th className="p-2 text-left">Umur</th>
                    <th className="p-2 text-left">Status</th>
                  </tr>
                </thead>

                <tbody>
                  {snRows.map((r) => {
                    const st = statusOf(r.fumigation_date_eff);

                    return (
                      <tr key={r.id} className="border-b">
                        <td className="p-2 font-bold">{r.sku}</td>
                        <td className="p-2">{r.customer_id}</td>
                        <td className="p-2">
                          {r.zone_id}
                          {r.inventory_type === 'OFFLINE' && (
                            <span className="ml-1 text-orange-700">
                              OFFLINE
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          {r.qty_fm} (tersedia {r.qty_availed})
                        </td>
                        <td className="p-2">
                          {fmtDate(r.fumigation_date_eff)}
                          {r.fum_from_registry && (
                            <span className="ml-1 text-gray-400">
                              arsip
                            </span>
                          )}
                        </td>
                        <td className="p-2">
                          {st.age === null ? '-' : `${st.age} hr`}
                        </td>
                        <td className="p-2">
                          <span
                            className={`px-2 py-0.5 rounded font-bold ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ================================================
            SUMMARY CARDS
        ================================================= */}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          {[
            ['Stok tersedia', tot.total, ''],
            ['Valid', tot.eligible, 'text-green-700'],
            [`> ${limit} hari`, tot.expired, 'text-red-600'],
            ['Tanpa tgl fumigasi', tot.noDate, 'text-gray-600'],
          ].map(([k, v, c]) => (
            <div
              key={k as string}
              className="bg-white rounded-lg border border-gray-200 p-3"
            >
              <div className="text-[11px] text-gray-500 font-bold uppercase">
                {k}
              </div>
              <div className={`text-xl font-extrabold ${c}`}>
                {nf(v as number)}
              </div>
            </div>
          ))}
        </div>

        {/* ================================================
            INVENTORY SUMMARY TABLE
        ================================================= */}

        <div className="max-h-[65vh] overflow-auto border border-gray-200 rounded-md bg-white">
          <table className="w-full text-xs">
            <thead className="bg-gray-900 text-white sticky top-0 z-10">
              <tr>
                <th className="p-2 text-left">SKU</th>
                <th className="p-2 text-left">Deskripsi</th>
                <th className="p-2 text-left">Customer</th>
                <th className="p-2 text-right">Stok</th>
                <th className="p-2 text-right">Valid</th>
                <th className="p-2 text-right">&gt; {limit} hr</th>
                <th className="p-2 text-right">Tanpa tgl</th>
                <th className="p-2 text-right">Lokasi</th>
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td colSpan={8} className="p-4 text-center">
                    Memuat...
                  </td>
                </tr>
              )}

              {!loading && filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="p-4 text-center text-gray-500"
                  >
                    Tidak ada data untuk filter ini.
                  </td>
                </tr>
              )}

              {!loading &&
                filtered.map((r) => {
                  const key = `${r.customer_id}|${r.sku}`;
                  const d = detail[key];

                  return (
                    <Fragment key={key}>
                      <tr
                        onClick={() => void toggle(r)}
                        className="border-b cursor-pointer hover:bg-amber-50"
                      >
                        <td className="p-2">
                          <div className="font-bold">{r.sku}</div>
                          {typeMap.get(r.sku) && (
                            <div className="text-[10px] font-semibold text-gray-500 uppercase">
                              {typeMap.get(r.sku)}
                            </div>
                          )}
                        </td>
                        <td className="p-2 text-gray-600">
                          {(r.sku_desc || '').replace(
                            `${r.sku}-`,
                            ''
                          )}
                        </td>
                        <td className="p-2">{r.customer_id}</td>
                        <td className="p-2 text-right tabular-nums">
                          {nf(r.total_avail)}
                        </td>
                        <td className="p-2 text-right tabular-nums font-bold text-green-700">
                          {nf(r.eligible)}
                        </td>
                        <td
                          className={`p-2 text-right tabular-nums ${
                            r.expired > 0
                              ? 'font-bold text-red-600'
                              : 'text-gray-300'
                          }`}
                        >
                          {nf(r.expired)}
                        </td>
                        <td
                          className={`p-2 text-right tabular-nums ${
                            r.no_date > 0
                              ? 'text-gray-700'
                              : 'text-gray-300'
                          }`}
                        >
                          {nf(r.no_date)}
                        </td>
                        <td className="p-2 text-right">
                          {r.locations}
                        </td>
                      </tr>

                      {/* SKU DETAIL */}
                      {open === key && (
                        <tr className="bg-gray-50 border-b">
                          <td colSpan={8} className="p-3">
                            {d === 'loading' || !d ? (
                              <span className="text-gray-500">
                                Memuat lokasi...
                              </span>
                            ) : (
                              <table className="w-full max-w-3xl text-[11px]">
                                <thead>
                                  <tr className="text-gray-500">
                                    <th className="text-left p-1">Lokasi</th>
                                    <th className="text-left p-1">Zona</th>
                                    <th className="text-left p-1">Tgl fumigasi</th>
                                    <th className="text-left p-1">Umur</th>
                                    <th className="text-left p-1">Status</th>
                                    <th className="text-right p-1">Qty</th>
                                    <th className="text-right p-1">Box</th>
                                  </tr>
                                </thead>

                                <tbody>
                                  {grouped(d).map((g, i) => {
                                    const st = statusOf(g.date);

                                    return (
                                      <tr
                                        key={i}
                                        className="border-t border-gray-200"
                                      >
                                        <td className="p-1 font-bold">
                                          {g.loc}
                                          {g.type === 'OFFLINE' && (
                                            <span className="ml-1 text-orange-700">
                                              OFFLINE
                                            </span>
                                          )}
                                        </td>
                                        <td className="p-1">{g.zone}</td>
                                        <td className="p-1">
                                          {fmtDate(g.date)}
                                          {g.fromReg && (
                                            <span className="ml-1 text-gray-400">
                                              arsip
                                            </span>
                                          )}
                                        </td>
                                        <td className="p-1">
                                          {st.age === null
                                            ? '-'
                                            : `${st.age} hr`}
                                        </td>
                                        <td className="p-1">
                                          <span
                                            className={`px-1.5 py-0.5 rounded font-bold ${st.cls}`}
                                          >
                                            {st.label}
                                          </span>
                                        </td>
                                        <td className="p-1 text-right tabular-nums">
                                          {nf(g.qty)}
                                        </td>
                                        <td className="p-1 text-right">
                                          {g.boxes}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}

                            <p className="text-[10px] text-gray-500 mt-1">
                              Urutan: stok valid dulu (fumigasi paling
                              lama lebih dulu dipakai), lalu &gt; {limit}{' '}
                              hari, lalu tanpa tanggal.
                            </p>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
            </tbody>
          </table>
        </div>

          </>
        )}

        {/* ================================================
            STOCK CARD PRINT MODAL
        ================================================= */}

        <StockCardPrintModal
          isOpen={isPrintStockCardOpen}
          onClose={() => setIsPrintStockCardOpen(false)}
          items={stockCardItems}
        />
      </Suspense>
    </PageContainer>
  );
}
