// Tema tampilan: 'system' (ikut HP/PC), 'light', atau 'dark'. Disimpan di localStorage per perangkat.
// Atribut <html data-theme="light|dark"> dipasang oleh THEME_INIT_SCRIPT sebelum halaman tampil
// (tanpa kedip), lalu dark-theme.css membaca atribut itu.
export type ThemePref = 'system' | 'light' | 'dark';

export const THEME_STORAGE_KEY = 'vcp_theme';

export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement,k=${JSON.stringify(THEME_STORAGE_KEY)},m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)");function p(){try{return localStorage.getItem(k)||"system"}catch(e){return "system"}}function a(){var t=p();d.setAttribute("data-theme",t==="dark"||(t!=="light"&&m&&m.matches)?"dark":"light")}a();if(m&&m.addEventListener)m.addEventListener("change",a);window.__vcpApplyTheme=a})()`;

export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch { /* localStorage tidak tersedia: tema tetap berlaku sampai reload */ }
  const apply = (window as unknown as { __vcpApplyTheme?: () => void }).__vcpApplyTheme;
  if (apply) apply();
  else {
    const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }
}
