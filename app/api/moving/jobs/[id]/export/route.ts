// GET /api/moving/jobs/:id/export -> semua data report (rekap plan, detail SN, belum dipindah) untuk Excel
import { dccRoute as route, parseId } from '@/lib/dccApi';
import { exportJob } from '@/lib/movingData';

export async function GET(_request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/export'>) {
  const { id } = await ctx.params;
  return route('moving', 'Gagal mengambil data report.', async () => exportJob(parseId(id)));
}
