// PUT /api/moving/jobs/:id/plan { name, lines[], version } -> revisi plan = versi baru, scan lama tetap (Admin)
import { actor, dccRoute as route, parseId, readBody } from '@/lib/dccApi';
import { savePlan } from '@/lib/movingData';

export async function PUT(request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/plan'>) {
  const { id } = await ctx.params;
  return route('movingPlan', 'Gagal menyimpan revisi plan.', async user => savePlan(parseId(id), await readBody(request), actor(user)));
}
