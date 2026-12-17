// GET /api/dcc/export?cycle=&from=&to=&zone=&results=&location= -> detail hasil scan per SN untuk penyesuaian di WMS (Admin)
import { dccRoute } from '@/lib/dccApi';
import { exportRows } from '@/lib/dccData';

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  return dccRoute('dccPlan', 'Gagal mengambil data export.', async () => ({ rows: await exportRows(sp) }));
}
