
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

import { api } from '@/lib/apiClient';
import StockCardPrintModal, {
  StockCardItem,
} from '@/components/inventory/StockCardPrintModal';
import { writeWorkbook } from '@/lib/excel';
import { ChevronDown, Download, Printer, RefreshCw } from 'lucide-react';
import { Archive, EmptyRow, FumStatus, Offline, ROW, THEAD, type FumTone } from '@/components/inventory/shared';
import { StatusIcon } from '@/components/ui/status';
import { PageContainer, PageHeader } from '@/components/ui/Page';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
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

// ============================================================
// CONSTANTS & HELPERS
// ============================================================

const nf = (n: number) =>
  Number(n.toFixed(2)).toLocaleString('id-ID');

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
  const [moreFilters, setMoreFilters] = useState(false); // HP: filter tambahan dilipat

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
      const { rows: data } = await api<{ rows: any[] }>(
        `/api/inventory/summary?${new URLSearchParams({ delivery, limit: String(limit) })}`
      );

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

  // Agregasi per Zone + SKU dilakukan di server (respons kecil walau IB besar)
  const fetchStockCardItems = useCallback(async (): Promise<
    StockCardItem[]
  > => {
    const { items } = await api<{ items: StockCardItem[] }>(
      '/api/inventory/stock-card'
    );
    return items;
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
      const { rows: data } = await api<{ rows: DetailRow[] }>(
        `/api/inventory/locations?${new URLSearchParams({ sku: r.sku, customer: r.customer_id || '' })}`
      );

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
      const { rows: data } = await api<{ rows: DetailRow[] }>(
        `/api/inventory/serial?${new URLSearchParams({ sn: value })}`
      );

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
        label: 'Tanpa tgl',
        tone: 'open' as FumTone,
        age: null as number | null,
      };
    }

    const age = daysBetween(date, delivery);

    return age > limit
      ? {
          label: `> ${limit} hari`,
          tone: 'bad' as FumTone,
          age,
        }
      : {
          label: 'Valid',
          tone: 'done' as FumTone,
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

  const extraFilters = [typeFilter, customer, view !== 'all'].filter(Boolean).length;
  const extraCls = moreFilters ? '' : 'max-md:hidden';

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <PageContainer className="text-body">
      {toast}
      <PageHeader title="Inventory" description="Stok Inventory Balance (IB) per SKU, umur fumigasi terhadap tanggal pengiriman, dan kartu stock." className="mb-3" />

      <Suspense
        fallback={
          <p className="p-4 text-mute">
            Memuat halaman stok IB...
          </p>
        }
      >
        {/* ================================================
            SNAPSHOT INFORMATION
        ================================================= */}

        <div className="mb-3 border-y border-line py-2 text-note">
          {meta ? (
            <>
              <strong className="text-body font-extrabold">
                IB per {fmtDate(meta.as_of_date)}
              </strong>
              <span className="text-mute">
                {' · '}
                {meta.row_count.toLocaleString('id-ID')} baris
                {' · '}
                diunggah{' '}
                {meta.finalized_at
                  ? new Date(meta.finalized_at).toLocaleString('id-ID')
                  : '-'}
                {' oleh '}
                {meta.uploaded_by}
              </span>

              {stale.stale && (
                <p className="mt-1.5 flex items-center gap-2.5 bg-bad px-3 py-2 text-body font-bold text-on-status">
                  <StatusIcon tone="warning" size={24} />
                  <span>IB sudah {stale.days} hari tidak di-update.
                  Angka di bawah bisa tidak sesuai kondisi gudang.</span>
                </p>
              )}
            </>
          ) : (
            <p className="flex items-center gap-2 text-body font-bold text-warn-ink">
              <StatusIcon tone="warning" size={22} />
              Belum ada IB aktif. Upload di menu Admin → Inventory Balance.
            </p>
          )}
        </div>

        <SegmentedTabs
          className="mb-3"
          size="lg"
          ariaLabel="Tampilan inventory"
          items={[{ key: 'summary', label: 'Ringkasan SKU' }, { key: 'search', label: 'Cari Detail' }]}
          value={tab}
          onChange={setTab}
        />

        {/* ================================================
            TANGGAL PENGIRIMAN (acuan umur fumigasi) + FILTER
        ================================================= */}

        <div className={`mb-3 grid gap-3 ${tab === 'summary' ? 'grid-cols-2 md:grid-cols-5' : 'grid-cols-1 sm:grid-cols-[14rem]'}`}>
          <div>
            <label htmlFor="inv-date" className={lbl}>Tanggal pengiriman</label>
            <input
              id="inv-date"
              type="date"
              value={delivery}
              onChange={(e) => e.target.value && setDelivery(e.target.value)}
              className={inp}
            />
          </div>

          {tab === 'summary' && (
            <>
          <div>
            <label htmlFor="inv-q" className={lbl}>Cari SKU / deskripsi</label>
            <input
              id="inv-q"
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="LQ8516 LQ8694"
              className={`${inp} placeholder:font-normal placeholder:text-mute`}
            />
          </div>

          <button
            type="button"
            onClick={() => setMoreFilters((v) => !v)}
            aria-expanded={moreFilters}
            className="col-span-2 -my-1 flex min-h-tap items-center gap-1 justify-self-start text-note font-bold underline underline-offset-4 md:hidden"
          >
            {moreFilters ? 'Tutup filter lain' : 'Filter lain'}{extraFilters > 0 ? ` (${extraFilters} aktif)` : ''}
            <ChevronDown size={18} aria-hidden className={moreFilters ? 'rotate-180' : ''} />
          </button>

          <div className={extraCls}>
            <label htmlFor="inv-type" className={lbl}>Type Material</label>
            <select
              id="inv-type"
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

          <div className={extraCls}>
            <label htmlFor="inv-cust" className={lbl}>Customer ID (IB)</label>
            <select
              id="inv-cust"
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

          <div className={`max-md:col-span-2 ${extraCls}`}>
            <label htmlFor="inv-view" className={lbl}>Tampilkan</label>
            <select
              id="inv-view"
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
            </>
          )}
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
            SUMMARY
        ================================================= */}

        <dl className="grid grid-cols-2 gap-x-4 md:grid-cols-4">
          {(
            [
              ['Stok tersedia', tot.total, ''],
              ['Valid', tot.eligible, 'text-ok-ink'],
              [`> ${limit} hari`, tot.expired, tot.expired > 0 ? 'text-bad-ink' : ''],
              ['Tanpa tgl fumigasi', tot.noDate, ''],
            ] as const
          ).map(([k, v, c]) => (
            <div key={k} className="border-t border-mute py-2">
              <dt className="text-note font-semibold text-mute">{k}</dt>
              <dd className={`text-title font-extrabold tabular-nums sm:text-head ${c}`}>
                {nf(v)}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-1 mb-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handlePrintStockCard()}
            disabled={loadingStockCard}
            className={`${BTN_PRIMARY} max-sm:flex-1`}
          >
            <Printer size={18} aria-hidden />
            {loadingStockCard ? 'Memuat...' : 'Print Kartu Stock'}
          </button>

          <button
            type="button"
            onClick={exportSummary}
            disabled={filtered.length === 0}
            className={BTN_SECONDARY}
          >
            <Download size={18} aria-hidden />
            Excel
          </button>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Muat ulang"
            className={`${BTN_SECONDARY} min-w-tap`}
          >
            <RefreshCw size={18} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} />
            <span className="max-sm:hidden">Muat ulang</span>
          </button>
        </div>

        {/* ================================================
            INVENTORY SUMMARY TABLE
        ================================================= */}

        <div className="max-h-[65vh] overflow-auto border-b border-line">
          <table className="w-full tabular-nums">
            <thead className={THEAD}>
              <tr>
                <th>SKU</th>
                <th className="max-md:hidden">Deskripsi</th>
                <th className="max-md:hidden">Customer</th>
                <th className="text-right">Stok</th>
                <th className="text-right">Valid</th>
                <th className="text-right">&gt; {limit} hr</th>
                <th className="text-right">Tanpa tgl</th>
                <th className="text-right">Lokasi</th>
              </tr>
            </thead>

            <tbody>
              {loading && <EmptyRow span={8}>Memuat stok...</EmptyRow>}

              {!loading && filtered.length === 0 && (
                <EmptyRow span={8}>Tidak ada data untuk filter ini.</EmptyRow>
              )}

              {!loading &&
                filtered.map((r) => {
                  const key = `${r.customer_id}|${r.sku}`;
                  const d = detail[key];
                  const desc = (r.sku_desc || '').replace(
                    `${r.sku}-`,
                    ''
                  );

                  return (
                    <Fragment key={key}>
                      <tr
                        onClick={() => void toggle(r)}
                        className={`cursor-pointer hover:bg-soft max-md:border-b-0 ${ROW} ${open === key ? 'bg-soft' : ''}`}
                      >
                        <td className="px-2 max-md:pr-1">
                          {/* Tombol: baris juga bisa dibuka dari keyboard; klik diteruskan ke baris */}
                          <button type="button" aria-expanded={open === key} className="flex min-h-tap items-center gap-1 text-left font-extrabold">
                            {r.sku}
                            <ChevronDown size={18} aria-hidden className={`flex-none text-mute ${open === key ? 'rotate-180' : ''}`} />
                          </button>
                          {typeMap.get(r.sku) && (
                            <span className="-mt-2 block pb-1.5 text-note text-mute max-md:hidden">
                              {typeMap.get(r.sku)}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-3 text-note text-mute max-md:hidden">{desc}</td>
                        <td className="px-2 py-3 text-note max-md:hidden">{r.customer_id}</td>
                        <td className="px-2 py-[11px] text-right max-md:px-1">
                          {nf(r.total_avail)}
                        </td>
                        <td className="px-2 py-[11px] text-right max-md:px-1 font-bold text-ok-ink">
                          {nf(r.eligible)}
                        </td>
                        <td
                          className={`px-2 py-[11px] text-right max-md:px-1 ${
                            r.expired > 0
                              ? 'font-bold text-bad-ink'
                              : 'text-mute'
                          }`}
                        >
                          {nf(r.expired)}
                        </td>
                        <td
                          className={`px-2 py-[11px] text-right max-md:px-1 ${
                            r.no_date > 0
                              ? 'font-bold'
                              : 'text-mute'
                          }`}
                        >
                          {nf(r.no_date)}
                        </td>
                        <td className="px-2 py-[11px] text-right max-md:px-1">
                          {r.locations}
                        </td>
                      </tr>

                      {/* HP: keterangan SKU di baris sendiri supaya kolom angka muat */}
                      <tr onClick={() => void toggle(r)} className={`cursor-pointer md:hidden ${ROW} ${open === key ? 'bg-soft' : ''}`}>
                        <td colSpan={6} className="px-2 pb-2 text-note text-mute">
                          {[typeMap.get(r.sku), desc, r.customer_id].filter(Boolean).join(' · ')}
                        </td>
                      </tr>

                      {/* SKU DETAIL */}
                      {open === key && (
                        <tr className="border-b border-line bg-soft">
                          <td colSpan={8} className="p-2 md:p-3">
                            {d === 'loading' || !d ? (
                              <span className="text-mute">
                                Memuat lokasi...
                              </span>
                            ) : (
                              <table className="w-full max-w-3xl text-note">
                                <thead>
                                  <tr className="border-b border-mute text-left text-mute [&_th]:p-1.5 [&_th]:font-semibold">
                                    <th>Lokasi</th>
                                    <th>Status</th>
                                    <th className="text-right">Qty</th>
                                    <th className="text-right">Box</th>
                                    <th>Tgl fumigasi</th>
                                    <th>Umur</th>
                                    <th>Zona</th>
                                  </tr>
                                </thead>

                                <tbody>
                                  {grouped(d).map((g, i) => {
                                    const st = statusOf(g.date);

                                    return (
                                      <tr
                                        key={i}
                                        className="border-b border-line [&_td]:p-1.5"
                                      >
                                        <td className="font-bold">
                                          {g.loc}
                                          {g.type === 'OFFLINE' && <Offline />}
                                        </td>
                                        <td>
                                          <FumStatus tone={st.tone} label={st.label} />
                                        </td>
                                        <td className="text-right">
                                          {nf(g.qty)}
                                        </td>
                                        <td className="text-right">
                                          {g.boxes}
                                        </td>
                                        <td className="whitespace-nowrap">
                                          {fmtDate(g.date)}
                                          {g.fromReg && <Archive />}
                                        </td>
                                        <td className="whitespace-nowrap">
                                          {st.age === null
                                            ? '-'
                                            : `${st.age} hr`}
                                        </td>
                                        <td>{g.zone}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}

                            <p className="mt-2 max-w-[70ch] text-note text-mute">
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

        <p className="mt-2 max-w-[80ch] text-note text-mute">
          Valid = stok tersedia dengan umur fumigasi ≤{' '}
          <strong>{limit} hari</strong> pada tanggal pengiriman di
          atas (umur = tgl pengiriman − tgl fumigasi). Stok yang
          sudah berstatus STAGE di WMS (tidak tersedia) tidak dihitung.
        </p>

        {/* ================================================
            SERIAL NUMBER LOOKUP
        ================================================= */}

        <section className="mt-6 border-t-[3px] border-ink pt-2">
          <h2 className="mb-2 text-lead font-extrabold">Cek satu Serial Number</h2>
          <label htmlFor="inv-sn" className={lbl}>
            Scan / ketik lalu Enter
          </label>

          <input
            id="inv-sn"
            type="text"
            value={sn}
            onChange={(e) => setSn(e.target.value)}
            onKeyDown={lookupSn}
            placeholder="31 karakter..."
            className={`${inp} max-w-xl font-mono placeholder:text-mute`}
          />

          {snRows && snRows.length > 0 && (
            <div className="mt-3 overflow-auto">
              <table className="w-full whitespace-nowrap text-note tabular-nums">
                <thead className={THEAD}>
                  <tr>
                    <th>SKU</th>
                    <th>Status</th>
                    <th>Lokasi</th>
                    <th>Tgl fumigasi</th>
                    <th>Umur</th>
                    <th>Qty</th>
                    <th>Customer</th>
                  </tr>
                </thead>

                <tbody>
                  {snRows.map((r) => {
                    const st = statusOf(r.fumigation_date_eff);

                    return (
                      <tr key={r.id} className={`${ROW} [&_td]:p-2`}>
                        <td className="font-bold">{r.sku}</td>
                        <td><FumStatus tone={st.tone} label={st.label} /></td>
                        <td>
                          {r.zone_id}
                          {r.inventory_type === 'OFFLINE' && <Offline />}
                        </td>
                        <td>
                          {fmtDate(r.fumigation_date_eff)}
                          {r.fum_from_registry && <Archive />}
                        </td>
                        <td>
                          {st.age === null ? '-' : `${st.age} hr`}
                        </td>
                        <td>
                          {r.qty_fm} (tersedia {r.qty_availed})
                        </td>
                        <td>{r.customer_id}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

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
