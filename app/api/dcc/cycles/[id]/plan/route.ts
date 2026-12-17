// PATCH /api/dcc/cycles/:id/plan { location_ids[], planned_date: 'YYYY-MM-DD' | null } -> rencana hitung harian
import { dccRoute, parseId, readBody } from '@/lib/dccApi';
import { planLocations } from '@/lib/dccData';

export async function PATCH(request: Request, ctx: RouteContext<'/api/dcc/cycles/[id]/plan'>) {
  const { id } = await ctx.params;
  return dccRoute('dccPlan', 'Gagal menyimpan rencana.', async () => ({ updated: await planLocations(parseId(id), await readBody(request)) }));
}
