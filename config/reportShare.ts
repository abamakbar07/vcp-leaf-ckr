// config/reportShare.ts - SATU-SATUNYA tempat template pesan WhatsApp & pengaturan report evidence publik.
// Ubah teks template di sini saja. Placeholder {nama} yang kosong otomatis diganti "-".
// Format WhatsApp: *bold*, _italic_.

export const REPORT_TIMEZONE = 'Asia/Jakarta';
export const REPORT_TZ_LABEL = 'WIB';
export const REPORT_PATH_PREFIX = '/r/';

// Minimal foto evidence supaya tombol "Generate Report" aktif (cegah link kosong terkirim)
export const MIN_EVIDENCE_PHOTOS = 1;

// Halaman publik memuat ulang data otomatis tiap N detik selama tab terbuka
export const PUBLIC_REFRESH_SECONDS = 60;

// Batas rentang tanggal export Excel rekap pengiriman
export const EXPORT_MAX_RANGE_DAYS = 92;

/** Per PO + RIT. Placeholder: no_po, tanggal, eta, rit, no_polisi, wh, blend, status_terakhir, tanggal_jam, jumlah_foto, link_report */
export const WA_TEMPLATE_ORDER = `*UPDATE MONITORING PENGIRIMAN*
PO      : {no_po}
Tanggal : {tanggal}
ETA     : {eta}
Rit     : {rit}
Armada  : {no_polisi}
Status  : {status_terakhir}
Update  : {tanggal_jam}

Lihat evidence lengkap:
{link_report}`;

/** Per armada. Placeholder: tanggal, eta, rit, no_polisi, wh, jumlah_po, daftar_po, status_terakhir, tanggal_jam, jumlah_foto, link_report */
export const WA_TEMPLATE_DISPATCH = `*UPDATE MONITORING PENGIRIMAN (ARMADA)*
Tanggal : {tanggal}
ETA     : {eta}
Rit     : {rit}
Armada  : {no_polisi}
Jumlah  : {jumlah_po} PO
PO      : {daftar_po}
Status  : {status_terakhir}
Update  : {tanggal_jam}

Lihat evidence lengkap:
{link_report}`;

export type WaVars = Record<string, string | number | null | undefined>;

export function renderWaMessage(template: string, vars: WaVars): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = vars[k];
    return v === null || v === undefined || String(v).trim() === '' ? '-' : String(v);
  });
}

export const buildWaShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// ---- format waktu (selalu WIB, apa pun timezone server/HP) ----
export function fmtDateTime(iso: string | number | Date | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleString('id-ID', { timeZone: REPORT_TIMEZONE, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} ${REPORT_TZ_LABEL}`;
}

export function fmtDate(ymd: string | null | undefined): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('id-ID', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
}

/** '06:00:00' -> '06:00' */
export const fmtEta = (t: string | null | undefined) => (t ? t.slice(0, 5) : '');
