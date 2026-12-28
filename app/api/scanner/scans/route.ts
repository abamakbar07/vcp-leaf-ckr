// GET    /api/scanner/scans?po=&rit=  log scan staging satu PO + RIT
// POST   /api/scanner/scans { po, rit, scan, is_bypassed, fum, hold?, confirmed? } -> { saved, usage, sqlMissing, lotNetKg }  simpan 1 scan (scanned_by dari sesi)
//        lotNetKg = total net LOT di PO + RIT ini termasuk box ini. 409 = duplikat / LOT tidak ada / melebihi target LOT
//        saved=false: SN sudah di-scan di PO lain (usage) atau hold=true; operator konfirmasi lalu kirim ulang dengan confirmed=true
// DELETE /api/scanner/scans?id=       hapus 1 scan (dicatat di audit log)
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { deleteScan, insertScan, listScans, reqId, reqRit, reqStr } from '@/lib/scannerData';

const actor = (u: { full_name: string; user_id: string }) => u.full_name || u.user_id;

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    return NextResponse.json({ logs: await listScans(reqStr(sp.get('po'), 'PO'), reqRit(sp.get('rit'))) });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat log scan.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json(await insertScan(await readJson(request), actor(auth.user)));
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan scan.');
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const row = await deleteScan(reqId(new URL(request.url).searchParams.get('id')));
    await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'SCAN_DELETED', details: row }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleApiError(e, 'Gagal menghapus scan.');
  }
}
