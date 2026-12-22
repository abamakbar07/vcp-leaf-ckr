// POST /api/moving/plans/check { lines[], job_id? } -> pratinjau plan terhadap IB terbaru, tidak menyimpan apa pun (Admin)
import { dccRoute as route, readBody } from '@/lib/dccApi';
import { checkPlan } from '@/lib/movingData';

export async function POST(request: Request) {
  return route('movingPlan', 'Gagal memeriksa plan.', async () => checkPlan(await readBody(request)));
}
