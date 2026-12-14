// POST /api/uploads/evidence { scope: 'scanner', folder, prefix } | { scope: 'dock', arrivalId, category }
//   -> { signedUrl, publicUrl, serverNow, operator }  URL upload bertanda tangan ke bucket staging-evidence,
//      plus jam server (epoch ms) & nama user login untuk di-burn ke foto oleh browser.
// Browser mengompres foto lalu PUT langsung ke signedUrl; publicUrl dikirim ke API penyimpan (yang memvalidasi folder).
import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/session';
import { ApiError, handleApiError } from '@/lib/apiError';
import { readJson } from '@/lib/dock/api';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { evidenceFolder } from '@/lib/scannerData';

const BUCKET = 'staging-evidence';
const PREFIX_RE = /^[A-Za-z0-9_-]{1,40}$/;

export async function POST(request: Request) {
  const body = await readJson(request);
  const scope = body?.scope === 'dock' ? 'dock' : 'scanner';
  const auth = await requireApiAuth(scope === 'dock' ? 'dock' : 'operational');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    let path: string;
    if (scope === 'dock') {
      // Sama dengan pola yang diterima /api/dock/arrivals/:id/photos: dock/<arrivalId>/<KATEGORI>_<epoch ms>.jpg
      const id = Number(body?.arrivalId);
      if (!Number.isInteger(id) || id <= 0) throw new ApiError('ID kedatangan tidak valid.');
      const cat = String(body?.category || '').replace(/[^A-Z0-9_]/gi, '_');
      if (!PREFIX_RE.test(cat)) throw new ApiError('Kategori foto tidak valid.');
      path = `dock/${id}/${cat}_${Date.now()}.jpg`;
    } else {
      // Folder disanitasi (tanpa '/') jadi tidak bisa menulis ke dock/<id>/; API penyimpan memvalidasi folder-nya lagi.
      const folder = evidenceFolder(String(body?.folder || ''));
      const prefix = evidenceFolder(String(body?.prefix || ''));
      if (!folder || folder.length > 120 || !PREFIX_RE.test(prefix)) throw new ApiError('Folder / nama foto tidak valid.');
      path = `${folder}/${prefix}_${Date.now()}.jpg`;
    }
    const store = supabaseAdmin.storage.from(BUCKET);
    const { data, error } = await store.createSignedUploadUrl(path);
    if (error || !data) throw error || new Error('createSignedUploadUrl gagal');
    return NextResponse.json({
      signedUrl: data.signedUrl, publicUrl: store.getPublicUrl(path).data.publicUrl,
      serverNow: Date.now(), operator: auth.user.full_name,
    });
  } catch (e) {
    return handleApiError(e, 'Gagal menyiapkan upload foto.');
  }
}
