// GET /api/moving/jobs/:id/check?sn= -> Cek SN: tujuan box menurut plan + sisa qty, tanpa menyimpan
import { dccRoute as route, parseId } from '@/lib/dccApi';
import { checkSerial } from '@/lib/movingData';

export async function GET(request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/check'>) {
  const { id } = await ctx.params;
  const sn = new URL(request.url).searchParams.get('sn') || '';
  return route('moving', 'Gagal mengecek SN.', async () => checkSerial(parseId(id), sn));
}
