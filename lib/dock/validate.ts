/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/dock/validate.ts - validasi & normalisasi input Timeslot Loading Dock (tanpa library; pesan error Bahasa Indonesia)
import {
  CHAMBERS, DIRECTIONS, MATERIALS, type Chamber, type Direction, type Material,
} from '@/config/dockTimeslot';
import { checkContainer } from './containerNo';

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const str = (v: any) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());

/** Rapikan spasi & huruf besar (no. polisi, vendor) */
export const normSpaces = (v: any) => str(v).replace(/\s+/g, ' ');

/** No. polisi: huruf besar, hanya huruf/angka/spasi. "b 1234  xyz" -> "B 1234 XYZ" */
export const normVehicle = (v: any) => normSpaces(v).toUpperCase().replace(/[^A-Z0-9 ]/g, '');

/** No. kontainer / seal / DN: huruf besar, tanpa spasi, karakter umum saja */
export const normRef = (v: any) => str(v).toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9\-/.]/g, '');

/** Kunci pembanding referensi (abaikan tanda baca): "TCLU-123 4567" == "TCLU1234567" */
export const refKey = (v: any) => str(v).toUpperCase().replace(/[^A-Z0-9]/g, '');

/** No. HP Indonesia -> format 08xxxxxxxxxx. Null kalau tidak valid. */
export function normPhone(v: any): string | null {
  let s = str(v).replace(/[\s\-().]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('62')) s = `0${s.slice(2)}`;
  return /^08\d{7,12}$/.test(s) ? s : null;
}

export const asDirection = (v: any): Direction | null => {
  const s = str(v).toUpperCase();
  if ((DIRECTIONS as readonly string[]).includes(s)) return s as Direction;
  if (/^(BONGKAR|UNLOAD|INBOUND|IN)$/.test(s)) return 'UNLOADING';
  if (/^(MUAT|LOAD|OUTBOUND|OUT)$/.test(s)) return 'LOADING';
  return null;
};

export const asMaterial = (v: any): Material | null => {
  const s = str(v).toUpperCase().replace(/[\s/]+/g, '_');
  if ((MATERIALS as readonly string[]).includes(s)) return s as Material;
  if (/^(LEAF|CLOVE|LEAF_CLOVE|CLOVE_LEAF|TOBACCO)$/.test(s)) return 'LEAF_CLOVE';
  if (/^SUNDR/.test(s)) return 'SUNDRIES';
  return null;
};

export const asChamber = (v: any): Chamber | null => {
  const s = str(v).toUpperCase().replace(/\s+/g, '-');
  if (!s) return null;
  const hit = CHAMBERS.find(c => c === s || c.replace(/-/g, '') === s.replace(/-/g, ''));
  return hit ?? null;
};

export const asYmd = (v: any): string | null => {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
};

export const asTime = (v: any): string | null => {
  const s = str(v);
  if (!s) return null;
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}:${m[3] || '00'}`;
};

export const asTrip = (v: any): number | null => {
  const s = str(v);
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 && n < 1000 ? n : null;
};

const lenOk = (s: string, min: number, max: number) => s.length >= min && s.length <= max;

// ---------------------------------------------------------------------------------------------------
export interface RegistrationInput {
  vendor_name: string; direction: Direction; material: Material;
  vehicle_no: string; driver_name: string; driver_phone: string; container_no: string | null;
}

/** Form publik driver */
export function parseRegistration(body: any): Result<RegistrationInput> {
  const vendor = normSpaces(body?.vendor_name);
  const direction = asDirection(body?.direction);
  const material = asMaterial(body?.material);
  const vehicle = normVehicle(body?.vehicle_no);
  const driver = normSpaces(body?.driver_name);
  const phone = normPhone(body?.driver_phone);
  const container = checkContainer(body?.container_no);

  if (!lenOk(vendor, 2, 100)) return { ok: false, error: 'Nama vendor wajib diisi (2-100 karakter).' };
  if (!direction) return { ok: false, error: 'Pilih Loading atau Unloading.' };
  if (!material) return { ok: false, error: 'Pilih jenis: Leaf/Clove atau Sundries.' };
  if (!lenOk(vehicle.replace(/\s/g, ''), 3, 12)) return { ok: false, error: 'Nomor kendaraan tidak valid (contoh: B 1234 XYZ).' };
  if (!lenOk(driver, 2, 60)) return { ok: false, error: 'Nama driver wajib diisi (2-60 karakter).' };
  if (!phone) return { ok: false, error: 'Nomor HP tidak valid (contoh: 081234567890).' };
  if (!container.ok) return { ok: false, error: container.error };

  return {
    ok: true,
    value: {
      vendor_name: vendor, direction, material, vehicle_no: vehicle, driver_name: driver,
      driver_phone: phone, container_no: container.value,
    },
  };
}

// ---------------------------------------------------------------------------------------------------
export interface PlanInput {
  plan_date: string; slot_time: string | null; vendor_name: string; direction: Direction; material: Material;
  container_no: string; dn_no: string; trip_no: number | null; chamber: Chamber | null; dock_no: string | null; notes: string | null;
}

/** Satu baris plan (manual / hasil import Excel yang sudah dipetakan ke nama field) */
export function parsePlan(raw: any): Result<PlanInput> {
  const plan_date = asYmd(raw?.plan_date);
  const slotRaw = str(raw?.slot_time);
  const slot_time = asTime(slotRaw);
  const direction = asDirection(raw?.direction);
  const material = asMaterial(raw?.material);
  const chamberRaw = str(raw?.chamber);
  const chamber = asChamber(chamberRaw);
  const tripRaw = str(raw?.trip_no);
  const trip = tripRaw ? asTrip(tripRaw) : null; // kosong = rit belum diketahui
  const containerRaw = normRef(raw?.container_no);
  const cc = checkContainer(containerRaw);
  const container = cc.ok ? cc.value || '' : cc.code === 'check' ? cc.value : containerRaw;
  const dn = normRef(raw?.dn_no);
  const vendor = normSpaces(raw?.vendor_name);

  if (!plan_date) return { ok: false, error: 'Tanggal plan wajib (format YYYY-MM-DD).' };
  if (slotRaw && !slot_time) return { ok: false, error: `Jam slot "${slotRaw}" tidak valid (HH:MM).` };
  if (!direction) return { ok: false, error: 'Kegiatan wajib LOADING atau UNLOADING.' };
  if (!material) return { ok: false, error: 'Jenis wajib LEAF_CLOVE atau SUNDRIES.' };
  if (chamberRaw && !chamber) return { ok: false, error: `Chamber "${chamberRaw}" tidak dikenal (${CHAMBERS.join(', ')}).` };
  if (tripRaw && !trip) return { ok: false, error: 'Trip ke- harus angka ≥ 1 (atau kosongkan).' };
  if (!container && !dn) return { ok: false, error: 'Isi minimal No. Kontainer atau No. DN.' };
  if (container.length > 20 || dn.length > 40) return { ok: false, error: 'No. kontainer / DN terlalu panjang.' };
  if (vendor.length > 100) return { ok: false, error: 'Nama vendor terlalu panjang.' };

  return {
    ok: true,
    value: {
      plan_date, slot_time, vendor_name: vendor, direction, material, container_no: container, dn_no: dn,
      trip_no: trip, chamber, dock_no: normSpaces(raw?.dock_no).slice(0, 10) || null, notes: normSpaces(raw?.notes).slice(0, 300) || null,
    },
  };
}
