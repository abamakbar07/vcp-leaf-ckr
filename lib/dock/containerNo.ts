// lib/dock/containerNo.ts - validasi No. Kontainer standar ISO 6346 (dipakai di browser & server).
// Format: 3 huruf kode pemilik + 1 huruf kategori (U/J/Z) + 6 angka seri + 1 cek digit, mis. TDCU5600531.
// Penulisan "TDCU 560053-1" / "tdcu560053 1" dirapikan jadi "TDCU5600531".

export type ContainerCheck =
  | { ok: true; value: string | null }
  | { ok: false; code: 'format' | 'plate' | 'check'; error: string; value: string; expected?: number };

const LETTER_VALUE: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  let v = 10;
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (v % 11 === 0) v++; // 11, 22, 33 dilewati
    map[c] = v++;
  }
  for (let i = 0; i <= 9; i++) map[String(i)] = i;
  return map;
})();

/** Rapikan: huruf besar, buang spasi / strip / titik */
export const compactContainer = (raw: unknown) =>
  String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Cek digit ISO 6346 dari 10 karakter pertama */
export function containerCheckDigit(first10: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += LETTER_VALUE[first10[i]] * 2 ** i;
  return (sum % 11) % 10;
}

/** Tampilan mudah dibaca: TDCU 560053 1 */
export const prettyContainer = (v: string) =>
  /^[A-Z]{4}\d{7}$/.test(v) ? `${v.slice(0, 4)} ${v.slice(4, 10)} ${v.slice(10)}` : v;

const EXAMPLE = 'contoh TDCU5600531, 4 huruf + 7 angka';

export function checkContainer(raw: unknown): ContainerCheck {
  const v = compactContainer(raw);
  if (!v) return { ok: true, value: null };

  if (/^[A-Z]{4}\d{7}$/.test(v)) {
    if (!/^[A-Z]{3}[UJZ]/.test(v)) {
      return { ok: false, code: 'format', value: v, error: `No. kontainer "${v}" tidak valid: huruf ke-4 harus U, J, atau Z (${EXAMPLE}).` };
    }
    const expected = containerCheckDigit(v.slice(0, 10));
    if (expected !== Number(v[10])) {
      return {
        ok: false, code: 'check', value: v, expected,
        error: `No. kontainer "${prettyContainer(v)}" sepertinya salah ketik (angka terakhir tidak cocok). Cocokkan lagi dengan tulisan di pintu kontainer.`,
      };
    }
    return { ok: true, value: v };
  }

  // Nopol Indonesia: 1-2 huruf + 1-4 angka + 0-3 huruf (B9699UIZ, L 1234 AB)
  if (/^[A-Z]{1,2}\d{1,4}[A-Z]{0,3}$/.test(v)) {
    return { ok: false, code: 'plate', value: v, error: `"${v}" sepertinya nomor polisi, bukan nomor kontainer. Isi nomor di pintu kontainer (${EXAMPLE}), atau kosongkan jika tidak membawa kontainer.` };
  }
  return { ok: false, code: 'format', value: v, error: `No. kontainer "${v}" tidak sesuai format (${EXAMPLE}).` };
}
