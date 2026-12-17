// GET /api/dcc/counts/:id -> detail hitungan (terbuka: SN yang sudah di-scan; selesai: semua selisih)
import { dccRoute, parseId } from '@/lib/dccApi';
import { getCount } from '@/lib/dccData';

export async function GET(_request: Request, ctx: RouteContext<'/api/dcc/counts/[id]'>) {
  const { id } = await ctx.params;
  return dccRoute('dcc', 'Gagal memuat hitungan.', async () => ({ count: await getCount(parseId(id)) }));
}
