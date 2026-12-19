'use client';
// Form registrasi kedatangan armada untuk DRIVER (publik, tanpa login). Link/QR ditempel di pos security.
import { useEffect, useState } from 'react';
import {
  DIRECTIONS, DIRECTION_LABEL, MATERIALS, MATERIAL_LABEL, wibDate, type Direction, type Material,
} from '@/config/dockTimeslot';
import { fmtDate } from '@/config/reportShare';
import { checkContainer } from '@/lib/dock/containerNo';
import ContainerHint from '@/components/dock/ContainerHint';

interface Done { queue_no: string; arrival_date: string; vehicle_no: string; chamber: string | null; dock_no: string | null; existing?: boolean; evidence_path?: string | null }
interface Form {
  vendor_name: string; direction: Direction | ''; material: Material | '';
  vehicle_no: string; driver_name: string; driver_phone: string; container_no: string; website: string;
}

const LAST_KEY = 'dock_register_last';
const PREFILL_KEY = 'dock_register_prefill';
const EMPTY: Form = { vendor_name: '', direction: '', material: '', vehicle_no: '', driver_name: '', driver_phone: '', container_no: '', website: '' };

export default function DockRegisterPage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Pulihkan nomor antrian hari ini (kalau halaman di-refresh) & isian terakhir driver
  useEffect(() => {
    try {
      const last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null') as Done | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (last && last.arrival_date === wibDate()) setDone(last);
      const pre = JSON.parse(localStorage.getItem(PREFILL_KEY) || 'null') as Partial<Form> | null;
      if (pre) setForm(f => ({ ...f, ...pre, container_no: '', website: '' }));
    } catch { /* abaikan */ }
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (!form.direction) return setError('Pilih Loading atau Unloading.');
    if (!form.material) return setError('Pilih jenis muatan.');
    const cont = checkContainer(form.container_no);
    if (!cont.ok) return setError(cont.error);
    setBusy(true);
    try {
      const res = await fetch('/api/dock/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Gagal (${res.status})`);
      const d: Done = { queue_no: j.queue_no, arrival_date: j.arrival_date, vehicle_no: j.vehicle_no, chamber: j.chamber, dock_no: j.dock_no, existing: j.existing, evidence_path: j.evidence_path };
      setDone(d);
      localStorage.setItem(LAST_KEY, JSON.stringify(d));
      const { vendor_name, direction, material, vehicle_no, driver_name, driver_phone } = form;
      localStorage.setItem(PREFILL_KEY, JSON.stringify({ vendor_name, direction, material, vehicle_no, driver_name, driver_phone }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim registrasi.');
    } finally { setBusy(false); }
  };

  const reset = () => { localStorage.removeItem(LAST_KEY); setDone(null); setError(''); };

  return (
    <main className="min-h-screen bg-gray-50 text-gray-900">
      <div className="max-w-md mx-auto p-4">
        <header className="mb-4 text-center">
          <div className="text-[11px] font-bold uppercase tracking-wide text-gray-500">ASSA VCP · Loading Dock</div>
          <h1 className="text-xl font-extrabold">Registrasi Kedatangan Armada</h1>
        </header>

        {done ? (
          <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 text-center">
            <div className="text-sm font-bold text-green-700">{done.existing ? 'Armada ini sudah teregistrasi hari ini' : 'Registrasi berhasil ✅'}</div>
            <div className="text-xs text-gray-500 mt-3">Nomor antrian</div>
            <div className="text-5xl font-black tracking-wider my-1 tabular-nums">{done.queue_no}</div>
            <div className="text-lg font-extrabold">{done.vehicle_no}</div>
            <div className="text-xs text-gray-500">{fmtDate(done.arrival_date)}</div>
            {done.chamber && (
              <div className="mt-4 rounded-lg bg-indigo-50 border border-indigo-200 p-3">
                <div className="text-xs text-indigo-700">Tujuan (sementara, tunggu arahan security)</div>
                <div className="text-xl font-extrabold text-indigo-900">{done.chamber}{done.dock_no ? ` · Dock ${done.dock_no}` : ''}</div>
              </div>
            )}
            {done.evidence_path ? (
              <>
                <a href={done.evidence_path} className="mt-5 flex w-full min-h-14 items-center justify-center rounded-xl bg-amber-500 text-lg font-extrabold text-gray-900">
                  📷 Lengkapi Foto Evidence
                </a>
                <p className="mt-2 text-xs text-gray-600">Foto Surat Jalan, SIM, KIR, dan kendaraan langsung dari HP ini. Security akan memeriksa fotonya.</p>
                <p className="mt-4 text-sm font-semibold">Lalu tunjukkan nomor antrian ini ke <u>pos security</u>.</p>
              </>
            ) : (
              <p className="mt-4 text-sm font-semibold">Tunjukkan nomor antrian ini ke <u>pos security</u> beserta Surat Jalan, SIM, dan KIR. Security akan memberi QR / link untuk mengirim foto evidence dari HP Anda.</p>
            )}
            <button type="button" onClick={reset} className="mt-5 w-full min-h-11 rounded-md border border-gray-300 bg-white text-sm font-bold">
              Registrasi armada lain
            </button>
          </section>
        ) : (
          <form onSubmit={submit} className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 space-y-4" autoComplete="on">
            <Field label="Nama Vendor / Ekspedisi">
              <input required value={form.vendor_name} onChange={e => set('vendor_name', e.target.value)} maxLength={100}
                placeholder="PT ..." autoComplete="organization" className={INPUT} />
            </Field>

            <Field label="Kegiatan" group>
              <Choice options={DIRECTIONS.map(d => [d, DIRECTION_LABEL[d]])} value={form.direction} onChange={v => set('direction', v as Direction)} />
            </Field>

            <Field label="Jenis Muatan" group>
              <Choice options={MATERIALS.map(m => [m, MATERIAL_LABEL[m]])} value={form.material} onChange={v => set('material', v as Material)} />
            </Field>

            <Field label="Nomor Kendaraan (Plat)">
              <input required value={form.vehicle_no} onChange={e => set('vehicle_no', e.target.value.toUpperCase())} maxLength={15}
                placeholder="B 1234 XYZ" autoCapitalize="characters" className={`${INPUT} uppercase`} />
            </Field>

            <Field label="Nama Driver">
              <input required value={form.driver_name} onChange={e => set('driver_name', e.target.value)} maxLength={60}
                autoComplete="name" className={INPUT} />
            </Field>

            <Field label="Nomor HP Driver">
              <input required type="tel" inputMode="tel" value={form.driver_phone} onChange={e => set('driver_phone', e.target.value)} maxLength={16}
                placeholder="08xxxxxxxxxx" autoComplete="tel" className={INPUT} />
            </Field>

            <Field label="Nomor Kontainer (opsional)">
              <input value={form.container_no} onChange={e => set('container_no', e.target.value.toUpperCase())} maxLength={20}
                placeholder="Contoh: TDCU5600531" autoCapitalize="characters" autoComplete="off" className={`${INPUT} uppercase`} />
              <p className="text-[11px] text-gray-500 mt-1">Lihat di pintu kontainer: 4 huruf + 7 angka. <strong>Bukan nomor polisi.</strong> Kosongkan jika tidak membawa kontainer.</p>
              <ContainerHint value={form.container_no} />
            </Field>

            {/* honeypot: disembunyikan dari manusia, diisi bot */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website}
              onChange={e => set('website', e.target.value)} className="hidden" aria-hidden="true" />

            {error && <p className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-md p-2">{error}</p>}

            <button type="submit" disabled={busy} className="w-full min-h-12 rounded-md bg-gray-900 text-white text-base font-bold disabled:opacity-60">
              {busy ? '⏳ Mengirim...' : 'Kirim Registrasi'}
            </button>
            <p className="text-[11px] text-gray-500 text-center">Data dipakai untuk administrasi bongkar/muat di gudang. No. HP tidak ditampilkan di report.</p>
          </form>
        )}
      </div>
    </main>
  );
}

const INPUT = 'w-full min-h-11 border border-gray-300 rounded-md px-3 text-base font-semibold';

// group = berisi beberapa tombol pilihan (pakai div, bukan label, supaya klik teks tidak memilih tombol pertama)
function Field({ label, children, group }: { label: string; children: React.ReactNode; group?: boolean }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block" role={group ? 'group' : undefined} aria-label={group ? label : undefined}>
      <span className="block text-xs font-bold text-gray-700 mb-1">{label}</span>
      {children}
    </Tag>
  );
}

function Choice({ options, value, onChange }: { options: string[][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={`min-h-12 rounded-md border text-sm font-bold ${value === v ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-800 border-gray-300'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
