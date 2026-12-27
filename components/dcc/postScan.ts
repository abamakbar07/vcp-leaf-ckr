import { ApiError, apiScan } from '@/lib/apiClient';
import type { DccScanResponse } from '@/lib/dcc';

export interface DccScanCtx { countId: number; location: string }

export const DCC_FAILED_KEY = 'dcc-unsaved-scans';
export const describeDccScan = (c: DccScanCtx) => `Lokasi ${c.location}`;

/** resend = kirim ulang oleh operator. maybeSaved = "duplikat" yang bisa berarti kiriman sebelumnya ternyata sudah tersimpan. */
export async function postDccScan(ctx: DccScanCtx, sn: string, resend: boolean): Promise<{ res: DccScanResponse; maybeSaved: boolean }> {
  const { data, retried } = await apiScan<DccScanResponse>(`/api/dcc/counts/${ctx.countId}/scans`, { method: 'POST', json: { serial_no: sn } });
  if (!data?.result) throw new ApiError('Jawaban server tidak dikenali. Cek koneksi.', 'network'); // mis. halaman login WiFi
  return { res: data, maybeSaved: data.result === 'DUPLIKAT' && (retried || resend) };
}
