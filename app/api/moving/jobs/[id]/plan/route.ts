// GET /api/moving/jobs/:id/plan -> { sns } daftar SN plan (plan per SN) + sudah dipindah atau belum
// PUT /api/moving/jobs/:id/plan { name, lines[], version } -> revisi plan = versi baru, scan lama tetap (Admin)
import { actor, dccRoute as route, parseId, readBody } from '@/lib/dccApi';
import { planSns, savePlan } from '@/lib/movingData';

export async function GET(_request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/plan'>) {
  const { id } = await ctx.params;
  return route('moving', 'Gagal memuat daftar SN plan.', async () => ({ sns: await planSns(parseId(id)) }));
}

export async function PUT(request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/plan'>) {
  const { id } = await ctx.params;
  return route('movingPlan', 'Gagal menyimpan revisi plan.', async user => savePlan(parseId(id), await readBody(request), actor(user)));
}
