// POST   /api/moving/jobs/:id/scans { serial_no, dest_location, confirm?, move?, note? }
//        -> SAVED, atau CONFIRM (ada peringatan) / DUPLICATE (SN sudah di-scan) yang belum disimpan
// DELETE /api/moving/jobs/:id/scans?scan= -> batalkan scan selama sesi terbuka
import { actor, dccRoute as route, parseId, readBody } from '@/lib/dccApi';
import { scan, unscan } from '@/lib/movingData';

export async function POST(request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/scans'>) {
  const { id } = await ctx.params;
  return route('movingScan', 'Gagal menyimpan scan.', async user => scan(parseId(id), await readBody(request), actor(user)));
}

export async function DELETE(request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/scans'>) {
  const { id } = await ctx.params;
  const scanId = new URL(request.url).searchParams.get('scan') || '';
  return route('movingScan', 'Gagal membatalkan scan.', async user => {
    await unscan(parseId(id), parseId(scanId), actor(user));
    return { ok: true };
  });
}
