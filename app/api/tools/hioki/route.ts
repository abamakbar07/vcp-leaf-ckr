// /api/tools/hioki - data upload Hioki (.luw). Semua role yang login (modul 'hioki').
// GET    ?from=ISO&to=ISO&status=pending|all|collected  daftar file
// POST   { batch_id, batch_at, serial_device, original_name, storage_path, size_bytes, ... }  catat file setelah upload
// PATCH  { ids, collected }  tandai sudah / belum di-collect
// DELETE { ids }  hapus file dari storage + catatan
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { readJson } from '@/lib/dock/api';
import { actorName, hiokiError, listUploads, parseIds, registerUpload, removeUploads, setCollected } from '@/lib/tools/hiokiServer';

const isoParam = (v: string | null) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export async function GET(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  const status = ['pending', 'all', 'collected'].includes(sp.get('status') || '') ? (sp.get('status') as string) : 'pending';
  try {
    const rows = await listUploads({ from: isoParam(sp.get('from')), to: isoParam(sp.get('to')), status });
    return NextResponse.json({ rows });
  } catch (e) {
    return hiokiError(e, 'Gagal memuat data Hioki.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    await registerUpload(await readJson(request), actorName(auth.user));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hiokiError(e, 'Gagal mencatat file upload.');
  }
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const ids = parseIds(body?.ids);
    await setCollected(ids, body?.collected === true, actorName(auth.user));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return hiokiError(e, 'Gagal mengubah status collect.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('hioki');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const ids = parseIds((await readJson(request))?.ids);
    const removed = await removeUploads(ids);
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'HIOKI_FILES_DELETED', details: { count: removed, ids: ids.slice(0, 200) },
    }).catch(() => undefined);
    return NextResponse.json({ removed });
  } catch (e) {
    return hiokiError(e, 'Gagal menghapus file.');
  }
}
