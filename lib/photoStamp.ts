// lib/photoStamp.ts - BROWSER ONLY. Kompres foto evidence + "burn" timestamp, konteks, operator & watermark aplikasi.
// Semua diproses di HP (canvas) supaya server tidak menanggung CPU; hasilnya JPEG kecil yang langsung diupload.

/** Sisi terpanjang foto evidence (px), portrait maupun landscape. Sama untuk scanner & dock. */
export const PHOTO_MAX_SIDE = 1280;
/** Kualitas JPEG: serendah mungkin yang masih jelas untuk evidence (uji foto dokumen 12MP: teks surat jalan tetap terbaca, ±90-100 KB). */
export const PHOTO_QUALITY = 0.5;
export const PHOTO_WATERMARK = 'ASSA VCP';

export interface PhotoStamp {
  /** contoh: "Staging · PO 4500123 · ETA 2 · Serrico luar" */
  context?: string;
  /** nama operator / driver yang mengambil foto */
  operator?: string;
}

// Selisih jam server - jam HP. Diisi dari respons server supaya jam di foto tidak bisa diakali dengan ubah jam HP.
let clockOffsetMs = 0;
export function noteServerTime(serverMs: number | string | null | undefined) {
  const ms = typeof serverMs === 'string' ? Date.parse(serverMs) : Number(serverMs);
  if (Number.isFinite(ms) && ms > 0) clockOffsetMs = ms - Date.now();
}

/** Waktu foto (sudah dikoreksi ke jam server): waktu file dibuat kamera kalau masuk akal, kalau tidak waktu sekarang */
function photoTime(file: Blob): Date {
  const now = Date.now();
  const lm = file instanceof File ? file.lastModified : 0;
  const base = lm > 0 && lm <= now + 60_000 ? lm : now;
  return new Date(base + clockOffsetMs);
}

const WIB_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
export function formatStampTime(d: Date): string {
  const p = Object.fromEntries(WIB_FMT.formatToParts(d).map(x => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second} WIB`;
}

type Source = { img: CanvasImageSource; width: number; height: number; release: () => void };

/** Decode foto. createImageBitmap lebih hemat (decode di luar main thread, memori bisa dilepas segera); fallback <img>. */
async function decode(file: Blob): Promise<Source> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { img: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close() };
    } catch { /* browser lama / format tidak didukung: pakai <img> */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto tidak bisa dibaca')); };
    img.src = url;
  });
}

/** Potong teks supaya muat di lebar tertentu (tambah "…") */
function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

type StampLayout = { base: number; pad: number; gap: number; bandH: number; lines: { text: string; size: number; bold: boolean }[] };

/** Ukuran strip info (dihitung dari ukuran foto supaya proporsional di foto portrait / landscape) */
function stampLayout(w: number, h: number, time: Date, stamp: PhotoStamp): StampLayout {
  const base = Math.max(14, Math.round(Math.min(w, h) / 34)); // ±28px di foto 1280x960
  const pad = Math.round(base * 0.6);
  const lines: { text: string; size: number; bold: boolean }[] = [
    { text: formatStampTime(time), size: Math.round(base * 1.15), bold: true },
  ];
  if (stamp.context?.trim()) lines.push({ text: stamp.context.trim(), size: base, bold: false });
  if (stamp.operator?.trim()) lines.push({ text: `Oleh: ${stamp.operator.trim()}`, size: base, bold: false });
  const gap = Math.round(base * 0.3);
  const bandH = pad * 2 + lines.reduce((s, l) => s + l.size, 0) + gap * (lines.length - 1);
  return { base, pad, gap, bandH, lines };
}

/**
 * Gambar strip info DI BAWAH foto (canvas ditambah tingginya, foto tidak tertutup - penting untuk foto dokumen):
 * waktu (besar), konteks, operator; watermark aplikasi di kanan. h = tinggi total canvas.
 */
function drawStamp(ctx: CanvasRenderingContext2D, w: number, h: number, { base, pad, gap, bandH, lines }: StampLayout) {
  const font = (size: number, bold: boolean) => `${bold ? '700' : '500'} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;

  ctx.fillStyle = '#111';
  ctx.fillRect(0, h - bandH, w, bandH);

  // Watermark kanan bawah (emas ASSA), di dalam strip
  const wmSize = Math.round(base * 1.25);
  ctx.font = font(wmSize, true);
  const wmW = ctx.measureText(PHOTO_WATERMARK).width;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(234,179,8,0.95)';
  ctx.fillText(PHOTO_WATERMARK, w - pad, h - pad);

  // Teks info kiri; dipotong supaya tidak menabrak watermark
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  const maxW = w - pad * 3 - wmW;
  let y = h - bandH + pad;
  for (const l of lines) {
    ctx.font = font(l.size, l.bold);
    ctx.fillText(fit(ctx, l.text, maxW), pad, y);
    y += l.size + gap;
  }
}

/**
 * Kompres foto (sisi terpanjang maks PHOTO_MAX_SIDE, JPEG PHOTO_QUALITY) dan burn timestamp + konteks + operator + watermark.
 * Selalu menghasilkan JPEG (dicek server di link driver).
 */
export async function stampEvidencePhoto(
  file: Blob, stamp: PhotoStamp = {}, maxSide = PHOTO_MAX_SIDE, quality = PHOTO_QUALITY,
): Promise<Blob> {
  const time = photoTime(file);
  const src = await decode(file);
  const canvas = document.createElement('canvas');
  try {
    const longest = Math.max(src.width, src.height);
    const scale = longest > maxSide ? maxSide / longest : 1;
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const layout = stampLayout(w, h, time, stamp);
    canvas.width = w;
    canvas.height = h + layout.bandH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.img, 0, 0, w, h);
    src.release(); // lepas memori foto asli secepatnya (penting di HP RAM kecil)
    drawStamp(ctx, w, canvas.height, layout);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal kompres foto'))), 'image/jpeg', quality));
  } finally {
    src.release();
    canvas.width = 0; canvas.height = 0; // bebaskan buffer canvas (Safari iOS menahan memori canvas)
  }
}
