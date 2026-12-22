// GET  /api/moving/jobs            -> daftar plan & sesi manual (100 terakhir, yang terbuka di atas)
// POST /api/moving/jobs { reason } -> mulai moving manual (tanpa plan)
import { actor, dccRoute as route, readBody } from '@/lib/dccApi';
import { createManual, listJobs } from '@/lib/movingData';

export async function GET() {
  return route('moving', 'Gagal memuat daftar moving.', async () => ({ jobs: await listJobs() }));
}

export async function POST(request: Request) {
  return route('movingScan', 'Gagal membuat sesi moving.', async user => ({ id: await createManual(await readBody(request), actor(user)) }));
}
