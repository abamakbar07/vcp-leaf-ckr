// GET  /api/scanner/loading?rit=&po=A&po=B  box (scan staging) untuk RIT + daftar PO
// GET  /api/scanner/loading?loadedPo=PO     box yang sudah loaded untuk satu PO (halaman lama /loading)
// POST /api/scanner/loading { action: 'load', id, po, rit } | { action: 'unload', id } | { action: 'dispatched', po, rit }
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { loadBox, loadedByPo, loadingLogs, markOrderDispatched, reqId, reqRit, reqStr, ScannerError, unloadBox } from '@/lib/scannerData';

const MAX_PO = 500;

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const sp = new URL(request.url).searchParams;
  try {
    const loadedPo = sp.get('loadedPo');
    if (loadedPo !== null) return NextResponse.json({ logs: await loadedByPo(reqStr(loadedPo, 'PO')) });
    const pos = Array.from(new Set(sp.getAll('po').map(s => s.trim()).filter(Boolean)));
    if (pos.length > MAX_PO) throw new ScannerError(`Maksimal ${MAX_PO} PO per permintaan.`);
    return NextResponse.json({ logs: pos.length ? await loadingLogs(reqRit(sp.get('rit')), pos) : [] });
  } catch (e) {
    return handleApiError(e, 'Gagal memuat data loading.');
  }
}

export async function POST(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const body = await readJson(request);
    const by = auth.user.full_name || auth.user.user_id;
    if (body?.action === 'load') {
      // Halaman yang terbuka sejak sebelum update belum mengirim PO + RIT: jangan simpan tanpa cek truk
      if (!body.po || !body.rit) throw new ScannerError('Halaman scanner versi lama. Muat ulang halaman, lalu scan ulang box ini.', 409);
      return NextResponse.json({ box: await loadBox(reqId(body.id), reqStr(body.po, 'PO'), reqRit(body.rit), by) });
    }
    if (body?.action === 'unload') {
      const box = await unloadBox(reqId(body.id));
      await logAuditEvent({ actorUserId: auth.user.user_id, eventType: 'LOADING_UNDONE', details: box }).catch(() => undefined);
      return NextResponse.json({ box });
    }
    if (body?.action === 'dispatched') {
      await markOrderDispatched(reqStr(body.po, 'PO'), reqRit(body.rit));
      return NextResponse.json({ ok: true });
    }
    throw new ScannerError('Aksi tidak dikenal.');
  } catch (e) {
    return handleApiError(e, 'Gagal menyimpan status loading.');
  }
}
