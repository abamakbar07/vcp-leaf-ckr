// GET /api/dcc/history?cycle=&location= -> riwayat hitungan satu lokasi dalam siklus (termasuk hitung ulang & batal)
import { dccRoute, parseId } from '@/lib/dccApi';
import { DccError, locationHistory } from '@/lib/dccData';

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  return dccRoute('dcc', 'Gagal memuat riwayat lokasi.', async () => {
    const loc = (sp.get('location') || '').trim().toUpperCase();
    if (!loc || loc.length > 60) throw new DccError('Lokasi tidak valid.');
    return { rows: await locationHistory(parseId(sp.get('cycle') || ''), loc) };
  });
}
