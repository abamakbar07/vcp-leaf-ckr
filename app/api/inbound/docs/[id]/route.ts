// GET    /api/inbound/docs/:id                    - header + item SKU dokumen
// PATCH  /api/inbound/docs/:id { doc }            - edit header + SKU (semua ops)
// PATCH  /api/inbound/docs/:id { items }          - ganti SKU saja
// PATCH  /api/inbound/docs/:id { status }         - tutup / buka lagi
// DELETE /api/inbound/docs/:id                    - hapus dokumen + scan SN (Admin)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { parseId, readJson } from '@/lib/dock/api';
import { parseDocHeader, parseDocItems, type DocInput, type DocStatus } from '@/lib/inbound';
import { deleteDoc, getDoc, inboundErrorResponse, updateDoc } from '@/lib/inboundData';

export async function GET(_request: Request, ctx: RouteContext<'/api/inbound/docs/[id]'>) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    const res = await getDoc(id);
    if (!res) return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 });
    return NextResponse.json(res);
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal memuat dokumen.');
  }
}

export async function PATCH(request: Request, ctx: RouteContext<'/api/inbound/docs/[id]'>) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  const body = await readJson(request);

  const patch: { header?: Omit<DocInput, 'items'>; items?: DocInput['items']; status?: DocStatus } = {};
  if (body?.doc) {
    const h = parseDocHeader(body.doc);
    if (!h.ok) return NextResponse.json({ error: h.error }, { status: 400 });
    patch.header = h.value;
  }
  const itemsRaw = body?.doc?.items ?? body?.items;
  if (itemsRaw !== undefined) {
    const it = parseDocItems(itemsRaw);
    if (!it.ok) return NextResponse.json({ error: it.error }, { status: 400 });
    patch.items = it.value;
  }
  if (body?.status !== undefined) {
    if (body.status !== 'OPEN' && body.status !== 'CLOSED') return NextResponse.json({ error: 'Status tidak valid.' }, { status: 400 });
    patch.status = body.status;
  }
  if (!patch.header && !patch.items && !patch.status) return NextResponse.json({ error: 'Tidak ada perubahan.' }, { status: 400 });

  try {
    if (!(await updateDoc(id, patch, auth.user.full_name))) return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 });
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: patch.status && !patch.header && !patch.items ? 'INBOUND_DOC_STATUS' : 'INBOUND_DOC_UPDATED',
      details: { id, ...(patch.header || {}), skus: patch.items?.length, status: patch.status },
    }).catch(() => undefined);
    return NextResponse.json(await getDoc(id));
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal mengubah dokumen.');
  }
}

export async function DELETE(_request: Request, ctx: RouteContext<'/api/inbound/docs/[id]'>) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.status === 403 ? 'Hapus dokumen hanya untuk Admin.' : auth.error }, { status: auth.status });

  const id = parseId((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'ID tidak valid.' }, { status: 400 });
  try {
    const res = await deleteDoc(id);
    if (!res.deleted) return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 });
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'INBOUND_DOC_DELETED', details: { id, scans: res.scans } }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal menghapus dokumen.');
  }
}
