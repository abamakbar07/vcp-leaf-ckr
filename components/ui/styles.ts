// Kelas Tailwind bersama untuk field & tombol, supaya tampilan form seragam antar modul.
// Komponen modul (inbound/shared.tsx, dock/ui.tsx) dan halaman memakai konstanta ini.

/** Input / select standar (halaman operasional & admin) */
export const FIELD = 'w-full min-h-10 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-semibold';
/** Input besar untuk layar scan/RF (target sentuh 44px, border tebal + fokus biru) */
export const FIELD_LG = 'w-full min-h-11 border-2 border-gray-300 rounded-lg px-3 font-semibold bg-white focus:outline-none focus:border-blue-600 disabled:bg-gray-100';
export const FIELD_LABEL = 'block text-xs font-bold text-gray-500 mb-1';

export const BTN = 'inline-flex items-center justify-center gap-1 min-h-10 px-3 rounded-lg text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed';
export const BTN_PRIMARY = `${BTN} bg-blue-600 text-white hover:bg-blue-700`;
export const BTN_SECONDARY = `${BTN} border border-gray-300 bg-white text-gray-800 hover:bg-gray-100`;
export const BTN_DANGER = `${BTN} bg-red-600 text-white hover:bg-red-700`;
