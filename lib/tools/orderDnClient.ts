// lib/tools/orderDnClient.ts - BROWSER. Upload PDF DN dari email order ke server + sinkron DN per order (PO + ETA),
// supaya halaman Surat Jalan bisa menyarankan & mencetak DN. Semua lewat /api/tools/order-dn/* (modul admin).
import { api } from '@/lib/apiClient';
import type { OrderGroup, StoredEmail } from '@/lib/tools/orderEmail';
import type { MsgPdf } from '@/lib/tools/orderEmailMsg';
import { DN_MAX_BYTES, dnFromFileName, isValidDn, normEta, type DnLinkGroup } from '@/lib/tools/orderDn';

/** Cache DN -> tanggal email asal PDF yang sudah ada di server (per sesi halaman) */
export type ServerDnCache = Map<string, string | null>;

export interface PdfUploadResult { uploaded: number; skipped: number; failed: number; failedDns: string[] }

/** Status per PDF DN selama upload (untuk progress di UI) */
export type DnUploadState = 'uploading' | 'uploaded' | 'skipped' | 'failed';
export type DnProgress = (ev: { dn: string; state: DnUploadState; index: number; total: number; error?: string }) => void;

/**
 * Upload lampiran PDF DN satu email. PDF yang sudah ada di server dilewati, kecuali email ini lebih baru
 * (DN dikirim ulang / direvisi) sehingga menimpa file lama.
 */
export async function uploadEmailPdfs(email: StoredEmail, pdfs: MsgPdf[], cache: ServerDnCache, onProgress?: DnProgress): Promise<PdfUploadResult> {
  const res: PdfUploadResult = { uploaded: 0, skipped: 0, failed: 0, failedDns: [] };
  const items = pdfs
    .map(p => ({ ...p, dn: dnFromFileName(p.name) }))
    .filter(p => isValidDn(p.dn) && p.bytes.length > 0 && p.bytes.length <= DN_MAX_BYTES);
  res.skipped += pdfs.length - items.length;
  if (!items.length) return res;

  const unknown = items.map(p => p.dn).filter(dn => !cache.has(dn));
  if (unknown.length) {
    const { dns } = await api<{ dns: { dn: string; sent: string | null }[] }>('/api/tools/order-dn/existing', { method: 'POST', json: { dns: unknown } });
    dns.forEach(d => cache.set(d.dn, d.sent));
  }

  for (let i = 0; i < items.length; i++) {
    const p = items[i];
    const ev = { dn: p.dn, index: i + 1, total: items.length };
    const stored = cache.get(p.dn);
    if (stored !== undefined && (!stored || new Date(stored).getTime() >= new Date(email.sent).getTime())) {
      res.skipped++; onProgress?.({ ...ev, state: 'skipped' }); continue;
    }
    onProgress?.({ ...ev, state: 'uploading' });
    try {
      const { signedUrl } = await api<{ signedUrl: string }>('/api/tools/order-dn/upload-url', {
        method: 'POST', json: { dn: p.dn, size_bytes: p.bytes.length },
      });
      const fd = new FormData();
      fd.append('cacheControl', '3600');
      fd.append('', new Blob([p.bytes as BlobPart], { type: 'application/pdf' }), p.name);
      const put = await fetch(signedUrl, { method: 'PUT', body: fd });
      if (!put.ok) throw new Error(`Upload ke storage gagal (${put.status})`);
      await api('/api/tools/order-dn', {
        method: 'POST',
        json: { dn: p.dn, file_name: p.name, size_bytes: p.bytes.length, email_sent: email.sent, email_subject: email.subject },
      });
      cache.set(p.dn, email.sent);
      res.uploaded++;
      onProgress?.({ ...ev, state: 'uploaded' });
    } catch (err) {
      console.error('Upload PDF DN', p.name, err);
      res.failed++; res.failedDns.push(p.dn);
      onProgress?.({ ...ev, state: 'failed', error: err instanceof Error ? err.message : String(err) });
    }
  }
  return res;
}

/** Link DN per (kategori, tanggal kirim) dari versi email TERBARU. Tanggal kirim tak terbaca dilewati. */
export function linkGroupsFromModel(groups: OrderGroup[]): DnLinkGroup[] {
  return groups
    .filter(g => /^\d{4}-\d{2}-\d{2}$/.test(g.sendDate))
    .map(g => ({
      category: g.category, send_date: g.sendDate, email_sent: g.latest.sent,
      rows: g.latest.rows.filter(r => r.dn).map(r => ({ po: r.po, eta: normEta(r.eta), dn: String(r.dn).trim() })),
    }));
}

/** Kirim link DN ke server (diganti per tanggal kirim + kategori). Mengembalikan jumlah link tersimpan. */
export async function syncDnLinks(groups: OrderGroup[]): Promise<number> {
  const payload = linkGroupsFromModel(groups);
  if (!payload.length) return 0;
  let total = 0;
  for (let i = 0; i < payload.length; i += 50) {
    const { links } = await api<{ links: number }>('/api/tools/order-dn/links', { method: 'POST', json: { groups: payload.slice(i, i + 50) } });
    total += links;
  }
  return total;
}
