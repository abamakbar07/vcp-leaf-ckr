// POST /api/dcc/counts/:id/void { reason? } -> batalkan hitungan terbuka (tetap tersimpan untuk audit)
import { actor, dccRoute, parseId, readBody } from '@/lib/dccApi';
import { voidCount } from '@/lib/dccData';

export async function POST(request: Request, ctx: RouteContext<'/api/dcc/counts/[id]/void'>) {
  const { id } = await ctx.params;
  return dccRoute('dccScan', 'Gagal membatalkan hitungan.', async user => {
    const body = (await readBody(request).catch(() => ({}))) as { reason?: string };
    await voidCount(parseId(id), actor(user), String(body?.reason || ''));
    return { ok: true };
  });
}
