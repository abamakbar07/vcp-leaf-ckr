// lib/storage.ts - upload foto evidence dari browser. Server (POST /api/uploads/evidence) yang menentukan path,
// memberi signed upload URL + jam server + nama operator; browser mengompres foto + burn timestamp
// (lib/photoStamp.ts) lalu PUT langsung ke Supabase Storage (tanpa anon key, tanpa CPU server).
import { api } from './apiClient';
import { noteServerTime, stampEvidencePhoto } from './photoStamp';

type SignedEvidence = { signedUrl: string; publicUrl: string; serverNow?: number; operator?: string };

async function uploadStamped(target: Record<string, unknown>, file: Blob, context?: string): Promise<string> {
  // Minta URL dulu supaya jam server & nama operator sudah ada saat foto di-stamp
  const { signedUrl, publicUrl, serverNow, operator } = await api<SignedEvidence>('/api/uploads/evidence', { method: 'POST', json: target });
  noteServerTime(serverNow);
  const blob = await stampEvidencePhoto(file, { context, operator });
  // Format sama dengan supabase-js uploadToSignedUrl: FormData (cacheControl + file dengan key '')
  const form = new FormData();
  form.append('cacheControl', '3600');
  form.append('', blob, 'photo.jpg');
  const res = await fetch(signedUrl, { method: 'PUT', body: form });
  if (!res.ok) throw new Error(`Upload foto gagal (${res.status}).`);
  return publicUrl;
}

// Upload ke bucket staging-evidence (folder/prefix disanitasi server), return public URL.
// context = teks konteks yang di-burn ke foto (PO/ETA/jenis foto).
export async function uploadPhoto(
  file: File | null | undefined,
  folder: string,
  prefix: string,
  context?: string
): Promise<string | null> {
  if (!file) return null;
  return uploadStamped({ scope: 'scanner', folder, prefix }, file, context);
}

// Foto Timeslot Loading Dock: staging-evidence/dock/<arrivalId>/<KATEGORI>_<epoch ms>.jpg
// (folder bertingkat; API /api/dock/arrivals/:id/photos hanya menerima URL dengan pola ini)
export async function uploadDockPhoto(file: File, arrivalId: number, category: string, context?: string): Promise<string> {
  return uploadStamped({ scope: 'dock', arrivalId, category }, file, context);
}
