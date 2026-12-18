// config/reportShare.ts - SATU-SATUNYA tempat template pesan WhatsApp & pengaturan report evidence publik.
// Ubah teks template di sini saja. Placeholder {nama} yang kosong otomatis diganti "-".
// Format WhatsApp: *bold*, _italic_.

export const REPORT_TIMEZONE = 'Asia/Jakarta';
export const REPORT_TZ_LABEL = 'WIB';
export const REPORT_PATH_PREFIX = '/r/';

// Minimal foto bukti (evidence) supaya tombol "Generate Report" aktif (cegah link kosong terkirim)
export const MIN_EVIDENCE_PHOTOS = 1;

// Halaman publik memuat ulang data otomatis tiap N detik selama tab terbuka
export const PUBLIC_REFRESH_SECONDS = 60;

// Batas rentang tanggal export Excel rekap pengiriman
export const EXPORT_MAX_RANGE_DAYS = 92;

// Sheet "Outbound Report" (format report harian HMS). Box tanpa lokasi di scan maupun IB diisi lokasi default ini
// (Zone Group dikosongkan untuk baris default).
export const OUTBOUND_REPORT_OWNER = 'HMS';
export const DEFAULT_OUT_LOCATION = 'STAGING-OUT';

/** Per PO + RIT. Placeholder: no_po, tanggal, eta, rit, no_polisi, wh, blend, status_terakhir, tanggal_jam, jumlah_foto, link_report, penimbangan (khusus WH SFP; baris "Penimbangan:" dihapus untuk WH lain) */
export const WA_TEMPLATE_ORDER = `*UPDATE MONITORING PENGIRIMAN*
No. PO     : {no_po}
WH         : {wh}
Tanggal    : {tanggal}
ETA        : {eta}
Rit        : {rit}
Armada     : {no_polisi}
Status     : {status_terakhir}
Penimbangan: {penimbangan}
Diperbarui : {tanggal_jam}

Lihat foto bukti lengkap ({jumlah_foto} foto):
{link_report}`;

/** Per armada. Placeholder: tanggal, eta, rit, no_polisi, wh, jumlah_po, daftar_po, status_terakhir, tanggal_jam, jumlah_foto, link_report */
export const WA_TEMPLATE_DISPATCH = `*UPDATE MONITORING PENGIRIMAN (ARMADA)*
WH         : {wh}
Tanggal    : {tanggal}
ETA        : {eta}
Rit        : {rit}
Armada     : {no_polisi}
Jumlah     : {jumlah_po} PO
No. PO     : {daftar_po}
Status     : {status_terakhir}
Diperbarui : {tanggal_jam}

Lihat foto bukti lengkap ({jumlah_foto} foto):
{link_report}`;

/**
 * Per kedatangan armada di loading dock (Timeslot Loading Dock).
 * Placeholder: kegiatan, chamber, dock, tanggal, tgl_plan, selisih_plan, no_antrian, vendor, material, no_polisi, driver,
 * no_kontainer, no_seal, no_dn, trip, status, tanggal_jam, jumlah_foto, link_report
 */
export const WA_TEMPLATE_DOCK = `*UPDATE {kegiatan} – {chamber} DOCK {dock}*
Tanggal    : {tanggal}
Rencana    : {tgl_plan} {selisih_plan}
Antrian    : {no_antrian}
Pemasok    : {vendor}
Jenis      : {material}
Armada     : {no_polisi}
Sopir      : {driver}
Kontainer  : {no_kontainer} / Segel {no_seal}
No. DN     : {no_dn}
Rit ke-    : {trip}
Total      : {total_koli}
Status     : {status}
Diperbarui : {tanggal_jam}

Lihat foto bukti lengkap ({jumlah_foto} foto):
{link_report}`;

/** Rekap harian loading dock. Placeholder: tanggal, jumlah, jumlah_bongkar, jumlah_muat, koli_bongkar, koli_muat, daftar, tidak_datang, tanggal_jam */
export const WA_TEMPLATE_DOCK_DAILY = `*REKAP BONGKAR MUAT LOADING DOCK*
Tanggal : {tanggal}
Total   : {jumlah} armada (Bongkar {jumlah_bongkar} · Muat {jumlah_muat})
Koli    : Bongkar {koli_bongkar} · Muat {koli_muat}

{daftar}

Rencana tidak datang:
{tidak_datang}

Diperbarui: {tanggal_jam}`;

/** Satu baris di {daftar} rekap harian. Placeholder sama dengan WA_TEMPLATE_DOCK + no (urutan). */
export const WA_TEMPLATE_DOCK_DAILY_ITEM = `{no}. *{no_polisi}* · {kegiatan} {material} · {vendor}
   {chamber} Dock {dock} · Kontainer {no_kontainer} · DN {no_dn} · Rit ke-{trip}
   Total {total_koli}
   Status {status} · Rencana {tgl_plan} {selisih_plan}
   {link_report}`;

export type WaVars =Record<string, string | number | null | undefined>;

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
