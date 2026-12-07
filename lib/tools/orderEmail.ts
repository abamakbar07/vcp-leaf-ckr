// lib/tools/orderEmail.ts - logika inti tool "Order Email" (admin): baca Excel order Leaf (HMS & PMID) dari email,
// gabungkan versi per tanggal kirim, deteksi revisi, dan ubah ke baris Import Order Admin Panel.
// Tanpa UI dan tanpa akses database (murni fungsi), supaya mudah dites.

export type OrderCategory = 'HMS' | 'PMID';

export interface OrderRow {
  po: string;
  lot: string | null;
  qty: number | null;
  netto: number | null;
  mat: string | null;
  gudang: string | null;
  dn: string | null;
  blend: string | null;
  /** HH:mm */
  eta: string | null;
  /** jumlah baris Excel yang digabung (PO + LOT yang sama muncul lebih dari sekali) */
  lines?: number;
}

export interface OrderSheet { category: OrderCategory; sendDate: string; rows: OrderRow[]; file?: string }

export interface StoredEmail {
  id: string;
  name: string;
  /** ISO UTC */
  sent: string;
  subject: string;
  pdfs: string[];
  sheets: OrderSheet[];
  /** sheet yang dilewati (bukan HMS/PMID, mis. Clove & CSF) */
  skipped: number;
}

const MONTHS: Record<string, number> = {
  januari: 1, january: 1, jan: 1, februari: 2, february: 2, feb: 2, maret: 3, march: 3, mar: 3,
  april: 4, apr: 4, mei: 5, may: 5, juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7,
  agustus: 8, august: 8, agu: 8, aug: 8, september: 9, sep: 9, sept: 9, oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nov: 11, desember: 12, december: 12, des: 12, dec: 12,
};
const LEAF: Record<string, OrderCategory> = { HMS: 'HMS', PMID: 'PMID' };
const pad = (n: number) => (n < 10 ? '0' : '') + n;

/** "Kirim Senin 07 Desember 2026" -> "2026-12-07" */
export function parseSendDate(text: unknown): string | null {
  if (!text) return null;
  const m = String(text).match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const mon = MONTHS[m[2].toLowerCase()];
  return mon ? `${m[3]}-${pad(mon)}-${pad(parseInt(m[1], 10))}` : null;
}

/** Pecahan hari Excel (0.2604), Date, atau teks "06:15" -> "06:15" */
export function parseTime(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    let mins = Math.round((v % 1) * 1440);
    if (mins >= 1440) mins = 0;
    return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
  }
  if (v instanceof Date) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
  const m = String(v).match(/(\d{1,2})[:.](\d{2})/);
  return m ? `${pad(parseInt(m[1], 10))}:${m[2]}` : String(v);
}

const str = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());
const num = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
};

type XlsxModule = typeof import('xlsx');

/** Baca satu workbook email. Hanya sheet HMS / PMID (sel A1) yang diambil. */
export function parseWorkbook(XLSX: XlsxModule, bytes: Uint8Array | ArrayBuffer): { sheets: OrderSheet[]; skipped: number } {
  const wb = XLSX.read(bytes, { type: 'array' });
  const out: { sheets: OrderSheet[]; skipped: number } = { sheets: [], skipped: 0 };
  wb.SheetNames.forEach(name => {
    const ws = wb.Sheets[name];
    const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: false });
    const cat = LEAF[String(grid[0]?.[0] ?? '').trim().toUpperCase()];
    if (!cat) { out.skipped++; return; }

    let sendDate: string | null = null;
    let hi = -1;
    for (let i = 0; i < Math.min(grid.length, 12); i++) {
      const r = grid[i] || [];
      if (!sendDate && r[0] != null) sendDate = parseSendDate(r[0]);
      if (r.some(c => c != null && String(c).trim().toUpperCase() === 'NO PO')) { hi = i; break; }
    }
    if (hi < 0) { out.skipped++; return; }

    const head = (grid[hi] || []).map(c => (c == null ? '' : String(c).trim().toUpperCase()));
    const col = (n: string) => head.indexOf(n);
    const c = {
      po: col('NO PO'), lot: col('LOT'), qty: col('QTY'), netto: col('NETTO'), mat: col('DETAIL MATERIAL'),
      gudang: col('GUDANG'), dn: col('NO DN'), blend: col('BLEND'), eta: col('ETA'),
    };
    const at = (g: unknown[], i: number) => (i >= 0 ? g[i] : null);

    const merged: OrderRow[] = [];
    const idx = new Map<string, number>();
    for (let i = hi + 1; i < grid.length; i++) {
      const g = grid[i];
      if (!g || g[c.po] == null || String(g[c.po]).trim() === '') continue;
      const r: OrderRow = {
        po: String(g[c.po]).trim(), lot: str(at(g, c.lot)), qty: num(at(g, c.qty)), netto: num(at(g, c.netto)),
        mat: str(at(g, c.mat)), gudang: str(at(g, c.gudang)), dn: str(at(g, c.dn)), blend: str(at(g, c.blend)),
        eta: parseTime(at(g, c.eta)),
      };
      // PO + LOT yang sama di dua baris (mis. 2 pallet beda netto) digabung supaya tidak terbaca sebagai revisi
      const k = `${r.po}|${r.lot}`;
      const at0 = idx.get(k);
      if (at0 == null) { idx.set(k, merged.length); merged.push(r); continue; }
      const m = merged[at0];
      m.qty = (m.qty || 0) + (r.qty || 0);
      if (r.netto != null || m.netto != null) m.netto = (m.netto || 0) + (r.netto || 0);
      m.lines = (m.lines || 1) + 1;
    }
    out.sheets.push({ category: cat, sendDate: sendDate || 'unknown', rows: merged });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Diff antar versi
// ---------------------------------------------------------------------------------------------

export interface FieldChange { row: OrderRow; from: string | number | null; to: string | number | null }

export interface RowsDiff {
  first: boolean;
  added: OrderRow[];
  removed: OrderRow[];
  qty: FieldChange[];
  eta: FieldChange[];
  blend: FieldChange[];
  dnFill: number;
  dnChange: FieldChange[];
  nettoFill: number;
  nettoChange: FieldChange[];
  other: FieldChange[];
}

const rowKey = (r: OrderRow) => `${r.po}|${r.lot}`;

export function diffRows(prev: OrderRow[] | null, curr: OrderRow[]): RowsDiff {
  const d: RowsDiff = { first: !prev, added: [], removed: [], qty: [], eta: [], blend: [], dnFill: 0, dnChange: [], nettoFill: 0, nettoChange: [], other: [] };
  if (!prev) return d;
  const A = new Map(prev.map(r => [rowKey(r), r] as const));
  const B = new Map(curr.map(r => [rowKey(r), r] as const));
  curr.forEach(r => { if (!A.has(rowKey(r))) d.added.push(r); });
  prev.forEach(r => { if (!B.has(rowKey(r))) d.removed.push(r); });
  curr.forEach(b => {
    const a = A.get(rowKey(b));
    if (!a) return;
    if (a.qty !== b.qty) d.qty.push({ row: b, from: a.qty, to: b.qty });
    if (a.eta !== b.eta) d.eta.push({ row: b, from: a.eta, to: b.eta });
    if (a.blend !== b.blend) d.blend.push({ row: b, from: a.blend, to: b.blend });
    if (a.dn !== b.dn) { if (a.dn == null) d.dnFill++; else d.dnChange.push({ row: b, from: a.dn, to: b.dn }); }
    if (a.netto !== b.netto) { if (a.netto == null) d.nettoFill++; else d.nettoChange.push({ row: b, from: a.netto, to: b.netto }); }
    if (a.gudang !== b.gudang || a.mat !== b.mat) d.other.push({ row: b, from: `${a.gudang ?? ''} ${a.mat ?? ''}`.trim(), to: `${b.gudang ?? ''} ${b.mat ?? ''}`.trim() });
  });
  return d;
}

/** "substantif" = lebih dari sekadar DN / netto yang baru diisi */
export const isSubstantive = (d: RowsDiff) =>
  d.first || d.added.length > 0 || d.removed.length > 0 || d.qty.length > 0 || d.eta.length > 0 || d.blend.length > 0 ||
  d.dnChange.length > 0 || d.nettoChange.length > 0 || d.other.length > 0;

const isEmptyDiff = (d: RowsDiff) => !isSubstantive(d) && !d.dnFill && !d.nettoFill;

export function describeDiff(d: RowsDiff): string[] {
  if (d.first) return ['Order baru'];
  const out: string[] = [];
  if (d.added.length) out.push(`+${d.added.length} baris baru`);
  if (d.removed.length) out.push(`−${d.removed.length} baris dihapus`);
  if (d.qty.length) out.push(`${d.qty.length} qty berubah`);
  if (d.eta.length) out.push(`${d.eta.length} ETA berubah`);
  if (d.blend.length) out.push(`${d.blend.length} blend berubah`);
  if (d.dnChange.length) out.push(`${d.dnChange.length} DN diganti`);
  if (d.nettoChange.length) out.push(`${d.nettoChange.length} netto diganti`);
  if (d.other.length) out.push(`${d.other.length} gudang/material berubah`);
  if (d.dnFill) out.push(`DN terisi ${d.dnFill} baris`);
  if (d.nettoFill) out.push(`netto terisi ${d.nettoFill} baris`);
  return out.length ? out : ['Tidak ada perubahan'];
}

// ---------------------------------------------------------------------------------------------
// Model: gabungkan semua email -> versi terbaru per (kategori, tanggal kirim)
// ---------------------------------------------------------------------------------------------

export interface OrderVersion {
  emailId: string;
  sent: string;
  subject: string;
  rows: OrderRow[];
  diff: RowsDiff;
  ackKey: string;
  acked: boolean;
  substantive: boolean;
  empty: boolean;
}

export interface OrderStats {
  po: number; lots: number; qty: number; netto: number;
  dnFilled: number; dnDistinct: number; pdfHave: number; pdfMissing: string[];
}

export interface OrderGroup {
  key: string;
  category: OrderCategory;
  sendDate: string;
  versions: OrderVersion[];
  latest: OrderVersion;
  stats: OrderStats;
  /** versi yang belum ditandai dicek dan bukan sekadar sama dengan sebelumnya */
  pending: OrderVersion[];
  /** ada revisi sungguhan (bukan order baru / bukan isi DN) yang belum dicek */
  pendingRevision: boolean;
  pendingNew: boolean;
}

export type Acks = Record<string, boolean>;

export function buildModel(emails: StoredEmail[], acks: Acks): OrderGroup[] {
  const sorted = emails.slice().sort((a, b) => (a.sent < b.sent ? -1 : a.sent > b.sent ? 1 : 0));
  const pdfSeen = new Set<string>();
  sorted.forEach(e => e.pdfs.forEach(p => pdfSeen.add(p.replace(/\.pdf$/i, ''))));

  const groups = new Map<string, { category: OrderCategory; sendDate: string; versions: OrderVersion[] }>();
  sorted.forEach(e => e.sheets.forEach(s => {
    const k = `${s.category}|${s.sendDate}`;
    const g = groups.get(k) || { category: s.category, sendDate: s.sendDate, versions: [] };
    groups.set(k, g);
    g.versions.push({
      emailId: e.id, sent: e.sent, subject: e.subject, rows: s.rows, diff: diffRows(null, []), ackKey: '', acked: false, substantive: false, empty: false,
    });
  }));

  const list: OrderGroup[] = [];
  groups.forEach((g, key) => {
    let prev: OrderRow[] | null = null;
    g.versions.forEach(v => {
      v.diff = diffRows(prev, v.rows);
      v.ackKey = `${g.category}|${g.sendDate}|${v.emailId}`;
      v.acked = !!acks[v.ackKey];
      v.substantive = isSubstantive(v.diff);
      v.empty = isEmptyDiff(v.diff);
      prev = v.rows;
    });
    const latest = g.versions[g.versions.length - 1];
    const pos = new Set<string>();
    const dns = new Set<string>();
    let qty = 0, netto = 0, dnFilled = 0;
    latest.rows.forEach(r => {
      pos.add(r.po); qty += r.qty || 0; netto += r.netto || 0;
      if (r.dn) { dnFilled++; dns.add(r.dn); }
    });
    const dnList = Array.from(dns);
    const pending = g.versions.filter(v => !v.acked && !v.empty);
    list.push({
      key, category: g.category, sendDate: g.sendDate, versions: g.versions, latest,
      stats: {
        po: pos.size, lots: latest.rows.length, qty, netto, dnFilled, dnDistinct: dnList.length,
        pdfHave: dnList.filter(d => pdfSeen.has(d)).length, pdfMissing: dnList.filter(d => !pdfSeen.has(d)),
      },
      pending,
      pendingRevision: pending.some(v => v.substantive && !v.diff.first),
      pendingNew: pending.some(v => v.diff.first),
    });
  });
  list.sort((a, b) => (a.sendDate < b.sendDate ? -1 : a.sendDate > b.sendDate ? 1 : a.category < b.category ? -1 : 1));
  return list;
}

// ---------------------------------------------------------------------------------------------
// Export ke format Import Order (Admin Panel -> 2. Import Order HMS)
// ---------------------------------------------------------------------------------------------

/** Kolom persis seperti ORDER_TEMPLATE di lib/excel.ts */
export interface ImportOrderRow {
  wh_id: string;
  po_number: string;
  lot_code: string;
  qty_usage_ct: number;
  arrival_date: string;
  arrival_time: string;
  blend_code: string;
}

export interface DetailRow {
  Kategori: string;
  'Tanggal Kirim': string;
  'PO (di email)': string;
  'PO (import)': string;
  Lot: string;
  'Qty (CT)': number | string;
  'Netto (kg)': number | string;
  Material: string;
  Gudang: string;
  'NO DN': string;
  Blend: string;
  ETA: string;
  'Versi email': string;
  Catatan: string;
}

export interface ExportResult {
  importRows: ImportOrderRow[];
  detailRows: DetailRow[];
  /** hal yang perlu dicek manual sebelum upload */
  warnings: string[];
}

/** "101438141, 101438142, 101438143" -> 3 nomor PO. PO biasa -> [po]. */
export function splitPo(po: string): string[] {
  const m = po.match(/\d{6,}/g);
  return m && m.length > 1 ? m : [po];
}

const fmtSentShort = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * Susun baris Import Order dari versi TERBARU tiap grup.
 * - PO gabungan di satu sel (mis. "A, B, C") dipecah per PO dengan qty dibagi rata kalau habis dibagi; kalau tidak habis,
 *   baris dibiarkan apa adanya dan diberi peringatan (jangan diupload sebelum dibereskan).
 * - Baris tanpa ETA diberi peringatan (Import Order akan memakai 06:00).
 * - PO + ETA yang sama di tanggal kirim berbeda akan saling menimpa di database (kunci order = PO + RIT): diberi peringatan.
 */
export function buildImportRows(groups: OrderGroup[], whId: string): ExportResult {
  const importRows: ImportOrderRow[] = [];
  const detailRows: DetailRow[] = [];
  const warnings: string[] = [];
  const dateOfKey = new Map<string, string>();
  const collided = new Set<string>();
  const splitNotes = new Set<string>();

  groups.forEach(g => {
    g.latest.rows.forEach(r => {
      const pos = splitPo(r.po);
      const qty = r.qty ?? 0;
      const evenSplit = pos.length > 1 && Number.isInteger(qty / pos.length);
      const targets = pos.length > 1 && !evenSplit ? [r.po] : pos;
      const perPoQty = targets.length > 1 ? qty / targets.length : qty;
      const notes: string[] = [];
      if (pos.length > 1) {
        if (evenSplit) { notes.push(`PO gabungan dipecah ${pos.length} PO, qty dibagi rata`); splitNotes.add(`${g.category} ${g.sendDate}: ${r.po}`); }
        else { notes.push('PO GABUNGAN tidak habis dibagi, cek manual'); warnings.push(`${g.category} ${g.sendDate} PO "${r.po}" lot ${r.lot}: qty ${qty} tidak habis dibagi ${pos.length} PO. Baris ini perlu dipecah manual.`); }
      }
      if (!r.eta) { notes.push('ETA kosong'); warnings.push(`${g.category} ${g.sendDate} PO ${r.po} lot ${r.lot}: ETA kosong (Import Order akan memakai 06:00).`); }
      if (!r.lot) { notes.push('LOT kosong'); warnings.push(`${g.category} ${g.sendDate} PO ${r.po}: LOT kosong, baris dilewati di Import Order.`); }

      targets.forEach(po => {
        const key = `${po}|${r.eta ?? '06:00'}`;
        const seenDate = dateOfKey.get(key);
        if (seenDate && seenDate !== g.sendDate && !collided.has(key)) {
          collided.add(key);
          warnings.push(`PO ${po} dengan ETA ${r.eta ?? '06:00'} ada di dua tanggal kirim (${seenDate} dan ${g.sendDate}). Di database kunci order = PO + RIT, jadi salah satu akan menimpa yang lain.`);
        }
        if (!seenDate) dateOfKey.set(key, g.sendDate);

        if (r.lot) {
          importRows.push({
            wh_id: whId, po_number: po, lot_code: r.lot, qty_usage_ct: perPoQty,
            arrival_date: g.sendDate, arrival_time: r.eta ?? '', blend_code: r.blend ?? '-',
          });
        }
        detailRows.push({
          Kategori: g.category, 'Tanggal Kirim': g.sendDate, 'PO (di email)': r.po, 'PO (import)': po, Lot: r.lot ?? '',
          'Qty (CT)': perPoQty, 'Netto (kg)': r.netto ?? '', Material: r.mat ?? '', Gudang: r.gudang ?? '',
          'NO DN': r.dn ?? '', Blend: r.blend ?? '', ETA: r.eta ?? '', 'Versi email': fmtSentShort(g.latest.sent), Catatan: notes.join('; '),
        });
      });
    });
    if (g.pending.length) warnings.push(`${g.category} ${g.sendDate}: masih ada versi yang belum ditandai "sudah dicek" (${g.pending.length}). Pastikan ini memang versi yang mau diupload.`);
  });

  return { importRows, detailRows, warnings };
}
