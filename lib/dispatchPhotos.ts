// lib/dispatchPhotos.ts - konstanta bersama (client + server) foto tambahan proses loading per armada.
// Migration: supabase/migrations/20261208_dispatch_photos_container.sql

export const DISPATCH_PHOTO_TABLE = 'vcp-op-dispatch_photos';

export type DispatchPhotoCategory = 'CONTAINER_BEFORE' | 'CONTAINER_AFTER' | 'SURAT_JALAN' | 'OTHER';

export const DISPATCH_PHOTO_CATEGORIES: { key: DispatchPhotoCategory; label: string }[] = [
  { key: 'CONTAINER_BEFORE', label: 'Kondisi Container (Sebelum Muat)' },
  { key: 'CONTAINER_AFTER', label: 'Kondisi Container (Setelah Muat)' },
  { key: 'SURAT_JALAN', label: 'Surat Jalan' },
  { key: 'OTHER', label: 'Evidence Lainnya' },
];

export const dispatchPhotoLabel = (c: string) => DISPATCH_PHOTO_CATEGORIES.find(x => x.key === c)?.label || c;

/** Folder foto di bucket staging-evidence (sama dengan sanitasi uploadPhoto() di lib/storage.ts) */
export const DISPATCH_EXTRA_FOLDER = (dispatchId: number) => `dispatch_extra_${dispatchId}`;

export interface DispatchPhoto {
  id: number; dispatch_id: number; category: DispatchPhotoCategory; note: string | null;
  url: string; uploaded_by: string | null; created_at: string;
}
