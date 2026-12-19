// lib/opsOverview.ts - tipe & ringkasan dashboard multi-proses (Inbound + Loading Dock) untuk satu tanggal referensi.
// Pure: dipakai client (dashboard) dan server (/api/dashboard/overview).
import type { Chamber, Direction, DockStatus, Material } from '@/config/dockTimeslot';
import type { DocStatus } from './inbound';

/** Satu dokumen inbound (Container + DN) untuk dashboard */
export interface InboundDocRow {
  id: number; wh: string; asnNo: string; date: string; status: DocStatus;
  container: string | null; dn: string | null; trip: number | null;
  lines: number; expected: number; scannedCt: number; scannedBoxes: number; exceptionBoxes: number; receivedBoxes: number;
  /** dokumen tanggal sebelumnya yang masih OPEN (ikut tampil supaya tidak terlupa) */
  carryOver: boolean;
  updatedAt: string | null;
}

/** Satu kendaraan teregistrasi di Loading Dock (tanpa no. HP / token driver) */
export interface DockVehicleRow {
  id: number; queueNo: string; date: string; registeredAt: string;
  vendor: string; direction: Direction; material: Material;
  vehicle: string; driver: string; container: string | null; seal: string | null; dn: string | null; trip: number | null;
  chamber: Chamber | null; dock: string | null; status: DockStatus;
  gateAt: string | null; dockedAt: string | null; startAt: string | null; doneAt: string | null; departedAt: string | null;
  /** total koli bongkar/muat (null = belum diisi) */
  totalKoli: number | null;
  photoCount: number; gateMissing: number;
  planned: boolean; planSlot: string | null;
  /** kedatangan tanggal sebelumnya yang belum selesai */
  carryOver: boolean;
}

export interface DockPlanRow {
  id: number; slot: string | null; vendor: string; direction: Direction; material: Material;
  container: string; dn: string; trip: number | null; chamber: Chamber | null;
  status: 'ARRIVED' | 'PENDING' | 'NO_SHOW'; vehicle: string | null;
}

export interface OpsOverview {
  date: string; today: string; fetchedAt: string;
  inbound: { docs: InboundDocRow[]; error: string | null };
  dock: { vehicles: DockVehicleRow[]; plans: DockPlanRow[]; error: string | null };
}

// ---------------------------------------------------------------------------------------------------
// Ringkasan (dihitung di client supaya filter WH / arah bisa langsung dipakai)
// ---------------------------------------------------------------------------------------------------
const r2 = (n: number) => +Number(n).toFixed(2);

export interface InboundSummary {
  docs: number; open: number; closed: number; carryOver: number;
  expected: number; scannedCt: number; scannedBoxes: number; exceptionBoxes: number; receivedBoxes: number;
  /** dokumen yang scan-nya sudah memenuhi qty dokumen */
  complete: number;
}

export function inboundDocDone(d: InboundDocRow): boolean {
  return d.expected > 0 && d.scannedCt >= d.expected - 0.05;
}

export function summarizeInbound(docs: InboundDocRow[]): InboundSummary {
  return {
    docs: docs.length,
    open: docs.filter(d => d.status === 'OPEN').length,
    closed: docs.filter(d => d.status === 'CLOSED').length,
    carryOver: docs.filter(d => d.carryOver).length,
    expected: r2(docs.reduce((s, d) => s + d.expected, 0)),
    scannedCt: r2(docs.reduce((s, d) => s + d.scannedCt, 0)),
    scannedBoxes: docs.reduce((s, d) => s + d.scannedBoxes, 0),
    exceptionBoxes: docs.reduce((s, d) => s + d.exceptionBoxes, 0),
    receivedBoxes: docs.reduce((s, d) => s + d.receivedBoxes, 0),
    complete: docs.filter(inboundDocDone).length,
  };
}

export interface DockSummary {
  total: number; loading: number; unloading: number;
  byStatus: Record<DockStatus, number>;
  /** di area (sudah registrasi, belum keluar / batal) */
  onSite: number;
  plans: number; planArrived: number; planPending: number; planNoShow: number;
  gateIncomplete: number;
  /** jumlah total koli yang sudah diisi + kendaraan selesai yang belum mengisi */
  totalKoli: number; koliMissing: number;
}

export function summarizeDock(vehicles: DockVehicleRow[], plans: DockPlanRow[]): DockSummary {
  const byStatus = { REGISTERED: 0, GATE_CHECKED: 0, AT_DOCK: 0, IN_PROCESS: 0, DONE: 0, DEPARTED: 0, CANCELLED: 0 } as Record<DockStatus, number>;
  vehicles.forEach(v => { byStatus[v.status] += 1; });
  const active = vehicles.filter(v => v.status !== 'CANCELLED');
  return {
    total: active.length,
    loading: active.filter(v => v.direction === 'LOADING').length,
    unloading: active.filter(v => v.direction === 'UNLOADING').length,
    byStatus,
    onSite: active.filter(v => v.status !== 'DEPARTED').length,
    plans: plans.length,
    planArrived: plans.filter(p => p.status === 'ARRIVED').length,
    planPending: plans.filter(p => p.status === 'PENDING').length,
    planNoShow: plans.filter(p => p.status === 'NO_SHOW').length,
    gateIncomplete: active.filter(v => v.gateMissing > 0 && v.status !== 'DEPARTED').length,
    totalKoli: active.reduce((n, v) => n + (v.totalKoli ?? 0), 0),
    koliMissing: active.filter(v => (v.status === 'DONE' || v.status === 'DEPARTED') && v.totalKoli === null).length,
  };
}

/** Lama (menit) antara dua waktu ISO; null kalau salah satunya kosong */
export function minutesBetween(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const m = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
  return Number.isFinite(m) && m >= 0 ? m : null;
}

export function fmtDuration(min: number | null): string {
  if (min === null) return '-';
  if (min < 60) return `${min} mnt`;
  return `${Math.floor(min / 60)} j ${min % 60} m`;
}
