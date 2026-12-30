// lib/locationCode.ts - satu-satunya aturan format kode lokasi modul Moving. Dipakai layar scan (browser) dan API server.
// Lokasi baru dengan bentuk kode lain harus ditambahkan di sini, walaupun sudah ada di master lokasi.

/**
 * Rak:         KR04-HMS-A001-01, PM001-PMID-E001-01, FSUB-FUM02-A006-01, KR02-KVL01-01 (tanpa nomor rak)
 * Karantina:   PM03-PMID-QRT01-001
 * Area sistem: STAGE-ASSA00003, SORTATIONASSA00003
 */
const LOCATION_CODE = /^([A-Z]{2,4}\d{0,3}-[A-Z]{3,4}\d{0,2}(-[A-Z]\d{3}-\d{2}|-[A-Z]{3}\d{2}-\d{3}|-\d{2})|STAGE-ASSA\d{5}|SORTATIONASSA\d{5})$/;

/** SN box (utuh atau terpotong): huruf lalu angka, tanpa tanda "-", mis. LQ881700700071215020001150S660I */
const SERIAL_LIKE = /^[A-Z]{1,4}\d[A-Z0-9*]{8,}$/;

export const LOCATION_IS_SN = 'Ini SN box, bukan lokasi. Scan label lokasi dulu.';
export const LOCATION_BAD_FORMAT = 'Format lokasi tidak valid.';

/** Rapikan (trim + huruf besar) lalu cek format. error = null berarti formatnya benar; ada di master atau tidak dicek terpisah. */
export function parseLocationCode(raw: unknown): { code: string; error: string | null } {
  const code = String(raw ?? '').trim().toUpperCase();
  if (LOCATION_CODE.test(code)) return { code, error: null };
  return { code, error: SERIAL_LIKE.test(code) ? LOCATION_IS_SN : LOCATION_BAD_FORMAT };
}
