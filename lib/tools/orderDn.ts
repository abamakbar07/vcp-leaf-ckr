// lib/tools/orderDn.ts - DN (Delivery Note) dari email order: konstanta & aturan bersama browser + server.
// Nama file PDF lampiran email = nomor DN (mis. "8001234567.pdf"), sama seperti cek "PDF DN diterima" di tool Order Email.

export const DN_BUCKET = 'order-dn';
export const DN_FILES_TABLE = 'vcp-op-order_dn_files';
export const DN_LINKS_TABLE = 'vcp-op-order_dn_links';
export const DN_MAX_BYTES = 20 * 1024 * 1024;

const DN_RE = /^[A-Za-z0-9][A-Za-z0-9 ._\-/]{0,79}$/;

/** "8001234567.pdf" -> "8001234567" */
export const dnFromFileName = (name: string) => name.replace(/\.pdf$/i, '').trim();

export const isValidDn = (dn: string) => DN_RE.test(dn);

/** Path di bucket: dn/<nomor DN aman>.pdf (satu file per DN; upload ulang menimpa) */
export const dnStoragePath = (dn: string) => `dn/${dn.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;

/** ETA order: "06:15" / "6:15:00" -> "06:15"; kosong -> "06:00" (default Import Order) */
export function normEta(v: string | null | undefined): string {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(String(v || '').trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '06:00';
}

/** DN yang disarankan untuk satu order di Surat Jalan */
export interface SjDn {
  dn: string;
  eta: string;
  category: string;
  /** ETA sama dengan RIT order yang dipilih */
  match: boolean;
  hasFile: boolean;
  fileName: string | null;
}

/** Baris link yang dikirim tool Order Email: satu grup = satu (kategori, tanggal kirim) versi terbaru */
export interface DnLinkGroup {
  category: string;
  send_date: string;
  email_sent: string | null;
  rows: { po: string; eta: string; dn: string }[];
}
