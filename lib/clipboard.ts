// lib/clipboard.ts - salin teks ke clipboard; fallback untuk WebView / halaman non-HTTPS (navigator.clipboard tidak ada)
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // lanjut ke fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Salin teks yang baru tersedia setelah request async (mis. fetch). Safari iOS hanya mengizinkan tulis clipboard
 * di dalam gesture user, jadi ClipboardItem diberi Promise langsung di event klik. Fallback ke copyText.
 */
export async function copyFromPromise(textPromise: Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write && window.isSecureContext) {
      const item = new ClipboardItem({ 'text/plain': textPromise.then(t => new Blob([t], { type: 'text/plain' })) });
      await navigator.clipboard.write([item]);
      return true;
    }
  } catch {
    // lanjut ke fallback
  }
  try {
    return await copyText(await textPromise);
  } catch {
    return false;
  }
}
