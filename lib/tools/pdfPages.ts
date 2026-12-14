// lib/tools/pdfPages.ts - BROWSER. Render halaman PDF (mis. DN) jadi gambar supaya bisa ikut dicetak
// dalam satu dialog cetak bersama Surat Jalan. pdfjs-dist dimuat dinamis hanya saat dibutuhkan.

const TARGET_WIDTH_PX = 1600; // cukup tajam untuk A4 (~190 mm pada ~210 dpi)

let pdfjsP: Promise<typeof import('pdfjs-dist')> | null = null;
function pdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('pdfjs-dist').then(m => {
      m.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      return m;
    });
  }
  return pdfjsP;
}

/** Semua halaman PDF di `url` -> data URL JPEG (urut halaman) */
export async function renderPdfPages(url: string): Promise<string[]> {
  const lib = await pdfjs();
  const task = lib.getDocument({ url });
  const doc = await task.promise;
  try {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: TARGET_WIDTH_PX / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas tidak tersedia');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      out.push(canvas.toDataURL('image/jpeg', 0.9));
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}
