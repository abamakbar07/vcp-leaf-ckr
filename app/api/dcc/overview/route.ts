// GET /api/dcc/overview?cycle= -> siklus, info IB, status semua lokasi (heatmap), ringkasan harian
import { dccRoute } from '@/lib/dccApi';
import { getOverview } from '@/lib/dccData';

export async function GET(request: Request) {
  const cycle = new URL(request.url).searchParams.get('cycle');
  return dccRoute('dcc', 'Gagal memuat data DCC.', () => getOverview(cycle));
}
