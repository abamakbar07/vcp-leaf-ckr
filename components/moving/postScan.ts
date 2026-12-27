import { ApiError, apiScan } from '@/lib/apiClient';
import type { MovingScanResponse } from '@/lib/moving';

export interface MovingScanCtx { jobId: number; job: string; dest: string }
export interface MovingScanOpt { confirm?: boolean; move?: boolean; note?: string }

export const MOVING_FAILED_KEY = 'moving-unsaved-scans';
export const describeMovingScan = (c: MovingScanCtx) => `${c.job} · ke ${c.dest}`;

/** resend = kirim ulang oleh operator. already = SN sudah tercatat di tujuan ini, bisa dari kiriman sebelumnya yang jawabannya hilang. */
export async function postMovingScan(ctx: MovingScanCtx, sn: string, resend: boolean, opt: MovingScanOpt = {}): Promise<{ res: MovingScanResponse; already: boolean }> {
  const { data, retried } = await apiScan<MovingScanResponse>(`/api/moving/jobs/${ctx.jobId}/scans`, { method: 'POST', json: { serial_no: sn, dest_location: ctx.dest, ...opt } });
  if (!data?.status || !data.box) throw new ApiError('Jawaban server tidak dikenali. Cek koneksi.', 'network'); // mis. halaman login WiFi
  return { res: data, already: data.status === 'DUPLICATE' && data.previous_dest === ctx.dest && (retried || resend) };
}
