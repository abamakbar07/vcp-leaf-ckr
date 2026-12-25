// POST /api/moving/plans { name, lines[] } -> terbitkan plan baru (Admin)
import { actor, dccRoute as route, readBody } from '@/lib/dccApi';
import { savePlan } from '@/lib/movingData';

export async function POST(request: Request) {
  return route('movingPlan', 'Gagal menerbitkan plan.', async user => savePlan(null, await readBody(request), actor(user)));
}
