/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/orderEmailMsg.ts - baca file email Outlook (.msg) di browser: tanggal kirim, lampiran Excel order, nama PDF DN.
// Library dimuat dinamis (hanya saat admin membuka tool ini).
import { parseWorkbook, type StoredEmail } from './orderEmail';

export async function parseMsgFile(file: File): Promise<StoredEmail> {
  const [{ default: MsgReader }, XLSX] = await Promise.all([import('@kenjiuno/msgreader'), import('xlsx')]);
  const reader = new (MsgReader as any)(await file.arrayBuffer());
  const fd = reader.getFileData();
  const sentRaw = fd.clientSubmitTime || fd.messageDeliveryTime || fd.creationTime;
  const sent = sentRaw ? new Date(sentRaw).toISOString() : new Date(file.lastModified || Date.now()).toISOString();

  const email: StoredEmail = { id: '', name: file.name, sent, subject: fd.subject || '', pdfs: [], sheets: [], skipped: 0 };
  let sizeSum = 0;
  (fd.attachments || []).forEach((a: any, i: number) => {
    const name: string = a.fileName || a.name || '';
    if (/\.pdf$/i.test(name)) { email.pdfs.push(name); sizeSum += a.contentLength || 0; return; }
    if (/\.xlsx?$/i.test(name)) {
      const att = reader.getAttachment(i);
      sizeSum += att.content.length;
      const p = parseWorkbook(XLSX, att.content);
      p.sheets.forEach(s => email.sheets.push({ ...s, file: name }));
      email.skipped += p.skipped;
    }
  });
  email.id = `${email.sent}|${email.subject}|${sizeSum}`;
  return email;
}
