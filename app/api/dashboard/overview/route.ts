// GET /api/dashboard/overview?date=YYYY-MM-DD - data Inbound + Loading Dock untuk dashboard multi-proses.
// Data outbound (order) tetap diambil langsung oleh dashboard (lib/dashboardData.ts).
import { NextResponse } from 'next/server';
import { wibDate } from '@/config/dockTimeslot';
import { requireApiAuth } from '@/lib/auth/session';
import { listArrivals, listPlans } from '@/lib/dock/data';
import { asYmd } from '@/lib/dock/validate';
import { listDocsForDate } from '@/lib/inboundData';
import type { DockPlanRow, DockVehicleRow, InboundDocRow, OpsOverview } from '@/lib/opsOverview';
import { logServerError } from '@/lib/apiError';

const msg = (e: unknown, fallback: string) => {
  logServerError(fallback, e);
  return fallback;
};

async function inbound(date: string): Promise<OpsOverview['inbound']> {
  try {
    const docs: InboundDocRow[] = (await listDocsForDate(date)).map(d => ({
      id: d.asn_id, wh: d.wh_id, asnNo: d.asn_no, date: d.asn_date, status: d.status,
      container: d.container_no, dn: d.dn_no, trip: d.trip_no,
      lines: Number(d.lines || 0), expected: Number(d.expected_qty || 0), scannedCt: Number(d.scanned_ct || 0),
      scannedBoxes: Number(d.scanned_boxes || 0), exceptionBoxes: Number(d.exception_boxes || 0), receivedBoxes: Number(d.received_boxes || 0),
      carryOver: d.carry_over, updatedAt: d.updated_at,
    }));
    return { docs, error: null };
  } catch (e) {
    return { docs: [], error: msg(e, 'Gagal memuat data inbound.') };
  }
}

async function dock(date: string): Promise<OpsOverview['dock']> {
  try {
    const [arrivals, plans] = await Promise.all([listArrivals(date), listPlans(date, date)]);
    const vehicles: DockVehicleRow[] = arrivals.map(a => ({
      id: a.id, queueNo: a.queue_no, date: a.arrival_date, registeredAt: a.registered_at,
      vendor: a.vendor_name, direction: a.direction, material: a.material,
      vehicle: a.vehicle_no, driver: a.driver_name, container: a.container_no, seal: a.seal_no, dn: a.dn_no, trip: a.trip_no,
      chamber: a.chamber, dock: a.dock_no, status: a.status,
      gateAt: a.gate_checked_at, dockedAt: a.docked_at, startAt: a.process_started_at, doneAt: a.process_done_at, departedAt: a.departed_at,
      totalKoli: a.total_koli ?? null,
      photoCount: a.photoCount, gateMissing: a.gateMissing.length,
      planned: !!a.plan, planSlot: a.plan?.slot_time ?? null,
      carryOver: a.arrival_date !== date,
    }));
    const planRows: DockPlanRow[] = plans.map(p => ({
      id: p.id, slot: p.slot_time, vendor: p.vendor_name, direction: p.direction, material: p.material,
      container: p.container_no, dn: p.dn_no, trip: p.trip_no, chamber: p.chamber,
      status: p.matchStatus, vehicle: p.arrival?.vehicle_no ?? null,
    }));
    return { vehicles, plans: planRows, error: null };
  } catch (e) {
    return { vehicles: [], plans: [], error: msg(e, 'Gagal memuat data loading dock.') };
  }
}

export async function GET(request: Request) {
  const auth = await requireApiAuth('dashboard');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const today = wibDate();
  const date = asYmd(new URL(request.url).searchParams.get('date')) || today;
  const [ib, dk] = await Promise.all([inbound(date), dock(date)]);
  const body: OpsOverview = { date, today, fetchedAt: new Date().toISOString(), inbound: ib, dock: dk };
  return NextResponse.json(body);
}
