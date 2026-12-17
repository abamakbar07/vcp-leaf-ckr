// POST /api/dcc/counts { cycle_id, location_id } -> mulai hitung lokasi (baseline = IB aktif), atau lanjutkan yang terbuka
import { actor, dccRoute, readBody } from '@/lib/dccApi';
import { getCount, startCount } from '@/lib/dccData';

export async function POST(request: Request) {
  return dccRoute('dccScan', 'Gagal memulai hitungan.', async user => {
    const r = await startCount(await readBody(request), actor(user));
    return { resumed: r.resumed, count: await getCount(r.count_id) };
  });
}
