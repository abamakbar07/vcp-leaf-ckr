// lib/monitoringReportExport.ts - BROWSER. Report Monitoring Terpadu (template "EVIDENCE MONITORING MATERIAL")
// dan ZIP foto evidence untuk satu tanggal order (+ filter WH / RIT dashboard).
// Server hanya memberi data + URL foto (/api/reports/monitoring). Foto diambil browser langsung dari Storage
// (bucket publik), lalu Excel (ExcelJS, thumbnail foto di sel) dan ZIP (JSZip) disusun di browser:
// tidak ada batas ukuran response / timeout serverless walau fotonya ratusan.
import { api } from './apiClient';
import { fmtDate, fmtDateTime, fmtEta } from '@/config/reportShare';
import {
  MONITORING_PHOTO_SLOTS, type MonitoringPhoto, type MonitoringReport, type MonitoringReportRow,
} from './reports/monitoringReportTypes';

export type Progress = (text: string, done?: number, total?: number) => void;

const BUCKET = 'staging-evidence';
/** Hanya URL publik bucket evidence yang diunduh */
const isEvidenceUrl = (url: string) => /^https:\/\//.test(url) && url.includes(`/public/${BUCKET}/`);
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'NA';
const hhmm = (eta: string) => fmtEta(eta).replace(':', '') || 'NA';

export const fetchMonitoringReport = (date: string, wh: string, rit: string) =>
  api<MonitoringReport>(`/api/reports/monitoring?${new URLSearchParams({ date, wh, rit })}`);

/** Bulanan (menu Admin): satu bulan kalender, per WH */
export const fetchMonthlyMonitoringReport = (month: string, wh: string) =>
  api<MonitoringReport>(`/api/reports/monitoring?${new URLSearchParams({ month, wh })}`);

const isMulti = (r: MonitoringReport) => r.from !== r.to;
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}-${ymd.slice(5, 7)}`;

export const reportPhotoUrls = (r: MonitoringReport) =>
  Array.from(new Set(r.rows.flatMap(row => MONITORING_PHOTO_SLOTS.flatMap(s => row.photos[s.key].map(p => p.url))).filter(isEvidenceUrl)));

const periodName = (r: MonitoringReport) => (!isMulti(r) ? r.from : `${r.from}_sd_${r.to}`);
const baseName = (r: MonitoringReport) => `${periodName(r)}_${r.wh === 'ALL' ? 'SemuaWH' : safe(r.wh)}${r.rit === 'ALL' ? '' : `_RIT-${hhmm(r.rit)}`}`;
const periodText = (r: MonitoringReport) => (!isMulti(r) ? fmtDate(r.from) : `${fmtDate(r.from)} s.d. ${fmtDate(r.to)}`);

/** Path file foto di ZIP (dipakai juga di sheet "Daftar Foto" supaya mudah dicocokkan) */
function photoPaths(row: MonitoringReportRow, multiDay: boolean): { slotIdx: number; photo: MonitoringPhoto; path: string }[] {
  // Rentang beberapa hari: dikelompokkan per tanggal dulu
  const folder = `${multiDay ? `${row.date}/` : ''}${safe(row.wh)}_ETA-${hhmm(row.eta)}_PO-${safe(row.po)}`;
  return MONITORING_PHOTO_SLOTS.flatMap((s, slotIdx) => row.photos[s.key].map((photo, i, arr) => ({
    slotIdx, photo,
    path: `${folder}/${String(slotIdx + 1).padStart(2, '0')}_${s.file}${arr.length > 1 ? `_${i + 1}` : ''}.jpg`,
  })));
}

const FETCH_TIMEOUT_MS = 30000; // per foto; koneksi macet tidak boleh menahan seluruh export

/** Unduh foto (paralel terbatas). Foto gagal / timeout -> tidak ada di map (dicatat, proses lanjut). */
async function fetchBlobs(urls: string[], onProgress: Progress, label: string): Promise<{ blobs: Map<string, Blob>; failed: string[] }> {
  const blobs = new Map<string, Blob>();
  const failed: string[] = [];
  let idx = 0, done = 0;
  onProgress(label, 0, urls.length);
  const worker = async () => {
    while (idx < urls.length) {
      const url = urls[idx++];
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        const b = res.ok ? await res.blob() : null;
        if (b && b.size > 0) blobs.set(url, b); else failed.push(url);
      } catch { failed.push(url); } finally { clearTimeout(timer); }
      onProgress(label, ++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker));
  return { blobs, failed };
}

interface Thumb { base64: string; w: number; h: number }
const THUMB_MAX = 320; // px sisi terpanjang; cukup tajam untuk dilihat di sel, file Excel tetap kecil

async function makeThumb(blob: Blob): Promise<Thumb | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, THUMB_MAX / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d')?.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), w, h };
  } catch { return null; }
}

/**
 * Thumbnail default "Photos Not Available" (4:3, sama dengan foto kamera), digambar di canvas saat export.
 * Dipakai di setiap slot foto evidence yang kosong, URL-nya tidak valid, gagal diunduh / timeout, atau gagal dibaca.
 */
function makePlaceholderThumb(): Thumb | null {
  try {
    const w = THUMB_MAX, h = Math.round((THUMB_MAX * 3) / 4);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#E5E7EB';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#9CA3AF';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    // Ikon kamera dicoret
    const cx = w / 2, cy = 62;
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#6B7280';
    ctx.strokeRect(cx - 34, cy - 20, 68, 46);
    ctx.strokeRect(cx - 12, cy - 30, 24, 10);
    ctx.beginPath(); ctx.arc(cx, cy + 3, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 44, cy + 36); ctx.lineTo(cx + 44, cy - 36); ctx.stroke();
    // Teks besar supaya tetap terbaca setelah diperkecil di sel Excel
    ctx.fillStyle = '#4B5563';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 44px Arial, Helvetica, sans-serif';
    ctx.fillText('Photos', cx, 150);
    ctx.fillText('Not Available', cx, 200, w - 20);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), w, h };
  } catch { return null; }
}

async function makeThumbs(blobs: Map<string, Blob>, onProgress: Progress): Promise<Map<string, Thumb>> {
  const out = new Map<string, Thumb>();
  let done = 0;
  for (const [url, b] of blobs) {
    const t = await makeThumb(b);
    if (t) out.set(url, t);
    onProgress('Menyiapkan thumbnail foto', ++done, blobs.size);
  }
  return out;
}

// ---- Excel (layout template) ----
const COLS: { header: string; width: number }[] = [
  { header: 'WH', width: 8 }, { header: 'PO', width: 13 }, { header: 'ETA', width: 7 }, { header: 'Blend / Formula', width: 11 },
  { header: 'Qty Box', width: 8 }, { header: 'LIST SKU', width: 22 }, { header: 'No Kain Mori', width: 11 }, { header: 'Total Kain Mori', width: 9 },
  { header: 'Total Serrico Trap', width: 9 }, { header: 'Beetle (jumlah temuan)', width: 9 },
  // K..P: foto monitoring, Q: nopol, R..W: foto armada, X: catatan
  ...MONITORING_PHOTO_SLOTS.slice(0, 6).map(s => ({ header: s.label, width: 13 })),
  { header: 'Nopol|No Container', width: 13 },
  ...MONITORING_PHOTO_SLOTS.slice(6).map(s => ({ header: s.label, width: 13 })),
  { header: 'Catatan', width: 32 },
];
const PHOTO_COL = (slotIdx: number) => (slotIdx < 6 ? 11 + slotIdx : 12 + slotIdx); // 1-based kolom Excel
const GROUPS: [string, number, number][] = [
  ['INFO', 1, 5], ['DATA MONITORING', 6, 10], ['MONITORING Preparation', 11, 13], ['MONITORING sebelum loading', 14, 16],
  ['', 17, 17], ['sebelum loading', 18, 20], ['setelah loading', 21, 23], ['CATATAN', 24, 24],
];
const ROW_PT_PHOTO = 66;  // tinggi baris (pt) saat foto disisipkan
const ROW_PT_PLAIN = 45;  // sama dengan template
const EMU = 9525;          // EMU per px (offset gambar di dalam sel ditulis langsung dalam EMU)

/** Susun workbook. thumbs = null -> tanpa gambar (sel berisi link foto). */
export async function buildReportWorkbook(r: MonitoringReport, thumbs: Map<string, Thumb> | null): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ASSA VCP';
  wb.created = new Date();
  const ws = wb.addWorksheet('REPORT_MONITORING', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 4 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:4' },
  });
  ws.columns = COLS.map(c => ({ width: c.width }));

  const thin = { style: 'thin' as const, color: { argb: 'FF808080' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });

  ws.mergeCells(1, 1, 1, 24);
  const title = ws.getCell(1, 1);
  title.value = 'EVIDENCE MONITORING MATERIAL';
  title.font = { bold: true, size: 16 };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 21;

  ws.mergeCells(2, 1, 2, 24);
  const info = ws.getCell(2, 1);
  info.value = `Tanggal order: ${periodText(r)} · WH: ${r.wh === 'ALL' ? 'Semua' : r.wh} · RIT: ${r.rit === 'ALL' ? 'Semua' : fmtEta(r.rit)} · ${r.rows.length} PO · Dibuat: ${fmtDateTime(r.generatedAt)}`;
  info.font = { italic: true, size: 9, color: { argb: 'FF555555' } };

  GROUPS.forEach(([text, c1, c2]) => {
    if (c2 > c1) ws.mergeCells(3, c1, 3, c2);
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(3, c);
      cell.fill = fill('FFDCE6F5'); cell.border = border;
      cell.font = { bold: true, size: 9 }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }
    ws.getCell(3, c1).value = text || null;
  });
  ws.getRow(3).height = 15;

  const head = ws.getRow(4);
  COLS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.fill = fill('FFBBD3F5'); cell.border = border;
    cell.font = { bold: true, size: 9 }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  head.height = 42;

  const rowPt = thumbs ? ROW_PT_PHOTO : ROW_PT_PLAIN;
  const cellHpx = (rowPt * 4) / 3;
  const imgIds = new Map<string, number>();
  // Satu gambar placeholder di workbook, dipakai ulang di semua slot yang fotonya tidak tersedia
  const placeholder = thumbs ? makePlaceholderThumb() : null;
  let placeholderId: number | undefined;

  const multi = isMulti(r);
  const perDate = new Map<string, number>();
  r.rows.forEach(x => perDate.set(x.date, (perDate.get(x.date) || 0) + 1));
  let rn = 4;
  let lastDate = '';
  r.rows.forEach(row => {
    // Rentang beberapa hari: baris pemisah per tanggal (kolom tetap sama dengan template)
    if (multi && row.date !== lastDate) {
      lastDate = row.date;
      rn++;
      ws.mergeCells(rn, 1, rn, 24);
      const sep = ws.getCell(rn, 1);
      sep.value = `Tanggal ${fmtDate(row.date)} · ${perDate.get(row.date) || 0} PO`;
      sep.font = { bold: true, size: 10 };
      sep.fill = fill('FFF2F2F2');
      sep.border = border;
      sep.alignment = { vertical: 'middle' };
      ws.getRow(rn).height = 18;
    }
    rn++;
    const xr = ws.getRow(rn);
    xr.height = rowPt;
    const values: (string | number | null)[] = [
      row.wh, row.po, fmtEta(row.eta), row.blend || '-', row.qtyBox, row.skus.join(', ') || '-', row.kainMori || '-',
      row.totalKainMori, row.serricoQty, row.beetle,
    ];
    values.forEach((v, c) => { xr.getCell(c + 1).value = v; });
    xr.getCell(17).value = [row.vehicle, row.container].filter(Boolean).join(' | ') || '-';
    xr.getCell(24).value = row.notes;
    for (let c = 1; c <= 24; c++) {
      const cell = xr.getCell(c);
      cell.border = border;
      cell.font = { size: 9 };
      cell.alignment = { horizontal: c === 24 || c === 6 ? 'left' : 'center', vertical: 'middle', wrapText: c === 6 || c === 24 || c === 17 };
    }
    if (row.beetle && row.beetle > 0) {
      xr.getCell(10).font = { size: 9, bold: true, color: { argb: 'FFC00000' } };
      xr.getCell(10).fill = fill('FFFDE2E2');
    }

    MONITORING_PHOTO_SLOTS.forEach((s, slotIdx) => {
      const col = PHOTO_COL(slotIdx);
      const cell = xr.getCell(col);
      const list = row.photos[s.key].filter(p => isEvidenceUrl(p.url));
      if (list.length === 0) {
        cell.value = thumbs ? 'Photos Not Available' : '-';
        cell.font = { size: 9, color: { argb: 'FFAAAAAA' } };
      } else {
        // Teks link selalu ada (terlihat bila foto tidak disisipkan)
        cell.value = { text: list.length > 1 ? `Lihat foto (${list.length})` : 'Lihat foto', hyperlink: list[0].url, tooltip: list[0].label };
        cell.font = { size: 9, color: { argb: 'FF1F4E99' }, underline: true };
      }
      if (!thumbs) return;

      // Mode dengan foto: setiap foto yang gagal diunduh / dibaca, atau slot tanpa foto sama sekali,
      // diisi thumbnail default "Photos Not Available" supaya tidak ada sel foto yang kosong.
      const items: { url: string | null; label: string; t: Thumb | null }[] = list.length === 0
        ? [{ url: null, label: `${s.label}: foto belum ada`, t: placeholder }]
        : list.slice(0, 3).map(p => ({ url: p.url, label: p.label, t: thumbs.get(p.url) ?? placeholder }));
      const shown = items.filter((x): x is { url: string | null; label: string; t: Thumb } => x.t !== null);
      if (shown.length === 0) return;
      const cellWpx = COLS[col - 1].width * 7 + 5;
      const pad = 3;
      const slotW = (cellWpx - pad * (shown.length + 1)) / shown.length;
      const slotH = cellHpx - pad * 2;
      shown.forEach((p, k) => {
        const t = p.t;
        const isPlaceholder = t === placeholder;
        const scale = Math.min(slotW / t.w, slotH / t.h);
        const w = Math.max(1, Math.floor(t.w * scale)), h = Math.max(1, Math.floor(t.h * scale));
        let id: number | undefined = isPlaceholder ? placeholderId : imgIds.get(p.url!);
        if (id === undefined) {
          const added: number = wb.addImage({ base64: t.base64, extension: 'jpeg' });
          if (isPlaceholder) placeholderId = added; else imgIds.set(p.url!, added);
          id = added;
        }
        const left = pad + k * (slotW + pad) + (slotW - w) / 2;
        const top = pad + (slotH - h) / 2;
        ws.addImage(id, {
          tl: { nativeCol: col - 1, nativeColOff: Math.round(left * EMU), nativeRow: rn - 1, nativeRowOff: Math.round(top * EMU) } as never,
          ext: { width: w, height: h },
          editAs: 'oneCell',
          // Placeholder dari foto yang gagal diunduh tetap bisa diklik ke foto aslinya
          ...(p.url ? { hyperlinks: { hyperlink: p.url, tooltip: isPlaceholder ? `${p.label} (Photos Not Available)` : p.label } } : {}),
        });
      });
    });
  });

  // Sheet daftar semua foto (link + nama file di ZIP)
  const ls = wb.addWorksheet('Daftar Foto', { views: [{ state: 'frozen', ySplit: 1 }] });
  ls.columns = [
    { header: 'No', key: 'no', width: 5 }, { header: 'Tanggal', key: 'date', width: 11 }, { header: 'WH', key: 'wh', width: 7 }, { header: 'PO', key: 'po', width: 13 },
    { header: 'ETA', key: 'eta', width: 7 }, { header: 'Tahap', key: 'group', width: 24 }, { header: 'Kolom', key: 'col', width: 14 },
    { header: 'Keterangan', key: 'label', width: 34 }, { header: 'Waktu Foto', key: 'at', width: 20 },
    { header: 'File di ZIP', key: 'path', width: 56 }, { header: 'Link Foto', key: 'link', width: 14 },
  ];
  let no = 0;
  r.rows.forEach(row => photoPaths(row, multi).forEach(({ slotIdx, photo, path }) => {
    const s = MONITORING_PHOTO_SLOTS[slotIdx];
    const x = ls.addRow({
      no: ++no, date: row.date, wh: row.wh, po: row.po, eta: fmtEta(row.eta), group: s.group, col: s.label, label: photo.label,
      at: fmtDateTime(photo.takenAt) || '-', path, link: { text: 'Buka', hyperlink: photo.url },
    });
    x.getCell('link').font = { color: { argb: 'FF1F4E99' }, underline: true };
  }));
  ls.getRow(1).font = { bold: true };
  ls.getRow(1).fill = fill('FFBBD3F5');
  if (no === 0) ls.addRow({ no: '-', label: 'Belum ada foto evidence pada filter ini' });

  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const reportFileName = (r: MonitoringReport) => `Report_Monitoring_Terpadu_${baseName(r)}.xlsx`;

export function triggerDownload(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Excel report. withPhotos = thumbnail foto disisipkan di sel (foto diunduh dulu dari Storage). */
export async function downloadMonitoringExcel(r: MonitoringReport, withPhotos: boolean, onProgress: Progress): Promise<{ failed: number }> {
  let thumbs: Map<string, Thumb> | null = null;
  let failed = 0;
  if (withPhotos) {
    const got = await fetchBlobs(reportPhotoUrls(r), onProgress, 'Mengunduh foto');
    failed = got.failed.length;
    thumbs = await makeThumbs(got.blobs, onProgress);
  }
  onProgress('Menyusun Excel');
  const buf = await buildReportWorkbook(r, thumbs);
  triggerDownload(new Blob([buf], { type: XLSX_MIME }), reportFileName(r));
  return { failed };
}

/** ZIP: folder per PO + RIT berisi foto asli (nama file sesuai kolom template) + Excel report (dengan thumbnail). */
export async function downloadMonitoringZip(r: MonitoringReport, onProgress: Progress, zipName?: string): Promise<{ photos: number; failed: number }> {
  const urls = reportPhotoUrls(r);
  if (urls.length === 0) throw new Error('Belum ada foto evidence pada tanggal / filter ini.');
  const { blobs, failed } = await fetchBlobs(urls, onProgress, 'Mengunduh foto');
  const thumbs = await makeThumbs(blobs, onProgress);

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const root = zip.folder(`Foto_Evidence_${baseName(r)}`)!;
  let photos = 0;
  const missing: string[] = [];
  r.rows.forEach(row => photoPaths(row, isMulti(r)).forEach(({ photo, path }) => {
    const b = blobs.get(photo.url);
    if (b) { root.file(path, b); photos++; } else missing.push(`${path}  <-  ${photo.url}`);
  }));
  onProgress('Menyusun Excel');
  root.file(reportFileName(r), await buildReportWorkbook(r, thumbs));
  if (missing.length > 0) root.file('FOTO_GAGAL_DIUNDUH.txt', `Foto berikut gagal diunduh (cek koneksi lalu ulangi):\n${missing.join('\n')}\n`);

  onProgress('Menyusun ZIP');
  // Foto JPEG sudah terkompresi: STORE (tanpa kompresi ulang) jauh lebih cepat & hemat memori
  const out = await zip.generateAsync({ type: 'blob', compression: 'STORE', streamFiles: true },
    m => onProgress('Menyusun ZIP', Math.round(m.percent), 100));
  triggerDownload(out, zipName || `Foto_Evidence_${baseName(r)}.zip`);
  return { photos, failed: failed.length };
}

/** Batas foto per file ZIP: memori browser (semua foto 1 ZIP disimpan di RAM sebelum diunduh) */
export const ZIP_PART_MAX_PHOTOS = 800;

export interface ZipPart { no: number; report: MonitoringReport; photos: number; name: string }

/**
 * Pecah report rentang panjang (bulanan) jadi beberapa ZIP, per kelompok tanggal berurutan,
 * masing-masing maks ZIP_PART_MAX_PHOTOS foto (1 tanggal tidak pernah dipecah).
 */
export function splitZipParts(r: MonitoringReport, maxPhotos = ZIP_PART_MAX_PHOTOS): ZipPart[] {
  const dates = Array.from(new Set(r.rows.map(x => x.date))).sort();
  const photosOf = (rows: MonitoringReportRow[]) => reportPhotoUrls({ ...r, rows }).length;
  const groups: MonitoringReportRow[][] = [];
  let cur: MonitoringReportRow[] = [];
  dates.forEach(d => {
    const day = r.rows.filter(x => x.date === d);
    if (cur.length > 0 && photosOf([...cur, ...day]) > maxPhotos) { groups.push(cur); cur = []; }
    cur = [...cur, ...day];
  });
  if (cur.length > 0) groups.push(cur);
  const total = groups.length;
  return groups.map((rows, i) => {
    const from = rows[0].date, to = rows[rows.length - 1].date;
    const report: MonitoringReport = { ...r, from, to, rows };
    // Nama tetap memakai rentang laporan + rentang tanggal bagian ini, supaya urut saat diekstrak
    const name = `Foto_Evidence_${r.wh === 'ALL' ? 'SemuaWH' : safe(r.wh)}_${r.from.slice(0, 7)}${total > 1 ? `_bagian-${i + 1}-dari-${total}_${ddmm(from)}${to !== from ? `_sd_${ddmm(to)}` : ''}` : ''}.zip`;
    return { no: i + 1, report, photos: photosOf(rows), name };
  });
}
