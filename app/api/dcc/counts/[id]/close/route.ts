// POST /api/dcc/counts/:id/close -> Selesai: sisa baseline jadi Tidak ditemukan, hasil lokasi dikunci
import { actor, dccRoute, parseId } from '@/lib/dccApi';
import { closeCount, getCount } from '@/lib/dccData';

export async function POST(_request: Request, ctx: RouteContext<'/api/dcc/counts/[id]/close'>) {
  const { id } = await ctx.params;
  return dccRoute('dccScan', 'Gagal menyelesaikan hitungan.', async user => {
    const n = parseId(id);
    await closeCount(n, actor(user));
    return { count: await getCount(n) };
  });
}
