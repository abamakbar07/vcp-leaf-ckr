/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/inboundPlan.ts - baca email planning inbound customer (Order Material HMS & Order Clove) -> rencana kedatangan.
// Logika murni (tanpa React / server). HTML email sudah diambil di lib/tools/inboundPlanMsg.ts.
//
// Format yang dikenali:
//  - MATERIAL  "Order Material Week NN": tabel berisi blok per kontainer (2 blok berdampingan, tidak selalu sejajar).
//              Blok: Jam datang/muat/selesai, SHIFT, no. kontainer, grade (HMS/TAMBAHAN), tiket 10 digit (= DN), urutan,
//              lalu baris Tanggal | LOT NO | CASE | Gd | Tuj | Tgl selesai fumigasi, Notes, TOTAL.
//              Tanggal di email = tanggal muat di asal; plan kedatangan = H+2.
//  - CLOVE     "Order Clove week NN": tabel datar Week | Month | Material | ETD | ETA | Rit | No SAP (= DN) | No BPPC |
//              No Polisi | Vendor | Lokasi | Batch | Lot | Qty | Order No. Baris lanjutan (batch dipecah) Rit-nya kosong.

export type PlanSource = 'MATERIAL' | 'CLOVE';
export const SOURCE_LABEL: Record<PlanSource, string> = { MATERIAL: 'Material HMS', CLOVE: 'Clove' };
/** Lead time asal -> Karawang (hari) kalau email tidak punya ETA */
export const LEAD_DAYS = 2;

export interface PlanLot { lot: string; qty: number; gd: string; tuj: string; fumigasi: string; batch: string }

export interface PlanShipment {
  key: string;
  source: PlanSource;
  /** Tanggal muat / ETD (YYYY-MM-DD) */
  loadDate: string;
  /** Plan tiba di Karawang (YYYY-MM-DD) */
  eta: string;
  /** Urutan blok (Material) / Rit (Clove) */
  seq: number | null;
  shift: string;
  container: string;
  /** HMS / TAMBAHAN (Material) atau Clove / Gagang (Clove) */
  grade: string;
  dn: string;
  nopol: string;
  vendor: string;
  bppc: string;
  orderNo: string;
  jamDatang: string;
  jamMuat: string;
  jamSelesai: string;
  notes: string;
  lots: PlanLot[];
  /** TOTAL yang tertulis di email (Material), null kalau tidak ada */
  emailTotal: number | null;
  /** Kode gudang tujuan untuk mapping chamber (Tuj, atau nama material untuk Clove) */
  dest: string;
  warnings: string[];
  emailName: string;
  emailSent: string;
  /** Jumlah versi email yang memuat kiriman ini */
  versions: number;
}

export interface ParsedPlanEmail {
  id: string;
  name: string;
  subject: string;
  sent: string;
  source: PlanSource | null;
  shipments: PlanShipment[];
  error?: string;
}

// ---------------------------------------------------------------------------------------------------
// Utilitas
// ---------------------------------------------------------------------------------------------------
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12,
};
const p2 = (n: number) => String(n).padStart(2, '0');
const clean = (s: any) => String(s ?? '').replace(/\s+/g, ' ').trim();

function validYmd(y: number, m: number, d: number): string {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 ? `${y}-${p2(m)}-${p2(d)}` : '';
}

/** "14-Dec-26", "14 Desember 2026", "14.12.2026", "14/12/26", "2026-12-14" -> YYYY-MM-DD ('' kalau bukan tanggal) */
export function parseDate(v: any): string {
  const s = clean(v);
  if (!s) return '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-\s./]([A-Za-z]{3,})[-\s./,]+(\d{2,4})$/.exec(s);
  if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; return mo ? validYmd(+m[3], mo, +m[1]) : ''; }
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(s);
  if (m) return validYmd(+m[3], +m[2], +m[1]);
  return '';
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

const asNum = (v: any): number | null => {
  const s = clean(v).replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
};
const asTime = (v: any) => {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(clean(v));
  return m && +m[1] < 24 && +m[2] < 60 ? `${p2(+m[1])}:${m[2]}` : '';
};
const compact = (v: any) => clean(v).toUpperCase().replace(/\s+/g, '');
const isContainer = (v: string) => /^[A-Z]{4}\d{7}$/.test(compact(v));

// ---------------------------------------------------------------------------------------------------
// HTML -> grid (colspan/rowspan diratakan)
// ---------------------------------------------------------------------------------------------------
/** Teks sel: tiap potongan teks di-trim lalu digabung spasi (sama seperti BeautifulSoup get_text(' ', strip=True)) */
function cellText(el: any): string {
  const parts: string[] = [];
  const walk = (n: any) => {
    if (n.nodeType === 3) { const t = String(n.nodeValue || '').replace(/[\s\u00a0]+/g, ' ').trim(); if (t) parts.push(t); return; }
    if (n.nodeType === 1 && /^(script|style)$/i.test(n.tagName)) return;
    n.childNodes?.forEach?.(walk);
  };
  walk(el);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function tableToGrid(table: any): string[][] {
  const rows = Array.from(table.querySelectorAll('tr') as ArrayLike<any>).filter((tr: any) => tr.closest('table') === table);
  const grid: string[][] = [];
  const spans = new Map<string, string>();
  rows.forEach((tr: any, r) => {
    const out: string[] = [];
    let c = 0;
    const take = () => { while (spans.has(`${r},${c}`)) { out.push(spans.get(`${r},${c}`)!); spans.delete(`${r},${c}`); c++; } };
    Array.from(tr.children as ArrayLike<any>).forEach((cell: any) => {
      if (!/^(td|th)$/i.test(cell.tagName)) return;
      take();
      const text = cellText(cell);
      const cs = Math.max(1, Math.min(50, parseInt(cell.getAttribute('colspan') || '1', 10) || 1));
      const rs = Math.max(1, Math.min(200, parseInt(cell.getAttribute('rowspan') || '1', 10) || 1));
      for (let ro = 0; ro < rs; ro++) for (let co = 0; co < cs; co++) {
        if (ro === 0) out.push(co === 0 ? text : '');
        else spans.set(`${r + ro},${c + co}`, '');
      }
      c += cs;
    });
    take();
    grid.push(out);
  });
  const w = grid.reduce((m, r) => Math.max(m, r.length), 0);
  grid.forEach(r => { while (r.length < w) r.push(''); });
  return grid;
}

/** Potong riwayat reply/forward: ambil isi email terbaru saja */
export function latestHtml(html: string): string {
  // Outlook web/desktop memakai penanda berbeda; ambil yang paling awal
  const markers = [
    /<div[^>]*id=["']?(divRplyFwdMsg|appendonsend)/i,
    /<hr[^>]*>/i,
    /<div[^>]*border-top:\s*solid\s+#E1E1E1/i,
    /<b>(\s*<[^>]+>)*\s*(From|Dari):\s*(<\/[^>]+>\s*)*<\/b>/i,
  ];
  const cut = markers.map(re => re.exec(html)?.index ?? -1).filter(i => i >= 0);
  return cut.length ? html.slice(0, Math.min(...cut)) : html;
}

// ---------------------------------------------------------------------------------------------------
// Format MATERIAL (blok per kontainer)
// ---------------------------------------------------------------------------------------------------
const BLOCK_W = 6;

function parseMaterialGrid(grid: string[][], dateHint: string): PlanShipment[] {
  const at = (r: number, c: number) => (grid[r]?.[c] ?? '').trim();
  const out: PlanShipment[] = [];

  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (!/^tanggal$/i.test(at(r, c))) continue;
      // Header blok: "Tanggal" + "LOT" di kanannya, atau "Jam ..." di 3 baris atasnya (header LOT kadang kosong)
      const rowSlice = grid[r].slice(c, c + BLOCK_W).join(' ');
      const metaRows = [r - 3, r - 2, r - 1].filter(x => x >= 0);
      const metaText = metaRows.map(x => grid[x].slice(c, c + BLOCK_W).join(' | ')).join(' || ');
      if (!/lot/i.test(rowSlice) && !/jam/i.test(metaText)) continue;
      const s = parseBlock(grid, r, c, metaRows, dateHint);
      if (s) out.push(s);
    }
  }
  return out;
}

function parseBlock(grid: string[][], hr: number, c0: number, metaRows: number[], dateHint: string): PlanShipment | null {
  const at = (r: number, c: number) => (grid[r]?.[c] ?? '').trim();

  // 1. Metadata
  let shift = '', container = '', ticket = '', seq: number | null = null;
  let jamDatang = '', jamMuat = '', jamSelesai = '';
  const gradeTokens: string[] = [];
  metaRows.forEach(r => {
    const cells = grid[r].slice(c0, c0 + BLOCK_W).map(x => x.trim());
    cells.forEach((v, i) => {
      if (!v) return;
      const label = v.toLowerCase();
      if (/jam\s*datang/.test(label)) { jamDatang = jamDatang || asTime(v.split(':').slice(1).join(':')) || asTime(cells[i + 1]); return; }
      if (/jam\s*muat/.test(label)) { jamMuat = jamMuat || asTime(v.split(':').slice(1).join(':')) || asTime(cells[i + 1]); return; }
      if (/jam\s*selesai/.test(label)) { jamSelesai = jamSelesai || asTime(v.split(':').slice(1).join(':')) || asTime(cells[i + 1]); return; }
      if (asTime(v) && /^\d{1,2}[:.]\d{2}$/.test(v)) return;
      if (/^shift\s*\d+$/i.test(v)) { shift = v.toUpperCase().replace(/\s+/g, ''); return; }
      if (isContainer(v)) { container = compact(v); return; }
      if (/^\d{8,12}$/.test(v.replace(/\s+/g, ''))) { ticket = v.replace(/\s+/g, ''); return; }
      if (/^\d{1,2}$/.test(v)) { seq = Number(v); return; }
      gradeTokens.push(v);
    });
  });

  // 2. Kolom detail: dari header kalau terbaca, selain itu posisi baku blok
  const col = { tanggal: c0, lot: c0 + 1, qty: c0 + 2, gd: c0 + 3, tuj: c0 + 4, fum: c0 + 5 };
  for (let c = c0 + 1; c < c0 + BLOCK_W; c++) {
    const h = at(hr, c).toLowerCase().replace(/[.:]/g, '').trim();
    if (!h) continue;
    if (/lot/.test(h)) col.lot = c;
    else if (/case|qty|koli/.test(h)) col.qty = c;
    else if (/fumigasi/.test(h)) col.fum = c;
    else if (/^tuj|wh tuj/.test(h)) col.tuj = c;
    else if (/^(gd|gudang|wh asal|wh|lokasi)$/.test(h)) col.gd = c;
  }

  // 3. Baris LOT sampai TOTAL
  const lots: PlanLot[] = [];
  const notes: string[] = [];
  let emailTotal: number | null = null;
  let date = '';
  let lastGd = '', lastTuj = '';
  for (let r = hr + 1; r < grid.length; r++) {
    const first = at(r, c0);
    const slice = grid[r].slice(c0, c0 + BLOCK_W).map(x => x.trim());
    const joined = slice.filter(Boolean).join(' ');
    if (/^total/i.test(first) || /^total\b/i.test(joined)) {
      emailTotal = slice.slice(1).map(asNum).find(n => n !== null) ?? null;
      break;
    }
    if (/^tanggal$/i.test(first) || /jam\s*(datang|muat|selesai)/i.test(joined)) break; // blok berikutnya (TOTAL hilang)
    if (/^notes?\b/i.test(first) || /^notes?\s*:/i.test(joined)) {
      const n = joined.replace(/^notes?\s*:?\s*/i, '').trim();
      if (n) notes.push(n);
      continue;
    }
    const d = parseDate(at(r, col.tanggal));
    if (d && !date) date = d;
    const lot = compact(at(r, col.lot));
    const qty = asNum(at(r, col.qty));
    if (!lot && qty === null) continue;
    if (!lot || qty === null) { if (lot || qty !== null) notes.push(`Baris tidak lengkap: ${joined}`); continue; }
    let gd = compact(at(r, col.gd)), tuj = compact(at(r, col.tuj));
    if (!gd) gd = lastGd; else lastGd = gd;
    if (!tuj) tuj = lastTuj; else lastTuj = tuj;
    lots.push({ lot, qty, gd, tuj, fumigasi: at(r, col.fum), batch: '' });
  }
  if (lots.length === 0) return null;

  const loadDate = date || dateHint;
  const grade = gradeTokens.join(' ').toUpperCase();
  const dest = mostCommon(lots.map(l => l.tuj)) || grade || 'HMS';
  return {
    key: '', source: 'MATERIAL', loadDate, eta: loadDate ? addDays(loadDate, LEAD_DAYS) : '',
    seq, shift, container, grade, dn: ticket, nopol: '', vendor: '', bppc: '', orderNo: '',
    jamDatang, jamMuat, jamSelesai, notes: Array.from(new Set(notes)).join('; '), lots, emailTotal, dest,
    warnings: [], emailName: '', emailSent: '', versions: 1,
  };
}

function mostCommon(vals: string[]): string {
  const m = new Map<string, number>();
  vals.filter(Boolean).forEach(v => m.set(v, (m.get(v) || 0) + 1));
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// ---------------------------------------------------------------------------------------------------
// Format CLOVE (tabel datar)
// ---------------------------------------------------------------------------------------------------
const CLOVE_COLS: Record<string, RegExp> = {
  material: /^material$/, etd: /^etd$/, eta: /^eta$/, rit: /^(rit|ritase|trip)$/, sap: /sap/, bppc: /bppc/,
  nopol: /polisi|nopol/, vendor: /vendor|ekspedisi|transporter/, lokasi: /^(lokasi|gd|gudang)$/, batch: /^batch$/,
  lot: /^lot( no)?$/, qty: /^(qty|quantity|jumlah)$/, order: /order/,
};

function findCloveHeader(grid: string[][]): { row: number; col: Record<string, number> } | null {
  for (let r = 0; r < grid.length; r++) {
    const col: Record<string, number> = {};
    grid[r].forEach((v, c) => {
      const h = v.toLowerCase().replace(/[.:]/g, '').replace(/\s+/g, ' ').trim();
      if (!h) return;
      for (const [k, re] of Object.entries(CLOVE_COLS)) if (col[k] === undefined && re.test(h)) { col[k] = c; break; }
    });
    if (col.lot !== undefined && col.qty !== undefined && (col.rit !== undefined || col.eta !== undefined || col.etd !== undefined)) return { row: r, col };
  }
  return null;
}

function parseCloveGrid(grid: string[][], dateHint: string): PlanShipment[] {
  const h = findCloveHeader(grid);
  if (!h) return [];
  const get = (row: string[], k: string) => (h.col[k] === undefined ? '' : (row[h.col[k]] ?? '').trim());
  const groups = new Map<string, PlanShipment>();
  let prev: Record<string, string> = {};

  for (let r = h.row + 1; r < grid.length; r++) {
    const row = grid[r];
    const lot = compact(get(row, 'lot'));
    const qty = asNum(get(row, 'qty'));
    if (!lot || qty === null) continue;
    const v: Record<string, string> = {};
    Object.keys(CLOVE_COLS).forEach(k => { v[k] = get(row, k); });
    // Baris lanjutan (batch dipecah): Rit kosong -> ikut baris sebelumnya
    if (!v.rit && prev.rit) for (const k of ['rit', 'sap', 'bppc', 'nopol', 'vendor', 'order', 'material', 'etd', 'eta']) if (!v[k]) v[k] = prev[k] || '';
    prev = v;

    const etd = parseDate(v.etd) || dateHint;
    const eta = parseDate(v.eta) || (etd ? addDays(etd, LEAD_DAYS) : '');
    const grade = clean(v.material) || 'Clove';
    const seq = asNum(v.rit);
    const gk = `${grade}|${etd}|${seq ?? v.sap ?? r}`;
    let s = groups.get(gk);
    if (!s) {
      s = {
        key: '', source: 'CLOVE', loadDate: etd, eta, seq: seq === null ? null : Math.trunc(seq), shift: '', container: '',
        grade, dn: compact(v.sap), nopol: clean(v.nopol).toUpperCase(), vendor: clean(v.vendor).toUpperCase(), bppc: clean(v.bppc),
        orderNo: compact(v.order), jamDatang: '', jamMuat: '', jamSelesai: '', notes: '', lots: [], emailTotal: null,
        dest: grade.toUpperCase(), warnings: [], emailName: '', emailSent: '', versions: 1,
      };
      groups.set(gk, s);
    } else {
      const o = compact(v.order);
      if (o && !s.orderNo.split(', ').includes(o)) s.orderNo = s.orderNo ? `${s.orderNo}, ${o}` : o;
    }
    s.lots.push({ lot, qty, gd: compact(v.lokasi), tuj: '', fumigasi: '', batch: clean(v.batch) });
  }
  return Array.from(groups.values());
}

// ---------------------------------------------------------------------------------------------------
// Email -> kiriman
// ---------------------------------------------------------------------------------------------------
/** Tanggal dari kalimat pembuka ("... Tanggal 14.12.2026", "hari ini Selasa 15 Desember 2026") */
export function bodyDateHint(text: string): string {
  const t = clean(text);
  let m = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t);
  if (m) { const d = validYmd(+m[3], +m[2], +m[1]); if (d) return d; }
  m = /(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})/.exec(t);
  if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo) return validYmd(+m[3], mo, +m[1]); }
  return '';
}

export function detectSource(subject: string, grid: string[][]): PlanSource | null {
  if (findCloveHeader(grid)) return 'CLOVE';
  if (grid.some(r => r.some(v => /^tanggal$/i.test(v.trim()))) && grid.some(r => r.some(v => /jam\s*datang/i.test(v)))) return 'MATERIAL';
  if (/clove|gagang|cengkeh/i.test(subject)) return 'CLOVE';
  if (/material/i.test(subject)) return 'MATERIAL';
  return null;
}

/**
 * HTML email (sudah di-parse jadi Document) -> kiriman. `doc` = hasil DOMParser dari latestHtml(html).
 * sentYmd dipakai kalau tanggal tidak ada di tabel maupun kalimat pembuka.
 */
export function parsePlanDocument(doc: any, subject: string, sentYmd: string): { source: PlanSource | null; shipments: PlanShipment[] } {
  const tables = Array.from(doc.querySelectorAll('table') as ArrayLike<any>).filter((t: any) => !t.parentElement?.closest('table'));
  const bodyText = cellText(doc.body || doc);
  const hint = bodyDateHint(bodyText.slice(0, 600)) || sentYmd;
  let source: PlanSource | null = null;
  const shipments: PlanShipment[] = [];
  for (const t of tables) {
    const grid = tableToGrid(t);
    const src = detectSource(subject, grid);
    if (!src) continue;
    const list = src === 'CLOVE' ? parseCloveGrid(grid, hint) : parseMaterialGrid(grid, hint);
    if (list.length) { source = source || src; shipments.push(...list); }
  }
  // Urutan: Material per urutan blok, Clove per material + rit
  shipments.sort((a, b) => a.loadDate.localeCompare(b.loadDate) || a.grade.localeCompare(b.grade) || (a.seq ?? 999) - (b.seq ?? 999));
  return { source, shipments };
}

// ---------------------------------------------------------------------------------------------------
// Gabung banyak email: versi terbaru menang, field kosong diisi dari versi lama
// ---------------------------------------------------------------------------------------------------
const FILL_FIELDS = ['dn', 'container', 'nopol', 'vendor', 'bppc', 'orderNo', 'shift', 'jamDatang', 'jamMuat', 'jamSelesai'] as const;

export const shipmentKey = (s: PlanShipment) =>
  `${s.source}|${s.loadDate}|${s.source === 'CLOVE' ? s.grade.toUpperCase() : ''}|${s.seq ?? s.container ?? s.dn}`;

export function mergeEmails(emails: ParsedPlanEmail[]): PlanShipment[] {
  const sorted = [...emails].filter(e => !e.error).sort((a, b) => a.sent.localeCompare(b.sent));
  const map = new Map<string, PlanShipment>();
  sorted.forEach(e => e.shipments.forEach(s0 => {
    const s: PlanShipment = { ...s0, lots: s0.lots.map(l => ({ ...l })), warnings: [], emailName: e.name, emailSent: e.sent, versions: 1 };
    s.key = shipmentKey(s);
    const old = map.get(s.key);
    if (old) {
      s.versions = old.versions + 1;
      FILL_FIELDS.forEach(f => { if (!s[f] && old[f]) (s as any)[f] = old[f]; });
    }
    map.set(s.key, s);
  }));

  const list = Array.from(map.values());
  // Peringatan
  const byContainer = new Map<string, PlanShipment[]>();
  list.forEach(s => { if (s.container) byContainer.set(`${s.loadDate}|${s.container}`, [...(byContainer.get(`${s.loadDate}|${s.container}`) || []), s]); });
  list.forEach(s => {
    const total = shipmentTotal(s);
    if (s.emailTotal !== null && Math.abs(s.emailTotal - total) > 0.001) s.warnings.push(`TOTAL email ${s.emailTotal}, terbaca ${total}`);
    if (!s.dn) s.warnings.push('DN belum ada');
    if (s.source === 'MATERIAL' && !s.container) s.warnings.push('No. kontainer kosong');
    if (s.source === 'CLOVE' && !s.nopol) s.warnings.push('No. polisi belum ada');
    if (!s.loadDate) s.warnings.push('Tanggal tidak terbaca');
    if (s.container && (byContainer.get(`${s.loadDate}|${s.container}`)?.length || 0) > 1) s.warnings.push('Kontainer dobel di hari yang sama');
    const lotCount = new Map<string, number>();
    s.lots.forEach(l => lotCount.set(l.lot, (lotCount.get(l.lot) || 0) + 1));
    const dup = Array.from(lotCount.entries()).filter(([, n]) => n > 1).map(([k]) => k);
    if (dup.length) s.warnings.push(`LOT dobel (dijumlahkan): ${dup.join(', ')}`);
  });
  return list.sort((a, b) => a.eta.localeCompare(b.eta) || a.source.localeCompare(b.source) || a.grade.localeCompare(b.grade) || (a.seq ?? 999) - (b.seq ?? 999));
}

export const shipmentTotal = (s: PlanShipment) => +s.lots.reduce((t, l) => t + l.qty, 0).toFixed(2);

// ---------------------------------------------------------------------------------------------------
// Output: Plan Loading Dock, dokumen Inbound, rekap
// ---------------------------------------------------------------------------------------------------
export interface DestMap { [dest: string]: { chamber: string; wh: string } }

export function planNotes(s: PlanShipment): string {
  const parts = [
    s.source === 'MATERIAL' ? `${s.grade || 'HMS'} #${s.seq ?? '-'}` : `${s.grade} Rit ${s.seq ?? '-'}`,
    s.loadDate ? `muat ${s.loadDate}` : '',
    s.shift,
    s.nopol ? `Nopol ${s.nopol}` : '',
    s.bppc ? `BPPC ${s.bppc}` : '',
    s.orderNo ? `Order ${s.orderNo}` : '',
    `${s.lots.length} lot / ${shipmentTotal(s)}`,
  ];
  return parts.filter(Boolean).join(' · ').slice(0, 300);
}

/** Baris untuk POST /api/dock/plans (dan Excel template Plan Dock). Trip Material dikosongkan: urutan kedatangan tidak pasti. */
export function toDockPlan(s: PlanShipment, map: DestMap) {
  return {
    plan_date: s.eta,
    slot_time: '',
    vendor_name: s.vendor,
    direction: 'UNLOADING',
    material: 'LEAF_CLOVE',
    container_no: s.container,
    dn_no: s.dn,
    trip_no: s.source === 'CLOVE' && s.seq ? String(s.seq) : '',
    chamber: map[s.dest]?.chamber || '',
    dock_no: '',
    notes: planNotes(s),
  };
}

export function dockPlanExcelRows(list: PlanShipment[], map: DestMap) {
  return list.map(s => {
    const p = toDockPlan(s, map);
    return {
      plan_date: p.plan_date, slot_time: '', vendor: p.vendor_name, kegiatan: p.direction, jenis: p.material, container_no: p.container_no,
      dn_no: p.dn_no, trip: p.trip_no, chamber: p.chamber, dock: '', notes: p.notes,
    };
  });
}

/** Dokumen inbound (POST /api/inbound/docs {docs}). Clove tanpa kontainer -> No. Polisi jadi No. Container. */
export function toInboundDoc(s: PlanShipment, map: DestMap) {
  return {
    wh_id: map[s.dest]?.wh || '',
    container_no: s.container || s.nopol.replace(/\s+/g, ''),
    dn_no: s.dn,
    trip_no: s.seq ? String(s.seq) : '',
    doc_date: s.eta,
    notes: planNotes(s),
    items: s.lots.map(l => ({ sku: l.lot, expected_qty: l.qty, description: l.batch, uom: 'BOX' })),
  };
}

export function inboundExcelRows(list: PlanShipment[], map: DestMap) {
  return list.flatMap(s => {
    const d = toInboundDoc(s, map);
    return d.items.map(it => ({
      Tanggal: d.doc_date, 'Container No': d.container_no, 'DN No': d.dn_no, Rit: d.trip_no, SKU: it.sku, 'Qty (BOX)': it.expected_qty,
      Deskripsi: it.description, UOM: it.uom, WHID: d.wh_id,
    }));
  });
}

export function recapExcelRows(list: PlanShipment[]) {
  return list.flatMap(s => s.lots.map(l => ({
    Sumber: SOURCE_LABEL[s.source], 'Tgl Muat/ETD': s.loadDate, 'Plan Tiba': s.eta, Urutan: s.seq ?? '', Shift: s.shift,
    'No Kontainer': s.container, 'No Polisi': s.nopol, Grade: s.grade, DN: s.dn, Vendor: s.vendor, BPPC: s.bppc, 'Order No': s.orderNo,
    'Jam Datang': s.jamDatang, 'Jam Muat': s.jamMuat, 'Jam Selesai': s.jamSelesai, LOT: l.lot, Qty: l.qty, 'Gd Asal': l.gd, 'Gd Tujuan': l.tuj,
    Batch: l.batch, 'Tgl Fumigasi': l.fumigasi, Notes: s.notes, Peringatan: s.warnings.join('; '), Email: s.emailName,
  })));
}
