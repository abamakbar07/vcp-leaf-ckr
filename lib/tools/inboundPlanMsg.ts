/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/inboundPlanMsg.ts - baca file .msg (Outlook) di browser -> kiriman planning inbound.
// HTML diambil dari PR_HTML kalau ada; kalau tidak, dari RTF terkompresi (HTML terbungkus RTF).
import { latestHtml, parsePlanDocument, type ParsedPlanEmail } from './inboundPlan';
import { decompressRtf, rtfToHtml } from './rtfHtml';

const p2 = (n: number) => String(n).padStart(2, '0');
const localYmd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

function emailHtml(fd: any): string {
  if (typeof fd.bodyHtml === 'string' && fd.bodyHtml.trim()) return fd.bodyHtml;
  if (fd.html instanceof Uint8Array && fd.html.length) return new TextDecoder('utf-8').decode(fd.html);
  if (fd.compressedRtf instanceof Uint8Array && fd.compressedRtf.length) {
    const h = rtfToHtml(decompressRtf(fd.compressedRtf));
    if (h) return h;
  }
  if (typeof fd.body === 'string' && fd.body.trim()) {
    // Email teks biasa: tidak ada tabel yang bisa dibaca
    return `<pre>${fd.body.replace(/[&<>]/g, (c: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string))}</pre>`;
  }
  return '';
}

export async function parsePlanMsg(file: File): Promise<ParsedPlanEmail> {
  const mod: any = await import('@kenjiuno/msgreader');
  const MsgReader = mod.default?.default || mod.default || mod; // interop CJS/ESM berbeda antar bundler
  const buf = await file.arrayBuffer();
  const base: ParsedPlanEmail = { id: '', name: file.name, subject: '', sent: '', source: null, shipments: [] };
  try {
    const reader = new MsgReader(buf);
    const fd = reader.getFileData();
    if (fd.error) throw new Error(String(fd.error));
    const sentRaw = fd.clientSubmitTime || fd.messageDeliveryTime || fd.creationTime;
    const sentDate = sentRaw ? new Date(sentRaw) : new Date(file.lastModified || Date.now());
    base.sent = sentDate.toISOString();
    base.subject = fd.subject || '';
    base.id = `${base.sent}|${base.subject}|${file.size}`;

    const html = emailHtml(fd);
    if (!html) throw new Error('Isi email tidak terbaca.');
    const doc = new DOMParser().parseFromString(latestHtml(html), 'text/html');
    const r = parsePlanDocument(doc, base.subject, localYmd(sentDate));
    if (!r.source || r.shipments.length === 0) throw new Error('Tabel planning tidak ditemukan di email terbaru.');
    return { ...base, ...r };
  } catch (e) {
    return { ...base, id: base.id || `${file.name}|${file.size}`, error: e instanceof Error ? e.message : String(e) };
  }
}
