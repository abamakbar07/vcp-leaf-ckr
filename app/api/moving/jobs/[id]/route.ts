// GET /api/moving/jobs/:id -> sesi, progres per baris plan, scan terakhir, dan box yang bertanda
import { dccRoute as route, parseId } from '@/lib/dccApi';
import { getDetail } from '@/lib/movingData';

export async function GET(_request: Request, ctx: RouteContext<'/api/moving/jobs/[id]'>) {
  const { id } = await ctx.params;
  return route('moving', 'Gagal memuat sesi moving.', async () => getDetail(parseId(id)));
}
