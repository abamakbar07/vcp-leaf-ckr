// GET /api/moving/locations -> master lokasi (pilihan lokasi tujuan di layar scan)
import { dccRoute as route } from '@/lib/dccApi';
import { listLocations } from '@/lib/movingData';

export async function GET() {
  return route('moving', 'Gagal memuat master lokasi.', async () => ({ locations: await listLocations() }));
}
