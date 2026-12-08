// lib/preloadMonitoring.ts - konstanta bersama (client + server) untuk monitoring kain mori sebelum loading.
// Migration: supabase/migrations/20261208_preload_monitoring.sql

export const PRELOAD_TABLE = 'vcp-op-preload_monitoring_logs';

/** Folder foto di bucket staging-evidence, sama dengan hasil sanitasi uploadPhoto() di lib/storage.ts */
export const PRELOAD_PHOTO_FOLDER = (po: string) => `preload_${po}`.replace(/[^a-zA-Z0-9_-]/g, '_');

export type MonitorPhotoKey = 'photo_serrico_out_url' | 'photo_serrico_in_url' | 'photo_mori_url';
export const MONITOR_PHOTO_KEYS: MonitorPhotoKey[] = ['photo_serrico_out_url', 'photo_serrico_in_url', 'photo_mori_url'];

/** Status ringkas satu baris monitoring (staging atau pre-loading) */
export function monitorProgress(row: Partial<Record<MonitorPhotoKey | 'nomor_kain_mori', string | null>> | null | undefined) {
  const serrico = !!row?.photo_serrico_out_url && !!row?.photo_serrico_in_url;
  const mori = !!row?.photo_mori_url && !!row?.nomor_kain_mori;
  const photos = MONITOR_PHOTO_KEYS.filter(k => !!row?.[k]).length;
  return { serrico, mori, photos, complete: serrico && mori };
}
