/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/orderEmailMsg.ts - baca file email Outlook (.msg) di browser: tanggal kirim, lampiran Excel order, PDF DN.
// Library dimuat dinamis (hanya saat admin membuka tool ini).
import { parseWorkbook, type StoredEmail } from './orderEmail';

export interface MsgPdf { name: string; bytes: Uint8Array }

/** Isi email + lampiran PDF DN (bytes, untuk diupload ke server; tidak disimpan di IndexedDB) */
export async function parseMsgFile(file: File): Promise<{ email: StoredEmail; pdfFiles: MsgPdf[] }> {
  const [{ default: MsgReader }, XLSX] = await Promise.all([import('@kenjiuno/msgreader'), import('xlsx')]);
  const reader = new (MsgReader as any)(await file.arrayBuffer());
  const fd = reader.getFileData();
  const sentRaw = fd.clientSubmitTime || fd.messageDeliveryTime || fd.creationTime;
  const sent = sentRaw ? new Date(sentRaw).toISOString() : new Date(file.lastModified || Date.now()).toISOString();

  const email: StoredEmail = { id: '', name: file.name, sent, subject: fd.subject || '', pdfs: [], sheets: [], skipped: 0 };
  const pdfFiles: MsgPdf[] = [];
  let sizeSum = 0;
  (fd.attachments || []).forEach((a: any, i: number) => {
    const name: string = a.fileName || a.name || '';
    if (/\.pdf$/i.test(name)) {
      email.pdfs.push(name); sizeSum += a.contentLength || 0;
      try { pdfFiles.push({ name, bytes: reader.getAttachment(i).content }); } catch { /* lampiran rusak: nama tetap tercatat */ }
      return;
    }
    if (/\.xlsx?$/i.test(name)) {
      const att = reader.getAttachment(i);
      sizeSum += att.content.length;
      const p = parseWorkbook(XLSX, att.content);
      p.sheets.forEach(s => email.sheets.push({ ...s, file: name }));
      email.skipped += p.skipped;
    }
  });
  email.id = `${email.sent}|${email.subject}|${sizeSum}`;
  return { email, pdfFiles };
}
