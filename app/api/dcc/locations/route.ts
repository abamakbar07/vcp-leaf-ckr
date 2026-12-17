// GET   /api/dcc/locations                     -> master lokasi (semua)
// POST  /api/dcc/locations { rows[] }          -> import master location.xlsx (Admin)
// PATCH /api/dcc/locations { location_ids[], active?, dcc_included?, layout? } -> ubah status (Admin)
import { actor, dccRoute, readBody } from '@/lib/dccApi';
import { importLocations, masterLocations, patchLocations } from '@/lib/dccData';

export async function GET() {
  return dccRoute('dcc', 'Gagal memuat master lokasi.', async () => ({ rows: await masterLocations() }));
}

export async function POST(request: Request) {
  return dccRoute('dccPlan', 'Gagal import master lokasi.', async user => {
    const body = (await readBody(request)) as { rows?: unknown };
    return importLocations(body?.rows, actor(user));
  });
}

export async function PATCH(request: Request) {
  return dccRoute('dccPlan', 'Gagal mengubah lokasi.', async user => ({ updated: await patchLocations(await readBody(request), actor(user)) }));
}
