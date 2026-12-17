// POST   /api/dcc/counts/:id/scans { serial_no } -> scan satu SN (klasifikasi langsung)
// DELETE /api/dcc/counts/:id/scans?sn=           -> hapus salah scan selama hitungan terbuka
import { actor, dccRoute, parseId, readBody } from '@/lib/dccApi';
import { scan, unscan } from '@/lib/dccData';

export async function POST(request: Request, ctx: RouteContext<'/api/dcc/counts/[id]/scans'>) {
  const { id } = await ctx.params;
  return dccRoute('dccScan', 'Gagal menyimpan scan.', async user => scan(parseId(id), await readBody(request), actor(user)));
}

export async function DELETE(request: Request, ctx: RouteContext<'/api/dcc/counts/[id]/scans'>) {
  const { id } = await ctx.params;
  const sn = new URL(request.url).searchParams.get('sn') || '';
  return dccRoute('dccScan', 'Gagal menghapus scan.', async () => unscan(parseId(id), sn));
}
