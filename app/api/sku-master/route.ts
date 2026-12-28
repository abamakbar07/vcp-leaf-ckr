// GET   /api/sku-master  -> { rows, hasTypeColumn }       (Admin, Scanner, Dashboard, Inbound, Inventory)
// POST  /api/sku-master { rows }  upsert massal          (Admin)
// POST  /api/sku-master { sku }   tambah satu SKU, 409 kalau sudah ada (Admin)
// PATCH /api/sku-master { lot_code, std_net_weight_kg? , material_type? }  ubah satu SKU (Admin)
import { NextResponse } from 'next/server';
import { logAuditEvent, REFERENCE_READ_MODULES, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { insertSku, loadSkuMasterRows, updateSku, upsertSkus } from '@/lib/skuData';

export async function GET() {
  const auth = await requireApiAuth(REFERENCE_READ_MODULES);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json(await loadSkuMasterRows());
  } catch (e) {
    return handleApiError(e, 'Gagal memuat SKU Master.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    if (body?.sku) {
      const lot = await insertSku(body.sku);
      await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'SKU_MASTER_ADDED', details: { lot_code: lot } }).catch(() => undefined);
      return NextResponse.json({ saved: 1 });
    }
    const saved = await upsertSkus(body?.rows);
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'SKU_MASTER_UPSERT', details: { count: saved } }).catch(() => undefined);
    return NextResponse.json({ saved });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan SKU Master.');
  }
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    await updateSku(body);
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'SKU_MASTER_UPDATED', details: { lot_code: body?.lot_code } }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan SKU.');
  }
}
