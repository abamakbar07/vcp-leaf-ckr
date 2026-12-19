// lib/tools/rtfHtml.ts - ambil HTML dari body RTF email Outlook (.msg) di browser, tanpa library tambahan.
// Email dari Outlook sering TIDAK menyimpan HTML apa adanya (PR_HTML kosong). HTML-nya dibungkus di dalam RTF
// terkompresi (PR_RTF_COMPRESSED, format LZFu) dengan kontrol \fromhtml1 / \*\htmltag / \htmlrtf.
// Referensi: [MS-OXRTFCP] (kompresi) dan [MS-OXRTFEX] (de-enkapsulasi HTML dari RTF).

const PREBUF =
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';

/** Dekompresi PR_RTF_COMPRESSED (LZFu / MELA) -> byte RTF */
export function decompressRtf(src: Uint8Array): Uint8Array {
  if (src.length < 16) throw new Error('RTF terkompresi terlalu pendek.');
  const u32 = (o: number) => (src[o] | (src[o + 1] << 8) | (src[o + 2] << 16) | (src[o + 3] << 24)) >>> 0;
  const compSize = u32(0);
  const rawSize = u32(4);
  const magic = u32(8);
  if (magic === 0x414c454d) return src.slice(16, 16 + rawSize); // MELA = tidak dikompresi
  if (magic !== 0x75465a4c) throw new Error('Format RTF terkompresi tidak dikenal.');

  const dict = new Uint8Array(4096);
  for (let i = 0; i < PREBUF.length; i++) dict[i] = PREBUF.charCodeAt(i);
  let wp = PREBUF.length;
  const out: number[] = [];
  const end = Math.min(src.length, compSize + 4);
  let p = 16;
  while (p < end) {
    const ctrl = src[p++];
    for (let bit = 0; bit < 8 && p < end; bit++) {
      if (ctrl & (1 << bit)) {
        if (p + 1 >= end + 1) return Uint8Array.from(out);
        const v = (src[p] << 8) | src[p + 1];
        p += 2;
        const off = v >> 4;
        const len = (v & 0xf) + 2;
        if (off === wp) return Uint8Array.from(out); // penanda akhir
        for (let i = 0; i < len; i++) {
          const b = dict[(off + i) % 4096];
          out.push(b);
          dict[wp] = b;
          wp = (wp + 1) % 4096;
        }
      } else {
        const b = src[p++];
        out.push(b);
        dict[wp] = b;
        wp = (wp + 1) % 4096;
      }
    }
  }
  return Uint8Array.from(out);
}

// Destinasi RTF yang isinya bukan teks email
const SKIP_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'datastore', 'latentstyles']);
const SYMBOLS: Record<string, string> = {
  par: '\r\n', line: '\r\n', tab: '\t', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d',
  bullet: '\u2022', endash: '\u2013', emdash: '\u2014', emspace: '\u2003', enspace: '\u2002',
};

interface GroupState { htmlrtf: boolean; tag: boolean; skip: boolean; uc: number }

/**
 * RTF hasil \fromhtml1 -> string HTML. Null kalau RTF bukan enkapsulasi HTML (mis. email RTF murni).
 * Aturan: teks di grup {\*\htmltag...} selalu ditulis; teks lain ditulis kalau tidak di dalam \htmlrtf.
 */
export function rtfToHtml(rtf: Uint8Array): string | null {
  const head = String.fromCharCode(...rtf.slice(0, Math.min(rtf.length, 400)));
  if (!/\\fromhtml1/.test(head)) return null;
  const cp = /\\ansicpg(\d+)/.exec(head)?.[1] || '1252';
  let decoder: TextDecoder;
  try { decoder = new TextDecoder(`windows-${cp}`); } catch { decoder = new TextDecoder('windows-1252'); }

  const parts: string[] = [];
  let bytes: number[] = [];
  const flush = () => { if (bytes.length) { parts.push(decoder.decode(Uint8Array.from(bytes))); bytes = []; } };
  const stack: GroupState[] = [];
  let st: GroupState = { htmlrtf: false, tag: false, skip: false, uc: 1 };
  let groupStart = false; // kontrol pertama di grup baru (untuk deteksi destinasi)
  let starDest = false;   // grup diawali \*
  let skipChars = 0;      // karakter pengganti setelah \uN
  const emitting = () => !st.skip && (st.tag || !st.htmlrtf);

  const n = rtf.length;
  let i = 0;
  while (i < n) {
    const c = rtf[i];
    if (c === 0x7b) { // {
      stack.push(st); st = { ...st }; groupStart = true; starDest = false; i++; continue;
    }
    if (c === 0x7d) { // }
      st = stack.pop() || st; groupStart = false; starDest = false; i++; continue;
    }
    if (c === 0x0d || c === 0x0a) { i++; continue; }
    if (c !== 0x5c) { // teks biasa
      if (skipChars > 0) { skipChars--; i++; continue; }
      if (emitting()) bytes.push(c);
      groupStart = false; i++; continue;
    }
    // c === '\'
    const nx = rtf[i + 1];
    if (nx === undefined) break;
    if (nx === 0x27) { // \'hh
      const b = parseInt(String.fromCharCode(rtf[i + 2], rtf[i + 3]), 16);
      i += 4;
      if (skipChars > 0) { skipChars--; continue; }
      if (emitting() && !Number.isNaN(b)) bytes.push(b);
      groupStart = false; continue;
    }
    if (nx === 0x2a) { starDest = true; i += 2; continue; } // \*
    const isLetter = (x: number) => (x >= 0x61 && x <= 0x7a) || (x >= 0x41 && x <= 0x5a);
    if (!isLetter(nx)) { // simbol kontrol: \{ \} \\ \~ \- \_
      i += 2;
      if (skipChars > 0) { skipChars--; continue; }
      if (emitting()) {
        if (nx === 0x7e) { flush(); parts.push('\u00a0'); }
        else if (nx === 0x7b || nx === 0x7d || nx === 0x5c) bytes.push(nx);
        else if (nx === 0x5f) { flush(); parts.push('\u2011'); }
      }
      groupStart = false; continue;
    }
    // kata kontrol: \kata[-]angka[spasi]
    let j = i + 1;
    while (j < n && isLetter(rtf[j])) j++;
    const word = String.fromCharCode(...rtf.slice(i + 1, j));
    let numStr = '';
    if (rtf[j] === 0x2d) { numStr = '-'; j++; }
    while (j < n && rtf[j] >= 0x30 && rtf[j] <= 0x39) { numStr += String.fromCharCode(rtf[j]); j++; }
    if (rtf[j] === 0x20) j++;
    i = j;
    const num = numStr && numStr !== '-' ? Number(numStr) : null;

    if (groupStart) {
      groupStart = false;
      if (starDest) {
        if (word === 'htmltag') { st.tag = true; st.skip = false; continue; }
        st.skip = true; // \*\mhtmltag dan destinasi lain yang bisa diabaikan
        continue;
      }
      if (SKIP_DEST.has(word)) { st.skip = true; continue; }
    }
    if (word === 'htmlrtf') { st.htmlrtf = num !== 0; continue; }
    if (word === 'uc') { st.uc = num ?? 1; continue; }
    if (word === 'u' && num !== null) {
      if (emitting()) { flush(); parts.push(String.fromCharCode(num < 0 ? num + 65536 : num)); }
      skipChars = st.uc;
      continue;
    }
    const sym = SYMBOLS[word];
    if (sym !== undefined && emitting()) { flush(); parts.push(sym); }
  }
  flush();
  return parts.join('');
}
