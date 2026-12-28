'use client';
// Form registrasi kedatangan armada untuk DRIVER (publik, tanpa login). Link/QR ditempel di pos security.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera } from 'lucide-react';
import { ACT_PRIMARY, ACT_SECONDARY, FIELD_LG } from '@/components/ui/styles';
import { StatusIcon } from '@/components/ui/status';
import { QueueNo } from '@/components/dock/ui';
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

/** Satu bagian per layar, supaya di HP driver tidak perlu menggulir form panjang */
const STEPS = ['Muatan', 'Kendaraan', 'Data driver'];

const LAST_KEY = 'dock_register_last';
const PREFILL_KEY = 'dock_register_prefill';
const EMPTY: Form = { vendor_name: '', direction: '', material: '', vehicle_no: '', driver_name: '', driver_phone: '', container_no: '', website: '' };

export default function DockRegisterPage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);
  const headRef = useRef<HTMLHeadingElement>(null);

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

  const go = (n: number) => { setError(''); setStep(n); window.scrollTo(0, 0); setTimeout(() => headRef.current?.focus(), 0); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (!form.direction) return setError('Pilih Loading atau Unloading.');
    if (!form.material) return setError('Pilih jenis muatan.');
    const cont = checkContainer(form.container_no);
    if (step > 0 && !cont.ok) return setError(cont.error);
    if (step < STEPS.length - 1) return go(step + 1);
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

  const reset = () => { localStorage.removeItem(LAST_KEY); setDone(null); setError(''); setStep(0); };

  return (
    <main className="min-h-screen bg-page text-ink">
      <div className="mx-auto max-w-md p-4">
        <header className="mb-4 border-b-[3px] border-ink pb-2">
          <p className="text-note text-mute">ASSA VCP · Loading Dock</p>
          <h1 className="text-title font-extrabold">Daftar kedatangan armada</h1>
        </header>

        {done ? (
          <section>
            <div className="bg-ok p-4 text-on-status">
              <p className="flex items-center gap-2 text-body font-bold"><StatusIcon tone="success" size={26} />{done.existing ? 'Armada ini sudah terdaftar hari ini' : 'Pendaftaran berhasil'}</p>
              <p className="mt-3 text-note font-semibold">Nomor antrian</p>
              <QueueNo value={done.queue_no} className="block text-[4rem] leading-none" />
              <p className="mt-2 text-title font-extrabold">{done.vehicle_no}</p>
              <p className="text-note">{fmtDate(done.arrival_date)}</p>
            </div>
            {done.chamber && (
              <div className="mt-4 border-l-8 border-ink bg-soft p-3">
                <p className="text-note">Tujuan sementara, tunggu arahan security</p>
                <p className="text-title font-extrabold">{done.chamber}{done.dock_no ? ` · Dock ${done.dock_no}` : ''}</p>
              </div>
            )}
            {done.evidence_path ? (
              <ol className="mt-5 space-y-5">
                <li>
                  <p className="text-body"><strong>1. Kirim foto.</strong> Surat Jalan, SIM, KIR, dan kendaraan, langsung dari HP ini.</p>
                  <a href={done.evidence_path} className={`${ACT_PRIMARY} mt-2 !min-h-16`}><Camera size={26} aria-hidden /> Lengkapi foto</a>
                </li>
                <li className="text-body"><strong>2. Ke pos security.</strong> Tunjukkan nomor antrian ini. Security akan memeriksa fotonya.</li>
              </ol>
            ) : (
              <p className="mt-5 text-body">Tunjukkan nomor antrian ini ke <strong>pos security</strong> beserta Surat Jalan, SIM, dan KIR. Security akan memberi QR / link untuk mengirim foto dari HP Anda.</p>
            )}
            <button type="button" onClick={reset} className={`${ACT_SECONDARY} mt-6`}>Daftarkan armada lain</button>
          </section>
        ) : (
          <form onSubmit={submit} className="space-y-5" autoComplete="on">
            <div>
              <p className="text-note font-bold text-mute">Langkah {step + 1} dari {STEPS.length}</p>
              <div className="mt-1.5 flex gap-1.5" aria-hidden>{STEPS.map((s, i) => <span key={s} className={`h-2.5 flex-1 ${i <= step ? 'bg-ink' : 'bg-track'}`} />)}</div>
              <h2 ref={headRef} tabIndex={-1} className="mt-4 text-head font-extrabold outline-none">{STEPS[step]}</h2>
            </div>

            {step === 0 && (
              <>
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
              </>
            )}

            {step === 1 && (
              <>
                <Field label="Nomor Kendaraan (Plat)">
                  <input required value={form.vehicle_no} onChange={e => set('vehicle_no', e.target.value.toUpperCase())} maxLength={15}
                    placeholder="B 1234 XYZ" autoCapitalize="characters" className={`${INPUT} uppercase`} />
                </Field>
                <Field label="Nomor Kontainer (kalau ada)">
                  <input value={form.container_no} onChange={e => { set('container_no', e.target.value.toUpperCase()); setError(''); }} maxLength={20}
                    placeholder="Contoh: TDCU5600531" autoCapitalize="characters" autoComplete="off" className={`${INPUT} uppercase`} />
                  <span className="mt-1 block text-note text-mute">Lihat di pintu kontainer: 4 huruf + 7 angka. <strong>Bukan nomor polisi.</strong> Kosongkan jika tidak membawa kontainer.</span>
                  {!error && <ContainerHint value={form.container_no} size="lg" />}
                </Field>
              </>
            )}

            {step === 2 && (
              <>
                <Field label="Nama Driver">
                  <input required value={form.driver_name} onChange={e => set('driver_name', e.target.value)} maxLength={60}
                    autoComplete="name" className={INPUT} />
                </Field>
                <Field label="Nomor HP Driver">
                  <input required type="tel" inputMode="tel" value={form.driver_phone} onChange={e => set('driver_phone', e.target.value)} maxLength={16}
                    placeholder="08xxxxxxxxxx" autoComplete="tel" className={INPUT} />
                </Field>
                <p className="border-l-8 border-line bg-soft p-3 text-note">{form.vehicle_no} · {form.vendor_name}<br />{form.direction && DIRECTION_LABEL[form.direction]} · {form.material && MATERIAL_LABEL[form.material]}{form.container_no && <><br />Kontainer {form.container_no}</>}</p>
              </>
            )}

            {/* honeypot: disembunyikan dari manusia, diisi bot */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website}
              onChange={e => set('website', e.target.value)} className="hidden" aria-hidden="true" />

            {error && <p role="alert" className="flex items-center gap-3 bg-bad p-3 text-body font-bold text-on-status"><StatusIcon tone="error" size={26} />{error}</p>}

            <div className="flex gap-2.5">
              {step > 0 && <button type="button" disabled={busy} onClick={() => go(step - 1)} className={`${ACT_SECONDARY} !w-auto !px-4 !text-body`}><ArrowLeft size={22} aria-hidden /> Kembali</button>}
              <button type="submit" disabled={busy} className={`${ACT_PRIMARY} min-w-0 flex-1`}>
                {busy ? 'Mengirim...' : step < STEPS.length - 1 ? 'Lanjut' : 'Kirim'}
              </button>
            </div>
            <p className="text-note text-mute">Data dipakai untuk administrasi bongkar/muat di gudang. No. HP tidak ditampilkan di report.</p>
          </form>
        )}
      </div>
    </main>
  );
}

const INPUT = `${FIELD_LG} min-h-act text-lead`;

// group = berisi beberapa tombol pilihan (pakai div, bukan label, supaya klik teks tidak memilih tombol pertama)
function Field({ label, children, group }: { label: string; children: React.ReactNode; group?: boolean }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block" role={group ? 'group' : undefined} aria-label={group ? label : undefined}>
      <span className="mb-1.5 block text-body font-bold">{label}</span>
      {children}
    </Tag>
  );
}

function Choice({ options, value, onChange }: { options: string[][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={`flex min-h-act items-center gap-2 border-2 px-3 text-left text-body font-bold ${value === v ? 'border-ink bg-ink text-page' : 'border-mute'}`}>
          <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 border-current">{value === v && <span className="h-2.5 w-2.5 rounded-full bg-current" />}</span>{label}
        </button>
      ))}
    </div>
  );
}
