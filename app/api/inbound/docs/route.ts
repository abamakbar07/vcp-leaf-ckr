/* eslint-disable @typescript-eslint/no-explicit-any */
// GET  /api/inbound/docs?q=&status=OPEN|CLOSED|ALL&limit=  - daftar dokumen inbound + progress scan
// POST /api/inbound/docs { doc }                            - input manual dari dokumen driver (semua ops)
// POST /api/inbound/docs { docs, dryRun?, source_file? }    - upload Excel banyak dokumen (Admin). dryRun = preview BARU/REVISI
import { NextResponse } from 'next/server';
import { logAuditEvent, requireApiAuth } from '@/lib/auth/session';
import { readJson } from '@/lib/dock/api';
import { docKey, docLabel, MAX_IMPORT_DOCS, MAX_IMPORT_ROWS, parseDocInput, type DocInput } from '@/lib/inbound';
import { existingByKeys, inboundErrorResponse, listDocs, saveDocs } from '@/lib/inboundData';

export async function GET(request: Request) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sp = new URL(request.url).searchParams;
  const s = (sp.get('status') || 'OPEN').toUpperCase();
  const status = s === 'CLOSED' || s === 'ALL' ? s : 'OPEN';
  try {
    const docs = await listDocs({ q: sp.get('q') || '', status, limit: Number(sp.get('limit')) || 100 });
    return NextResponse.json({ docs });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal memuat daftar dokumen.');
  }
}

export async function POST(request: Request) {
  const body = await readJson(request);
  if (Array.isArray(body?.docs)) return importDocs(body);
  if (body?.doc) return createDoc(body.doc);
  return NextResponse.json({ error: 'Tidak ada data dokumen.' }, { status: 400 });
}

// ---- input manual ----
async function createDoc(raw: any) {
  const auth = await requireApiAuth('operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const p = parseDocInput(raw);
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  const doc = p.value;
  const key = docKey(doc.container_no, doc.dn_no);

  try {
    const existing = (await existingByKeys([{ wh_id: doc.wh_id, asn_no: key }])).get(`${doc.wh_id}|${key}`);
    if (existing) {
      return NextResponse.json({
        error: `Dokumen ${docLabel(existing)} (${existing.wh_id}) sudah ada. Buka dokumen itu untuk scan atau edit SKU.`,
        existingId: existing.asn_id,
      }, { status: 409 });
    }
    const [saved] = await saveDocs([doc], auth.user.full_name, 'MANUAL');
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'INBOUND_DOC_SAVED',
      details: { id: saved?.id, wh_id: doc.wh_id, container_no: doc.container_no, dn_no: doc.dn_no, trip_no: doc.trip_no, skus: doc.items.length },
    }).catch(() => undefined);
    return NextResponse.json({ id: saved?.id });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal menyimpan dokumen.');
  }
}

// ---- upload Excel (Admin) ----
async function importDocs(body: any) {
  const auth = await requireApiAuth('admin');
  if (!auth.ok) return NextResponse.json({ error: auth.status === 403 ? 'Upload Excel hanya untuk Admin.' : auth.error }, { status: auth.status });

  const raw: any[] = body.docs;
  if (raw.length === 0) return NextResponse.json({ error: 'Tidak ada dokumen di file.' }, { status: 400 });
  if (raw.length > MAX_IMPORT_DOCS) return NextResponse.json({ error: `Maksimal ${MAX_IMPORT_DOCS} dokumen per upload.` }, { status: 400 });
  const totalRows = raw.reduce((s, d) => s + (Array.isArray(d?.items) ? d.items.length : 0), 0);
  if (totalRows > MAX_IMPORT_ROWS) return NextResponse.json({ error: `Maksimal ${MAX_IMPORT_ROWS} baris SKU per upload.` }, { status: 400 });

  const valid: DocInput[] = [];
  const errors: { row: number; error: string }[] = [];
  const seen = new Set<string>();
  raw.forEach((r, i) => {
    const row = Number(Array.isArray(r?.rows) ? r.rows[0] : 0) || i + 1;
    const p = parseDocInput(r);
    if (!p.ok) { errors.push({ row, error: p.error }); return; }
    const k = `${p.value.wh_id}|${docKey(p.value.container_no, p.value.dn_no)}`;
    if (seen.has(k)) { errors.push({ row, error: 'Container + DN dobel di file.' }); return; }
    seen.add(k);
    valid.push(p.value);
  });
  // Semua-atau-tidak-sama-sekali supaya admin memperbaiki file dulu
  if (errors.length) return NextResponse.json({ error: `${errors.length} dokumen tidak valid.`, errors: errors.slice(0, 50) }, { status: 400 });

  try {
    const existing = await existingByKeys(valid.map(d => ({ wh_id: d.wh_id, asn_no: docKey(d.container_no, d.dn_no) })));
    if (body.dryRun) {
      return NextResponse.json({
        preview: valid.map(d => {
          const ex = existing.get(`${d.wh_id}|${docKey(d.container_no, d.dn_no)}`);
          return {
            wh_id: d.wh_id, container_no: d.container_no, dn_no: d.dn_no, trip_no: d.trip_no, doc_date: d.doc_date,
            skus: d.items.length, boxes: +d.items.reduce((s, it) => s + it.expected_qty, 0).toFixed(2),
            status: ex ? 'REVISI' : 'BARU', existing_id: ex?.asn_id ?? null, scanned_boxes: ex?.scanned_boxes ?? 0,
            closed: ex?.status === 'CLOSED',
          };
        }),
      });
    }
    const sourceFile = typeof body.source_file === 'string' ? body.source_file.slice(0, 200) : '';
    const saved = await saveDocs(valid, auth.user.full_name, 'UPLOAD', sourceFile);
    const created = saved.filter(s => s.created).length;
    await logAuditEvent({
      actorUserId: auth.user.user_id, eventType: 'INBOUND_DOCS_IMPORTED',
      details: { file: sourceFile, docs: saved.length, created, revised: saved.length - created },
    }).catch(() => undefined);
    return NextResponse.json({ saved: saved.length, created, revised: saved.length - created, ids: saved.map(s => s.id) });
  } catch (e) {
    return inboundErrorResponse(e, 'Gagal import dokumen.');
  }
}
