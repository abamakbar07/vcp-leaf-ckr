// POST /api/moving/jobs/:id/status { status: 'OPEN' | 'CLOSED' }
// Tutup plan dan buka kembali: Admin. Tutup sesi manual: semua role yang boleh scan.
import { actor, dccRoute as route, parseId, readBody } from '@/lib/dccApi';
import { canAccessModule } from '@/lib/auth/rbac';
import { jobMode, MovingError, setStatus } from '@/lib/movingData';

export async function POST(request: Request, ctx: RouteContext<'/api/moving/jobs/[id]/status'>) {
  const { id } = await ctx.params;
  return route('movingScan', 'Gagal mengubah status sesi.', async user => {
    const jobId = parseId(id);
    const status = ((await readBody(request)) as { status?: unknown } | null)?.status;
    if (status !== 'OPEN' && status !== 'CLOSED') throw new MovingError('Status tidak valid.');
    if ((status === 'OPEN' || (await jobMode(jobId)) === 'PLAN') && !canAccessModule(user.role, 'movingPlan')) {
      throw new MovingError('Hanya Admin yang bisa menutup plan atau membuka kembali sesi.', 403);
    }
    await setStatus(jobId, status, actor(user));
    return { ok: true };
  });
}
