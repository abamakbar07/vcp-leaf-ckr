'use client';
// Edit data registrasi kedatangan (vendor, no. polisi, driver, HP, kegiatan, jenis) untuk koreksi salah input.
// Hanya field yang berubah yang dikirim ke PATCH /api/dock/arrivals/:id.
import { useState } from 'react';
import { DIRECTIONS, DIRECTION_LABEL, MATERIALS, MATERIAL_LABEL, type Direction, type Material } from '@/config/dockTimeslot';
import type { ArrivalDetail } from '@/lib/dock/types';
import { BTN, INPUT } from './ui';

export interface RegForm {
  vendor_name: string; vehicle_no: string; driver_name: string; driver_phone: string;
  direction: Direction; material: Material;
}

const regOf = (a: ArrivalDetail): RegForm => ({
  vendor_name: a.vendor_name, vehicle_no: a.vehicle_no, driver_name: a.driver_name, driver_phone: a.driver_phone,
  direction: a.direction, material: a.material,
});

interface Props {
  arrival: ArrivalDetail;
  busy: boolean;
  /** kirim field yang berubah; true = sukses */
  onSave: (changes: Partial<RegForm>) => Promise<boolean>;
  onCancel: () => void;
}

export default function ArrivalEditForm({ arrival, busy, onSave, onCancel }: Props) {
  const [form, setForm] = useState<RegForm>(() => regOf(arrival));
  const orig = regOf(arrival);
  const changes = Object.fromEntries(
    (Object.keys(form) as (keyof RegForm)[]).filter(k => form[k].trim() !== orig[k]).map(k => [k, form[k].trim()]),
  ) as Partial<RegForm>;
  const dirty = Object.keys(changes).length > 0;
  const set = <K extends keyof RegForm>(k: K, v: RegForm[K]) => setForm(f => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty) return onCancel();
    if (changes.vehicle_no && !confirm(`Ubah no. kendaraan ${orig.vehicle_no} → ${changes.vehicle_no.toUpperCase()}?`)) return;
    if (await onSave(changes)) onCancel();
  };

  return (
    <form onSubmit={submit} className="rounded-lg border border-amber-300 bg-amber-50 p-3 mb-3">
      <h3 className="text-xs font-extrabold uppercase tracking-wide text-amber-800 mb-2">✏️ Edit data registrasi</h3>
      <div className="grid grid-cols-2 gap-2">
        <Field label="No. Kendaraan">
          <input value={form.vehicle_no} maxLength={15} onChange={e => set('vehicle_no', e.target.value.toUpperCase())} className={`${INPUT} uppercase`} required />
        </Field>
        <Field label="Vendor / Ekspedisi">
          <input value={form.vendor_name} maxLength={100} onChange={e => set('vendor_name', e.target.value)} className={INPUT} required />
        </Field>
        <Field label="Nama Driver">
          <input value={form.driver_name} maxLength={60} onChange={e => set('driver_name', e.target.value)} className={INPUT} required />
        </Field>
        <Field label="No. HP Driver">
          <input value={form.driver_phone} inputMode="tel" maxLength={16} onChange={e => set('driver_phone', e.target.value)} className={INPUT} required />
        </Field>
        <Field label="Kegiatan">
          <select value={form.direction} onChange={e => set('direction', e.target.value as Direction)} className={INPUT}>
            {DIRECTIONS.map(d => <option key={d} value={d}>{DIRECTION_LABEL[d]}</option>)}
          </select>
        </Field>
        <Field label="Jenis">
          <select value={form.material} onChange={e => set('material', e.target.value as Material)} className={INPUT}>
            {MATERIALS.map(m => <option key={m} value={m}>{MATERIAL_LABEL[m]}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-2">
        <button type="button" disabled={busy} onClick={onCancel} className={`${BTN} bg-white border border-gray-300 text-gray-800`}>Batal</button>
        <button type="submit" disabled={busy || !dirty} className={`${BTN} bg-amber-600 text-white`}>
          {busy ? '⏳ Menyimpan...' : '💾 Simpan perubahan'}
        </button>
      </div>
      <p className="text-[11px] text-gray-600 mt-1">Perubahan dicatat di audit log (nilai lama → baru).</p>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="block text-[11px] font-bold text-gray-600 mb-0.5">{label}</span>{children}</label>;
}
