// lib/materialTrace.ts - tipe & helper (pure) untuk fitur Tracing Material di Admin Panel.
// Data diambil server di app/api/admin/trace/route.ts; file ini aman dipakai client maupun server.

export type TraceMode = 'serial' | 'sku';

/** Status fumigasi: sama dengan FumStatus di lib/inventory.ts (yang dipakai scanner/picking & export) */
export type TraceFumStatus = 'OK' | 'EXPIRED' | 'UNKNOWN' | 'NOT_IN_IB';

/** Posisi terakhir material berdasarkan hasil scan */
export type TraceStage = 'LOADED' | 'OUTBOUND' | 'PICKING' | 'INBOUND' | 'IB_ONLY';

export interface TraceInbound {
  asnId: number; doc: string; wh: string | null; docDate: string | null; status: string | null;
  scannedAt: string | null; scannedBy: string | null; exception: string | null; receivedAt: string | null;
}

export interface TracePicking {
  wh: string | null; orderDate: string | null; scannedAt: string | null; scannedBy: string | null;
  fumStatus: string | null; fumDate: string | null; agingDays: number | null;
}

export interface TraceOutbound {
  po: string; rit: string | null; arrivalDate: string | null; wh: string | null;
  scannedAt: string | null; scannedBy: string | null; bypassed: boolean; loadedAt: string | null; loaded: boolean;
  fumStatus: string | null; fumDate: string | null; agingDays: number | null;
  /** Hasil penimbangan box SFP (null = tidak ditimbang) */
  actualKg?: number | null; actualNetKg?: number | null; weighStatus?: string | null;
}

export interface TraceIb {
  warehouse: string | null; customer: string | null; location: string | null; zone: string | null; zoneGroup: string | null;
  fumDate: string | null; fromRegistry: boolean; qtyFm: number; qtyAvailed: number; inventoryType: string | null; quality: string | null;
}

export interface TraceFum { status: TraceFumStatus; date: string | null; ageDays: number | null }

export interface TraceItem {
  serial: string; sku: string | null; netKg: number | null;
  stage: TraceStage;
  /** Status fumigasi per hari ini terhadap IB terbaru */
  fum: TraceFum;
  inbound: TraceInbound[]; picking: TracePicking[]; outbound: TraceOutbound[]; ib: TraceIb[];
}

/** Picking manual (tanpa serial number): hanya bisa ditrace per SKU */
export interface TraceManual {
  wh: string | null; orderDate: string | null; sku: string; qtyCt: number;
  fumFlag: string | null; eligibleCt: number | null; updatedBy: string | null;
}

export interface TraceSkuSummary {
  sku: string; desc: string | null; ibRows: number; qtyFm: number; availed: number;
  eligible: number; expired: number; noDate: number; locations: string[];
  inboundBoxes: number; pickingBoxes: number; outboundBoxes: number; loadedBoxes: number; manualCt: number;
}

export interface TraceResult {
  mode: TraceMode; query: string[]; today: string; fumLimit: number;
  ib: { asOf: string | null; sourceFile: string | null };
  items: TraceItem[]; manual: TraceManual[]; skus: TraceSkuSummary[];
  notFound: string[]; truncated: boolean;
}

export const TRACE_MAX_SERIALS = 300;
export const TRACE_MAX_SKUS = 20;
export const TRACE_ROW_CAP = 3000; // per sumber data untuk mode SKU

/** Pisah input (spasi / koma / titik koma / baris baru), buang karakter aneh, unik, uppercase tidak dipaksa */
export function parseTraceQuery(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  raw.split(/[\s,;]+/).forEach(t => {
    const s = t.replace(/[^A-Za-z0-9_\-./]/g, '').trim();
    if (s && !seen.has(s.toUpperCase())) { seen.add(s.toUpperCase()); out.push(s); }
  });
  return out;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

/** Aturan sama dengan checkFumigation (lib/inventory.ts): umur > batas = EXPIRED */
export function fumOf(ibDate: string | null | undefined, inIb: boolean, refDate: string, limit: number): TraceFum {
  if (!inIb) return { status: 'NOT_IN_IB', date: null, ageDays: null };
  if (!ibDate) return { status: 'UNKNOWN', date: null, ageDays: null };
  const age = daysBetweenIso(ibDate, refDate);
  return { status: age > limit ? 'EXPIRED' : 'OK', date: ibDate, ageDays: age };
}

export function stageOf(it: Pick<TraceItem, 'inbound' | 'picking' | 'outbound'>): TraceStage {
  if (it.outbound.some(o => o.loaded)) return 'LOADED';
  if (it.outbound.length > 0) return 'OUTBOUND';
  if (it.picking.length > 0) return 'PICKING';
  if (it.inbound.length > 0) return 'INBOUND';
  return 'IB_ONLY';
}

export const STAGE_LABEL: Record<TraceStage, string> = {
  LOADED: 'Sudah masuk truk',
  OUTBOUND: 'Scan order (belum muat)',
  PICKING: 'Picking',
  INBOUND: 'Inbound (diterima)',
  IB_ONLY: 'Hanya di IB',
};

export const FUM_LABEL: Record<TraceFumStatus, string> = {
  OK: 'OK',
  EXPIRED: 'Lewat batas',
  UNKNOWN: 'Tanpa tgl fumigasi',
  NOT_IN_IB: 'Tidak ada di IB',
};
