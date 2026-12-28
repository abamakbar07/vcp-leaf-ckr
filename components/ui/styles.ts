// Kelas Tailwind bersama untuk field & tombol, supaya tampilan form seragam antar modul.
// Komponen modul (inbound/shared.tsx, dock/ui.tsx) dan halaman memakai konstanta ini.

/** Input / select standar (halaman operasional & admin) */
export const FIELD = 'w-full min-h-tap border border-mute bg-white px-2.5 py-1.5 text-sm font-semibold';
/** Input besar untuk layar scan/RF (garis tebal + fokus jelas) */
export const FIELD_LG = 'w-full min-h-12 border-2 border-ink px-3 font-semibold bg-white focus:outline-3 focus:outline-focus disabled:bg-gray-100';
export const FIELD_LABEL = 'block text-note font-semibold text-mute mb-1';

export const BTN = 'inline-flex items-center justify-center gap-1.5 min-h-tap px-3 text-note font-bold disabled:opacity-50 disabled:cursor-not-allowed';
export const BTN_PRIMARY = `${BTN} bg-ink text-page hover:opacity-90`;
export const BTN_SECONDARY = `${BTN} border border-mute bg-page text-ink hover:bg-soft`;
export const BTN_DANGER = `${BTN} bg-bad text-on-status hover:opacity-90`;

/** Tombol utama selebar isi form / dialog, dan pasangannya di sebelah kiri (batal) */
export const ACT = 'inline-flex w-full items-center justify-center gap-2 min-h-act px-3 text-lead font-extrabold disabled:opacity-60 disabled:cursor-not-allowed';
export const ACT_PRIMARY = `${ACT} bg-ink text-page`;
export const ACT_SECONDARY = `${ACT} border-2 border-ink bg-page text-ink`;
export const ACT_DANGER = `${ACT} bg-bad text-on-status`;

/** Judul bagian halaman (h2): garis tebal pengganti kotak kartu */
export const SECTION_TITLE = 'border-b-[3px] border-ink pb-1.5 text-lead font-extrabold text-ink';
/** Label + kotak centang yang mudah disentuh (input-nya: h-5 w-5 accent-ink) */
export const CHECK_ROW = 'inline-flex min-h-tap cursor-pointer items-center gap-2 text-note font-semibold';
