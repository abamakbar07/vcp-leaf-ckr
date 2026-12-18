// config/sfpWeighing.ts - pengaturan penimbangan box gudang SFP saat preparation (tab Monitoring scanner).

/** Toleransi selisih berat net (%) terhadap Net Weight di barcode. Ubah di sini kalau toleransi berubah.
 *  Nilai yang dipakai disimpan per record, jadi perubahan tidak mengubah status record lama. */
export const SFP_TOLERANCE_PCT = 4.75;

/** WH yang wajib penimbangan per box (wh_id order diawali "SFP": SFP, SFP01, ...) */
export const isSfpWh = (wh: string | null | undefined) => /^SFP/i.test(String(wh || '').trim());
