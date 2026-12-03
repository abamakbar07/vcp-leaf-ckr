/* eslint-disable @typescript-eslint/no-explicit-any */
// GET  /api/dock/plans?from=&to=  - plan dalam rentang + status kedatangan + kedatangan yang belum terhubung (±jendela)
// GET  /api/dock/plans?q=          - cari plan tanpa batas tanggal (no. kontainer / DN / vendor) untuk link manual
// POST /api/dock/plans  { plan } | { plans: [...] }  - tambah manual / import Excel (upsert per tanggal+kontainer+DN+trip)
import { NextResponse } from 'next/server';
import { addDays, wibDate } from '@/config/dockTimeslot';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { listPlans, listUnlinkedArrivals, searchPlans, upsertPlans } from '@/lib/dock/data';
import { asYmd, parsePlan, type PlanInput } from '@/lib/dock/validate';
import { errorResponse, readJson } from '@/lib/dock/api';

const MAX_RANGE_DAYS = 62;
const MAX_IMPORT_ROWS = 2000;

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const q = sp.get('q');
  // Pencarian plan dipakai juga oleh Security untuk link manual -> modul 'dock'; daftar planning lengkap -> 'dockPlan'
  const auth = await requireApiAuth(q !== null ? 'dock' : 'dockPlan');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    if (q !== null) return NextResponse.json({ plans: await searchPlans(q) });

    const today = wibDate();
    const from = asYmd(sp.get('from')) || addDays(today, -1);
    let to = asYmd(sp.get('to')) || addDays(today, 1);
    if (to < from) to = from;
    if (addDays(from, MAX_RANGE_DAYS) < to) to = addDays(from, MAX_RANGE_DAYS);

    const [plans, unlinked] = await Promise.all([listPlans(from, to), listUnlinkedArrivals(from, to)]);
    return NextResponse.json({ from, to, today, plans, unlinked });
  } catch (e) {
    return errorResponse(e, 'Gagal memuat planning.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('dockPlan');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await readJson(request);
  const raw: any[] = Array.isArray(body?.plans) ? body.plans : body?.plan ? [body.plan] : [];
  if (raw.length === 0) return NextResponse.json({ error: 'Tidak ada data plan.' }, { status: 400 });
  if (raw.length > MAX_IMPORT_ROWS) return NextResponse.json({ error: `Maksimal ${MAX_IMPORT_ROWS} baris per import.` }, { status: 400 });

  const valid: PlanInput[] = [];
  const errors: { row: number; error: string }[] = [];
  raw.forEach((r, i) => {
    const p = parsePlan(r);
    if (p.ok) valid.push(p.value); else errors.push({ row: Number(r?.__row) || i + 1, error: p.error });
  });
  // Semua-atau-tidak-sama-sekali supaya admin memperbaiki file dulu
  if (errors.length) return NextResponse.json({ error: `${errors.length} baris tidak valid.`, errors: errors.slice(0, 50) }, { status: 400 });

  try {
    const saved = await upsertPlans(valid, auth.user.id);
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: raw.length > 1 ? 'DOCK_PLAN_IMPORTED' : 'DOCK_PLAN_SAVED',
      details: { rows: saved, dates: Array.from(new Set(valid.map(v => v.plan_date))).slice(0, 31) },
    }).catch(() => undefined);
    return NextResponse.json({ saved });
  } catch (e) {
    return errorResponse(e, 'Gagal menyimpan planning.');
  }
}
