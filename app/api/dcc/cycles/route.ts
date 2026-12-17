// POST /api/dcc/cycles { name, zone_groups[], note? } -> buat siklus baru (Admin)
import { actor, dccRoute, readBody } from '@/lib/dccApi';
import { createCycle } from '@/lib/dccData';

export async function POST(request: Request) {
  return dccRoute('dccPlan', 'Gagal membuat siklus.', async user => ({ id: await createCycle(await readBody(request), actor(user)) }));
}
