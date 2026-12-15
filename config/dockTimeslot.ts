// config/dockTimeslot.ts - SATU-SATUNYA tempat label & aturan fitur Timeslot Loading Dock.
// Dipakai client & server (jangan import modul server di sini).

export const CHAMBERS = ['SFP', 'PMID-2027', 'PMID-A', 'PMID-B', 'HMS', 'CLOVE'] as const;
export type Chamber = (typeof CHAMBERS)[number];

export const DIRECTIONS = ['UNLOADING', 'LOADING'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DIRECTION_LABEL: Record<Direction, string> = { UNLOADING: 'Unloading (Bongkar)', LOADING: 'Loading (Muat)' };
export const DIRECTION_SHORT: Record<Direction, string> = { UNLOADING: 'BONGKAR', LOADING: 'MUAT' };

export const MATERIALS = ['LEAF_CLOVE', 'SUNDRIES'] as const;
export type Material = (typeof MATERIALS)[number];
export const MATERIAL_LABEL: Record<Material, string> = { LEAF_CLOVE: 'Leaf / Clove', SUNDRIES: 'Sundries' };

export const DOCK_STATUSES = ['REGISTERED', 'GATE_CHECKED', 'AT_DOCK', 'IN_PROCESS', 'DONE', 'DEPARTED', 'CANCELLED'] as const;
export type DockStatus = (typeof DOCK_STATUSES)[number];

export const DOCK_STATUS_LABEL: Record<DockStatus, string> = {
  REGISTERED: 'TEREGISTRASI',
  GATE_CHECKED: 'GATE OK',
  AT_DOCK: 'DI DOCK',
  IN_PROCESS: 'PROSES',
  DONE: 'SELESAI',
  DEPARTED: 'KELUAR',
  CANCELLED: 'BATAL',
};

export const DOCK_STATUS_BADGE_CLS: Record<DockStatus, string> = {
  REGISTERED: 'bg-gray-200 text-gray-700',
  GATE_CHECKED: 'bg-sky-100 text-sky-900',
  AT_DOCK: 'bg-indigo-100 text-indigo-900',
  IN_PROCESS: 'bg-amber-100 text-amber-900',
  DONE: 'bg-green-200 text-green-900',
  DEPARTED: 'bg-emerald-700 text-white',
  CANCELLED: 'bg-red-100 text-red-800',
};

/** Status yang masih "terbuka" (tetap tampil di daftar security walau sudah lewat tengah malam) */
export const OPEN_STATUSES: DockStatus[] = ['REGISTERED', 'GATE_CHECKED', 'AT_DOCK', 'IN_PROCESS', 'DONE'];

/** Aksi tombol status -> status tujuan + status asal yang diizinkan */
export const DOCK_ACTIONS = {
  gate_check: { to: 'GATE_CHECKED', from: ['REGISTERED'], label: '✅ Gate OK' },
  dock: { to: 'AT_DOCK', from: ['GATE_CHECKED'], label: '🚚 Merapat di Dock' },
  start: { to: 'IN_PROCESS', from: ['AT_DOCK'], label: '▶️ Mulai Bongkar/Muat' },
  finish: { to: 'DONE', from: ['IN_PROCESS'], label: '🏁 Selesai Bongkar/Muat' },
  depart: { to: 'DEPARTED', from: ['DONE'], label: '🚪 Armada Keluar' },
  cancel: { to: 'CANCELLED', from: ['REGISTERED', 'GATE_CHECKED', 'AT_DOCK'], label: '✖ Batalkan' },
} as const satisfies Record<string, { to: DockStatus; from: readonly DockStatus[]; label: string }>;
export type DockAction = keyof typeof DOCK_ACTIONS;

export interface PhotoCategory {
  key: string; label: string; required?: boolean; containerOnly?: boolean;
  /** petunjuk singkat untuk driver di halaman link evidence */
  hint?: string;
}

/** Evidence gate oleh Security. containerOnly = hanya wajib kalau armada membawa kontainer (no. kontainer diisi). */
export const GATE_PHOTOS: PhotoCategory[] = [
  { key: 'SURAT_JALAN', label: 'Surat Jalan', required: true, hint: 'Foto lembar surat jalan, pastikan nomor & tulisan terbaca.' },
  { key: 'SIM', label: 'SIM Driver', required: true, hint: 'Foto SIM driver, nama & foto wajah terlihat jelas.' },
  { key: 'KIR', label: 'KIR Kendaraan', required: true, hint: 'Foto kartu / buku KIR kendaraan.' },
  { key: 'VEHICLE_FRONT', label: 'Kendaraan (depan)', required: true, hint: 'Foto kendaraan dari depan, plat nomor terlihat.' },
  { key: 'VEHICLE_SIDE', label: 'Kendaraan (samping)', required: true, hint: 'Foto kendaraan dari samping, seluruh badan masuk.' },
  { key: 'WHEEL_CHOCK', label: 'Ban sudah terganjal', required: true, hint: 'Foto ban yang sudah dipasang ganjal.' },
  { key: 'KEY_REMOVED', label: 'Kunci kontak tercabut', required: true, hint: 'Foto kunci kontak di tangan / sudah dicabut.' },
  { key: 'CONTAINER_NO', label: 'Nomor kontainer', required: true, containerOnly: true, hint: 'Foto nomor kontainer di pintu kontainer.' },
  { key: 'SEAL_NO', label: 'Nomor seal', required: true, containerOnly: true, hint: 'Foto seal kontainer, nomor seal terbaca.' },
];

/** Foto proses bongkar/muat (Security / Checker) */
export const PROCESS_PHOTOS: PhotoCategory[] = [
  { key: 'CONTAINER_BEFORE', label: 'Kontainer sebelum bongkar/muat', hint: 'Kondisi kontainer / bak sebelum mulai.' },
  { key: 'LOAD_QUARTER', label: 'Muatan 1/4', hint: 'Muatan sekitar seperempat.' },
  { key: 'LOAD_HALF', label: 'Muatan 1/2', hint: 'Muatan sekitar setengah.' },
  { key: 'LOAD_FULL', label: 'Muatan penuh', hint: 'Muatan penuh / selesai.' },
  { key: 'CONTAINER_AFTER', label: 'Kontainer sesudah bongkar/muat', hint: 'Kondisi kontainer / bak setelah selesai.' },
  { key: 'OTHER', label: 'Lainnya', hint: 'Foto lain yang perlu dilaporkan.' },
];

export const ALL_PHOTO_CATEGORIES = [...GATE_PHOTOS, ...PROCESS_PHOTOS];
export const PHOTO_LABEL: Record<string, string> = Object.fromEntries(ALL_PHOTO_CATEGORIES.map(c => [c.key, c.label]));
export const isGateCategory = (key: string) => GATE_PHOTOS.some(c => c.key === key);

/** Foto gate yang wajib untuk kedatangan ini */
export const requiredGatePhotos = (hasContainer: boolean) =>
  GATE_PHOTOS.filter(c => c.required && (!c.containerOnly || hasContainer));

/** Kategori wajib yang belum ada fotonya */
export function missingGatePhotos(hasContainer: boolean, photoCategories: string[]): PhotoCategory[] {
  const have = new Set(photoCategories);
  return requiredGatePhotos(hasContainer).filter(c => !have.has(c.key));
}

/** Plan dicocokkan ke kedatangan dalam rentang arrival_date ± N hari (H-1 / H+1, dst.) */
export const DOCK_MATCH_WINDOW_DAYS = 2;

/** Batas registrasi publik per IP (best-effort, in-memory) */
export const REGISTER_RATE_LIMIT = { max: 5, windowMs: 10 * 60 * 1000 };

/** Link evidence driver: halaman publik /dock/e/<token>. Upload ditolak setelah status ini. */
export const DRIVER_LINK_PATH = '/dock/e/';
export const DRIVER_LINK_CLOSED: DockStatus[] = ['DEPARTED', 'CANCELLED'];
/** Batas upload foto lewat link driver per token (best-effort, in-memory) */
export const DRIVER_UPLOAD_RATE_LIMIT = { max: 60, windowMs: 10 * 60 * 1000 };
export const DRIVER_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

export type PhotoSource = 'STAFF' | 'DRIVER';

/** Total koli (jumlah kemasan) yang dibongkar / dimuat. Kosong = belum diisi. */
export const TOTAL_KOLI_MAX = 100000;
export const TOTAL_KOLI_LABEL = 'Total koli';

/** "1.250 koli" / '' kalau belum diisi */
export function fmtKoli(n: number | null | undefined): string {
  return n === null || n === undefined ? '' : `${n.toLocaleString('id-ID')} koli`;
}

/** Parse input total koli: '' -> null (kosongkan), angka bulat 0..MAX, selain itu undefined (tidak valid) */
export function parseKoli(v: unknown): number | null | undefined {
  const s = v === null || v === undefined ? '' : String(v).trim().replace(/[.,\s]/g, '');
  if (s === '') return null;
  if (!/^\d{1,6}$/.test(s)) return undefined;
  const n = Number(s);
  return n <= TOTAL_KOLI_MAX ? n : undefined;
}

export const DOCK_PHOTO_FOLDER = (arrivalId: number) => `dock/${arrivalId}`;

// ---- tanggal WIB ----
/** YYYY-MM-DD hari ini (atau waktu tertentu) dalam WIB */
export function wibDate(d: Date | string | number = new Date()): string {
  return new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** selisih hari a - b (YYYY-MM-DD) */
export function dayDiff(a: string, b: string): number {
  const toUtc = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((toUtc(a) - toUtc(b)) / 86400000);
}

/** Label selisih tanggal aktual vs plan: 0 = sesuai, + = terlambat, - = lebih awal */
export function planDiffLabel(diff: number | null | undefined): string {
  if (diff === null || diff === undefined) return '';
  if (diff === 0) return 'Sesuai rencana';
  return diff > 0 ? `Terlambat H+${diff}` : `Lebih awal H${diff}`;
}

export function planDiffCls(diff: number | null | undefined): string {
  if (diff === null || diff === undefined) return 'bg-gray-100 text-gray-600';
  if (diff === 0) return 'bg-green-100 text-green-800';
  return diff > 0 ? 'bg-red-100 text-red-800' : 'bg-sky-100 text-sky-800';
}

/** Mask no. HP untuk halaman publik: 081234567890 -> 0812****890 */
export function maskPhone(p: string | null | undefined): string {
  if (!p) return '';
  const s = p.replace(/\D/g, '');
  if (s.length <= 7) return s.replace(/.(?=.{2})/g, '*');
  return `${s.slice(0, 4)}${'*'.repeat(s.length - 7)}${s.slice(-3)}`;
}

/** Template Excel import planning */
export const PLAN_TEMPLATE = [
  { plan_date: '2026-12-03', slot_time: '08:00', vendor: 'PT Contoh Logistik', kegiatan: 'UNLOADING', jenis: 'LEAF_CLOVE', container_no: 'TCLU1234567', dn_no: 'DN-0001', trip: 1, chamber: 'PMID-A', dock: '3', notes: '' },
  { plan_date: '2026-12-03', slot_time: '10:00', vendor: 'CV Sundries Jaya', kegiatan: 'LOADING', jenis: 'SUNDRIES', container_no: '', dn_no: 'DN-0002', trip: 2, chamber: 'HMS', dock: '1', notes: '' },
];
