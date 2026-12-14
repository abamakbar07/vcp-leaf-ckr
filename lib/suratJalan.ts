/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/suratJalan.ts - data & logika Surat Jalan (satu PO + ETA/RIT = satu surat jalan)
import { api } from './apiClient';
import { whOf } from './db';
import { qtyCt, DEFAULT_STD_NET } from './sku';
import type { SjDn } from './tools/orderDn';

export interface SjOrder {
  key: string; po: string; rit: string; wh: string; date: string; blend: string; dispatchId: number | null;
}

export interface SjLine {
  id: number; sku: string; type: string; caseNo: string; pmRun: string; netKg: number; qty: number; loaded: boolean; sn: string;
}

export interface SjDispatch { vehicle: string; ritNumber: string }

export const sjKey = (po: string, rit: string) => `${po}|${rit}`;

export async function fetchSjOrders(date: string): Promise<SjOrder[]> {
  const { orders: rows } = await api<{ orders: any[] }>(`/api/surat-jalan/orders?date=${encodeURIComponent(date)}`);
  return rows.map(o => ({
    key: sjKey(o.po_number, o.arrival_time), po: o.po_number, rit: o.arrival_time || '-', wh: whOf(o),
    date: o.arrival_date, blend: o.blend_code || '', dispatchId: o.dispatch_id || null,
  }));
}

// Semua box hasil scan Monitoring untuk satu PO + RIT. Qty = net scan / net standar SKU Master.
export async function fetchSjLines(order: SjOrder, weights: Map<string, number>, types: Map<string, string>): Promise<SjLine[]> {
  const q = new URLSearchParams({ po: order.po, rit: order.rit });
  const { lines: rows } = await api<{ lines: any[] }>(`/api/surat-jalan/lines?${q}`);
  return rows.map(r => {
    const netKg = Number(r.net_weight_kg) || 0;
    return {
      id: r.id, sn: r.serial_number, sku: r.lot_code, type: types.get(r.lot_code) || '',
      caseNo: String(r.case_number ?? ''), pmRun: String(r.pmi_run_no ?? ''),
      netKg, qty: qtyCt(netKg, weights.get(r.lot_code) || DEFAULT_STD_NET), loaded: !!r.is_loaded,
    };
  });
}

export async function fetchSjDispatch(order: SjOrder): Promise<SjDispatch | null> {
  if (!order.dispatchId) return null;
  const { dispatch: data } = await api<{ dispatch: { vehicle_number: string | null; rit_number: string | null } | null }>(`/api/surat-jalan/dispatch?id=${order.dispatchId}`)
    .catch(() => ({ dispatch: null })); // data armada opsional: surat jalan tetap bisa dibuat
  return data ? { vehicle: data.vehicle_number || '', ritNumber: data.rit_number || '' } : null;
}

// DN dari email order (tool Order Email) untuk PO di tanggal order; DN dengan ETA = RIT ditandai match
export async function fetchSjDns(order: SjOrder): Promise<SjDn[]> {
  const q = new URLSearchParams({ date: order.date, po: order.po, rit: order.rit === '-' ? '' : order.rit });
  const { dns } = await api<{ dns: SjDn[] }>(`/api/surat-jalan/dn?${q}`);
  return dns;
}

// URL PDF DN bertanda tangan (berlaku 10 menit)
export async function fetchDnUrls(dns: string[]): Promise<{ dn: string; name: string; url: string | null }[]> {
  if (!dns.length) return [];
  const { files } = await api<{ files: { dn: string; name: string; url: string | null }[] }>('/api/surat-jalan/dn-urls', { method: 'POST', json: { dns } });
  return files;
}

export type SjSort = 'scan' | 'sku';

export function sortSjLines(lines: SjLine[], sort: SjSort): SjLine[] {
  if (sort === 'scan') return lines; // urutan scan (id naik) seperti contoh
  return [...lines].sort((a, b) =>
    a.sku.localeCompare(b.sku) || (parseInt(a.caseNo, 10) || 0) - (parseInt(b.caseNo, 10) || 0) || a.id - b.id);
}

export function sjTotals(lines: SjLine[]) {
  return {
    boxes: lines.length,
    kg: +lines.reduce((s, l) => s + l.netKg, 0).toFixed(2),
    qty: +lines.reduce((s, l) => s + l.qty, 0).toFixed(2),
  };
}

// "15:00:00" -> "15:00" (24 jam); nilai lain dikembalikan apa adanya
export function fmtHm(time: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(time || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : time;
}

// 2026-11-20 -> "20 November 2026"
const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export function fmtLongDateId(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${+m[3]} ${MONTHS_ID[+m[2] - 1]} ${m[1]}`;
}

export const fmtKg = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
