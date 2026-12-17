// POST /api/dcc/cycles/:id/close -> tutup siklus (hitungan yang masih terbuka dibatalkan)
import { actor, dccRoute, parseId } from '@/lib/dccApi';
import { closeCycle } from '@/lib/dccData';

export async function POST(_request: Request, ctx: RouteContext<'/api/dcc/cycles/[id]/close'>) {
  const { id } = await ctx.params;
  return dccRoute('dccPlan', 'Gagal menutup siklus.', async user => { await closeCycle(parseId(id), actor(user)); return { ok: true }; });
}
