// lib/storage.ts - upload foto evidence dari browser. Server (POST /api/uploads/evidence) yang menentukan path
// dan memberi signed upload URL; browser mengompres foto lalu PUT langsung ke Supabase Storage (tanpa anon key).
import { api } from './apiClient';

// Kompres foto: max lebar 1024px, JPEG kualitas 0.75 (sama seperti versi statis)
export function compressImage(file: File, maxWidth = 1024, quality = 0.75): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas tidak tersedia'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal kompres foto'))),
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Foto tidak bisa dibaca'));
    };
    img.src = url;
  });
}

type SignedEvidence = { signedUrl: string; publicUrl: string };

async function putSigned(target: Record<string, unknown>, blob: Blob): Promise<string> {
  const { signedUrl, publicUrl } = await api<SignedEvidence>('/api/uploads/evidence', { method: 'POST', json: target });
  // Format sama dengan supabase-js uploadToSignedUrl: FormData (cacheControl + file dengan key '')
  const form = new FormData();
  form.append('cacheControl', '3600');
  form.append('', blob, 'photo.jpg');
  const res = await fetch(signedUrl, { method: 'PUT', body: form });
  if (!res.ok) throw new Error(`Upload foto gagal (${res.status}).`);
  return publicUrl;
}

// Upload ke bucket staging-evidence (folder/prefix disanitasi server), return public URL
export async function uploadPhoto(
  file: File | null | undefined,
  folder: string,
  prefix: string
): Promise<string | null> {
  if (!file) return null;
  const blob = await compressImage(file);
  return putSigned({ scope: 'scanner', folder, prefix }, blob);
}

// Foto Timeslot Loading Dock: staging-evidence/dock/<arrivalId>/<KATEGORI>_<epoch ms>.jpg
// (folder bertingkat; API /api/dock/arrivals/:id/photos hanya menerima URL dengan pola ini)
export async function uploadDockPhoto(file: File, arrivalId: number, category: string): Promise<string> {
  const blob = await compressImage(file, 1280, 0.75);
  return putSigned({ scope: 'dock', arrivalId, category }, blob);
}
