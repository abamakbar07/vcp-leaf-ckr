/* eslint-disable @typescript-eslint/no-explicit-any */
// GET   /api/dock/arrivals/:id - detail kedatangan + foto + saran plan
// PATCH /api/dock/arrivals/:id - lengkapi / edit data (registrasi, kontainer/seal/DN/trip/chamber/dock, total koli), link plan, ubah status (action)
//   Edit data pada kedatangan yang sudah BERANGKAT hanya Admin (koreksi); kedatangan BATAL tidak bisa diedit.
import { NextResponse } from 'next/server';
import { DOCK_ACTIONS, parseKoli, type DockAction } from '@/config/dockTimeslot';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { canAccessModule } from '@/lib/auth/rbac';
import { getArrivalDetail, getArrivalRow, updateArrival, type ArrivalPatch } from '@/lib/dock/data';
import {
  asChamber, asDirection, asMaterial, asTrip, normPhone, normRef, normSpaces, normVehicle, str,
} from '@/lib/dock/validate';
import { errorResponse, parseId, readJson } from '@/lib/dock/api';
import { checkContainer } from '@/lib/dock/containerNo';

export async function GET(_request: Request, ctx: RouteContext<'/api/dock/arrivals/[id]'>) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    const arrival = await getArrivalDetail(id);
    if (!arrival) return NextResponse.json({ error: 'Data kedatangan tidak ditemukan.' }, { status: 404 });
    return NextResponse.json({ arrival });
  } catch (e) {
    return errorResponse(e, 'Gagal memuat detail kedatangan.');
  }
}

type Parsed = { ok: true; patch: ArrivalPatch } | { ok: false; error: string };

function parsePatch(body: any): Parsed {
  const patch: ArrivalPatch = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  if (has('container_no')) {
    // Format ISO 6346 wajib; cek digit tidak cocok boleh disimpan staf kalau sudah dicek fisik (container_force)
    const c = checkContainer(body.container_no);
    if (c.ok) patch.container_no = c.value;
    else if (c.code === 'check' && body.container_force === true) patch.container_no = c.value;
    else return { ok: false, error: c.error };
  }
  if (has('seal_no')) { const v = normRef(body.seal_no); if (v.length > 30) return { ok: false, error: 'No. seal terlalu panjang.' }; patch.seal_no = v || null; }
  if (has('dn_no')) { const v = normRef(body.dn_no); if (v.length > 40) return { ok: false, error: 'No. DN terlalu panjang.' }; patch.dn_no = v || null; }
  if (has('trip_no')) {
    if (str(body.trip_no) === '') patch.trip_no = null;
    else { const v = asTrip(body.trip_no); if (!v) return { ok: false, error: 'Trip ke- harus angka ≥ 1.' }; patch.trip_no = v; }
  }
  if (has('chamber')) {
    if (str(body.chamber) === '') patch.chamber = null;
    else { const v = asChamber(body.chamber); if (!v) return { ok: false, error: 'Chamber tidak dikenal.' }; patch.chamber = v; }
  }
  if (has('dock_no')) patch.dock_no = normSpaces(body.dock_no).slice(0, 10) || null;
  if (has('vendor_name')) { const v = normSpaces(body.vendor_name); if (v.length < 2 || v.length > 100) return { ok: false, error: 'Nama vendor tidak valid.' }; patch.vendor_name = v; }
  if (has('vehicle_no')) { const v = normVehicle(body.vehicle_no); const n = v.replace(/\s/g, '').length; if (n < 3 || n > 12) return { ok: false, error: 'No. kendaraan tidak valid (contoh: B 1234 XYZ).' }; patch.vehicle_no = v; }
  if (has('driver_name')) { const v = normSpaces(body.driver_name); if (v.length < 2 || v.length > 60) return { ok: false, error: 'Nama driver tidak valid.' }; patch.driver_name = v; }
  if (has('driver_phone')) { const v = normPhone(body.driver_phone); if (!v) return { ok: false, error: 'No. HP tidak valid.' }; patch.driver_phone = v; }
  if (has('direction')) { const v = asDirection(body.direction); if (!v) return { ok: false, error: 'Kegiatan tidak valid.' }; patch.direction = v; }
  if (has('material')) { const v = asMaterial(body.material); if (!v) return { ok: false, error: 'Jenis tidak valid.' }; patch.material = v; }
  if (has('total_koli')) {
    const v = parseKoli(body.total_koli);
    if (v === undefined) return { ok: false, error: 'Total koli harus angka bulat 0 - 100.000.' };
    patch.total_koli = v;
  }
  if (has('plan_id')) {
    if (body.plan_id === null || str(body.plan_id) === '') patch.plan_id = null;
    else { const v = parseId(str(body.plan_id)); if (!v) return { ok: false, error: 'Plan tidak valid.' }; patch.plan_id = v; }
  }
  return { ok: true, patch };
}

export async function PATCH(request: Request, ctx: RouteContext<'/api/dock/arrivals/[id]'>) {
  const auth = await requireApiAuth('dock');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Body JSON tidak valid.' }, { status: 400 });

  const parsed = parsePatch(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const action = body.action ? String(body.action) : null;
  if (action && !(action in DOCK_ACTIONS)) return NextResponse.json({ error: 'Aksi tidak dikenal.' }, { status: 400 });
  // Membatalkan kedatangan hanya untuk Admin
  if (action === 'cancel' && !canAccessModule(auth.user.role, 'dockPlan')) {
    return NextResponse.json({ error: 'Hanya Admin yang bisa membatalkan kedatangan.' }, { status: 403 });
  }

  // Field data (selain total koli & link plan) -> cek status untuk aturan edit setelah selesai
  const dataKeys = (Object.keys(parsed.patch) as (keyof ArrivalPatch)[]).filter(k => k !== 'total_koli' && k !== 'plan_id');
  let changes: Record<string, { from: unknown; to: unknown }> | undefined;
  if (dataKeys.length) {
    const current = await getArrivalRow(id).catch(() => null);
    if (!current) return NextResponse.json({ error: 'Data kedatangan tidak ditemukan.' }, { status: 404 });
    if (current.status === 'CANCELLED') return NextResponse.json({ error: 'Kedatangan yang dibatalkan tidak bisa diedit.' }, { status: 409 });
    if (current.status === 'DEPARTED' && !canAccessModule(auth.user.role, 'dockPlan')) {
      return NextResponse.json({ error: 'Kedatangan sudah berangkat. Koreksi data hanya bisa oleh Admin.' }, { status: 403 });
    }
    // Catat nilai lama -> baru untuk audit
    changes = {};
    for (const k of dataKeys) {
      const before = (current as any)[k] ?? null, after = parsed.patch[k] ?? null;
      if (before !== after) changes[k] = { from: before, to: after };
    }
  }

  try {
    await updateArrival(id, parsed.patch, action as DockAction | null, auth.user.full_name || auth.user.user_id);
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: action ? `DOCK_${action.toUpperCase()}` : 'DOCK_ARRIVAL_UPDATED',
      details: { arrivalId: id, ...parsed.patch, ...(changes && Object.keys(changes).length ? { changes } : {}) },
    }).catch(() => undefined);
    return NextResponse.json({ arrival: await getArrivalDetail(id) });
  } catch (e) {
    return errorResponse(e, 'Gagal menyimpan data kedatangan.');
  }
}
