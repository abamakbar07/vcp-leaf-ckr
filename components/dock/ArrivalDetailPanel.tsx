'use client';
// Detail 1 kedatangan: edit data registrasi, arahan chamber/dock, link ke plan, data kontainer/seal/DN, foto gate, status, foto proses, report WA.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CHAMBERS, DIRECTION_SHORT, DOCK_ACTIONS, GATE_PHOTOS, MATERIAL_LABEL, PROCESS_PHOTOS, missingGatePhotos, planDiffLabel,
  type DockAction,
} from '@/config/dockTimeslot';
import { fmtDate, fmtDateTime, fmtEta } from '@/config/reportShare';
import type { ArrivalDetail, PlanItem, PlanSuggestion } from '@/lib/dock/types';
import GenerateReportButton from '@/components/reports/GenerateReportButton';
import { checkContainer } from '@/lib/dock/containerNo';
import ArrivalEditForm from './ArrivalEditForm';
import ContainerHint from './ContainerHint';
import DriverLinkCard from './DriverLinkCard';
import PhotoChecklist from './PhotoChecklist';
import TotalKoliField from './TotalKoliField';
import { BTN, INPUT, PlanDiffBadge, StatusBadge, api, type Notify } from './ui';

interface Props {
  arrivalId: number;
  isAdmin: boolean;
  notify: Notify;
  onClose: () => void;
  onChanged: () => void;
}

interface FormState { container_no: string; seal_no: string; dn_no: string; trip_no: string; chamber: string; dock_no: string }

const formOf = (a: ArrivalDetail): FormState => ({
  container_no: a.container_no || '', seal_no: a.seal_no || '', dn_no: a.dn_no || '',
  trip_no: a.trip_no ? String(a.trip_no) : '', chamber: a.chamber || '', dock_no: a.dock_no || '',
});

/** Isian yang belum disimpan dipertahankan; kolom yang tidak disentuh mengikuti data server */
const keepTyped = (typed: FormState, before: ArrivalDetail, now: ArrivalDetail): FormState => {
  const old = formOf(before), out = formOf(now);
  for (const k of Object.keys(out) as (keyof FormState)[]) if (typed[k] !== old[k]) out[k] = typed[k];
  return out;
};

export default function ArrivalDetailPanel({ arrivalId, isAdmin, notify, onClose, onChanged }: Props) {
  const [a, setA] = useState<ArrivalDetail | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PlanItem[] | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { arrival } = await api<{ arrival: ArrivalDetail }>(`/api/dock/arrivals/${arrivalId}`);
      setA(arrival); setForm(formOf(arrival));
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
      onClose();
    }
  }, [arrivalId, notify, onClose]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  // Muat ulang foto (mis. yang dikirim driver lewat link) tanpa menimpa isian form yang belum disimpan
  const aRef = useRef<ArrivalDetail | null>(null);
  const formRef = useRef<FormState | null>(null);
  useEffect(() => { aRef.current = a; formRef.current = form; }, [a, form]);
  /** Data terbaru dari server tanpa menghapus isian form yang belum disimpan (foto, link plan, total koli) */
  const applyKeepForm = useCallback((d: ArrivalDetail) => {
    const prev = aRef.current, f = formRef.current;
    setA(d);
    setForm(prev && f ? keepTyped(f, prev, d) : formOf(d));
  }, []);
  const onPhotos = useCallback((d: ArrivalDetail) => { applyKeepForm(d); onChanged(); }, [applyKeepForm, onChanged]);
  const refresh = useCallback(async () => {
    try {
      const { arrival } = await api<{ arrival: ArrivalDetail }>(`/api/dock/arrivals/${arrivalId}`);
      const prev = aRef.current;
      applyKeepForm(arrival);
      if (prev && arrival.photos.length !== prev.photos.length) onChanged();
    } catch { /* abaikan, coba lagi di putaran berikut */ }
  }, [arrivalId, applyKeepForm, onChanged]);

  // Selama link driver aktif, cek foto baru tiap 20 detik
  const driverLinkActive = !!a?.driver_token && a.status !== 'DEPARTED' && a.status !== 'CANCELLED';
  useEffect(() => {
    if (!driverLinkActive) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 20000);
    return () => clearInterval(t);
  }, [driverLinkActive, refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const patch = async (body: Record<string, unknown>, okMsg: string) => {
    // No. kontainer: format salah ditolak; cek digit tidak cocok boleh disimpan setelah konfirmasi cek fisik
    if (typeof body.container_no === 'string' && body.container_no !== (a?.container_no || '')) {
      const c = checkContainer(body.container_no);
      if (!c.ok && c.code !== 'check') { notify(`❌ ${c.error}`, 'error'); return false; }
      if (!c.ok) {
        if (!confirm(`${c.error}\n\nSudah dicek fisik dan memang begitu tertulis? OK = simpan apa adanya.`)) return false;
        body = { ...body, container_force: true };
      }
    }
    setBusy(true);
    try {
      const { arrival } = await api<{ arrival: ArrivalDetail }>(`/api/dock/arrivals/${arrivalId}`, { method: 'PATCH', json: body });
      if ('seal_no' in body) { setA(arrival); setForm(formOf(arrival)); } else applyKeepForm(arrival); // isian form ikut tersimpan atau tidak
      onChanged();
      notify(okMsg, 'success');
      return true;
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
      return false;
    } finally { setBusy(false); }
  };

  const dirty = !!(a && form && JSON.stringify(form) !== JSON.stringify(formOf(a)));
  const saveForm = () => form && patch({ ...form }, '✅ Data tersimpan.');

  const runAction = async (action: DockAction) => {
    if (action === 'cancel' && !confirm('Batalkan kedatangan ini?')) return;
    // Simpan isian yang belum disimpan bersamaan dengan aksi
    await patch({ ...(dirty && form ? form : {}), action }, `✅ ${DOCK_ACTIONS[action].label.replace(/^\S+\s/, '')}`);
  };

  // Simpan total koli tanpa menimpa isian form kontainer yang belum disimpan
  const saveKoli = async (n: number | null) => {
    try {
      const { arrival } = await api<{ arrival: ArrivalDetail }>(`/api/dock/arrivals/${arrivalId}`, { method: 'PATCH', json: { total_koli: n } });
      onPhotos(arrival);
      notify(n === null ? 'Total koli dikosongkan.' : '✅ Total koli tersimpan.', 'success');
      return true;
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
      return false;
    }
  };

  const link = (planId: number | null) => patch({ plan_id: planId }, planId ? '✅ Terhubung ke plan.' : 'Link plan dilepas.');

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 3) return notify('Ketik minimal 3 karakter (no. kontainer / DN / vendor).', 'warning');
    try { setFound((await api<{ plans: PlanItem[] }>(`/api/dock/plans?q=${encodeURIComponent(q.trim())}`)).plans); }
    catch (err) { notify(`❌ ${err instanceof Error ? err.message : err}`, 'error'); }
  };

  if (!a || !form) {
    return <Shell onClose={onClose} title="Memuat..."><div className="p-6 text-center text-gray-400">⏳ Memuat detail...</div></Shell>;
  }

  const closed = a.status === 'CANCELLED' || a.status === 'DEPARTED';
  // Edit data: staf selama kedatangan masih berjalan; setelah BERANGKAT hanya Admin (koreksi); BATAL terkunci
  const canEdit = a.status !== 'CANCELLED' && (a.status !== 'DEPARTED' || isAdmin);
  const locked = !canEdit;
  const actions = (Object.keys(DOCK_ACTIONS) as DockAction[])
    .filter(k => (DOCK_ACTIONS[k].from as readonly string[]).includes(a.status))
    .filter(k => k !== 'cancel' || isAdmin);
  // Ikut no. kontainer yang sedang diisi: Gate OK menyimpan isian itu juga, jadi fotonya sudah wajib
  const gateMissing = missingGatePhotos(!!form.container_no.trim(), a.photos.map(p => p.category)).map(c => c.key);
  const place = [a.chamber, a.dock_no && `Dock ${a.dock_no}`].filter(Boolean).join(' · ');

  // Konteks yang di-burn ke foto evidence: antrian, plat, kontainer
  const stampContext = [`Antrian ${a.queue_no}`, a.vehicle_no, form.container_no || a.container_no].filter(Boolean).join(' · ');

  return (
    <Shell onClose={onClose} title={<span>{a.queue_no} · {a.vehicle_no}</span>}>
      {/* Ringkasan */}
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <StatusBadge status={a.status} />
        <span className="text-xs font-bold">{DIRECTION_SHORT[a.direction]} · {MATERIAL_LABEL[a.material]}</span>
        <span className="text-xs text-gray-500">Registrasi {fmtDateTime(a.registered_at)}</span>
        {canEdit && !editing && (
          <button type="button" onClick={() => setEditing(true)} className="ml-auto min-h-9 px-3 rounded-md border border-amber-400 bg-white text-xs font-bold text-amber-800">
            ✏️ Edit data
          </button>
        )}
      </div>
      {editing && (
        <ArrivalEditForm arrival={a} busy={busy} onCancel={() => setEditing(false)}
          onSave={changes => patch({ ...(dirty && form ? form : {}), ...changes }, '✅ Data registrasi diperbarui.')} />
      )}
      {a.status === 'DEPARTED' && isAdmin && <p className="text-[11px] text-amber-800 font-semibold mb-2">Kedatangan sudah berangkat: perubahan data dianggap koreksi Admin dan tercatat di audit log.</p>}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm mb-3">
        <div><dt className="text-[11px] text-gray-500">Vendor</dt><dd className="font-bold">{a.vendor_name}</dd></div>
        <div><dt className="text-[11px] text-gray-500">Driver</dt><dd className="font-bold">{a.driver_name} · <a href={`tel:${a.driver_phone}`} className="underline">{a.driver_phone}</a></dd></div>
      </dl>

      {/* Arahan chamber / dock */}
      <Card title="Arahkan driver ke" accent="border-indigo-400">
        <div className="text-2xl font-black text-indigo-900 mb-2">{place || <span className="text-base text-gray-400">Belum ditentukan</span>}</div>
        {a.plan ? (
          <div className="rounded-md bg-indigo-50 border border-indigo-200 p-2 text-xs mb-2">
            <div className="flex flex-wrap items-center gap-1 font-bold">
              Plan {fmtDate(a.plan.plan_date)}{a.plan.slot_time ? ` ${fmtEta(a.plan.slot_time)}` : ''} <PlanDiffBadge diff={a.planDayDiff} />
            </div>
            <div className="text-gray-700">{a.plan.vendor_name || '-'} · Kont {a.plan.container_no || '-'} · DN {a.plan.dn_no || '-'} · Trip {a.plan.trip_no ?? '-'} · {a.plan.chamber || '-'} Dock {a.plan.dock_no || '-'}</div>
            {!closed && <button type="button" disabled={busy} onClick={() => link(null)} className="mt-1 underline text-red-700 font-bold">Lepas link plan</button>}
          </div>
        ) : (
          <p className="text-xs text-orange-700 font-semibold mb-2">Belum terhubung ke planning.</p>
        )}

        {!closed && a.suggestions.length > 0 && (
          <div className="mb-2">
            <div className="text-[11px] font-bold text-gray-600 mb-1">{a.plan ? 'Plan lain yang mirip' : 'Saran plan'}</div>
            <ul className="space-y-1">
              {a.suggestions.map(s => <SuggestionRow key={s.plan.id} s={s} busy={busy} onLink={() => link(s.plan.id)} />)}
            </ul>
          </div>
        )}

        {!closed && (
          <form onSubmit={search} className="flex gap-2">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari plan: no. kontainer / DN / vendor" className={INPUT} />
            <button type="submit" className={`${BTN} bg-gray-800 text-white`}>Cari</button>
          </form>
        )}
        {found && (
          <ul className="mt-2 space-y-1 max-h-48 overflow-y-auto">
            {found.length === 0 && <li className="text-xs text-gray-500">Tidak ada plan yang cocok.</li>}
            {found.map(p => (
              <li key={p.id} className="flex items-center justify-between gap-2 text-xs border border-gray-200 rounded p-1.5">
                <span>
                  <strong>{fmtDate(p.plan_date)}</strong> · {p.vendor_name || '-'} · Kont {p.container_no || '-'} · DN {p.dn_no || '-'} · Trip {p.trip_no ?? '-'}
                  {p.arrival && <span className="text-orange-700"> · sudah dipakai {p.arrival.queue_no}</span>}
                </span>
                <button type="button" disabled={busy || (!!p.arrival && p.arrival.id !== a.id)} onClick={() => link(p.id)}
                  className={`${BTN} bg-indigo-700 text-white flex-none`}>Link</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Data armada */}
      <Card title="Data kontainer & penempatan">
        <div className="grid grid-cols-2 gap-2">
          <Labeled label="No. Kontainer"><input value={form.container_no} disabled={locked} onChange={e => setForm({ ...form, container_no: e.target.value.toUpperCase() })} className={`${INPUT} uppercase`} />{form.container_no !== (a.container_no || '') && <ContainerHint value={form.container_no} />}</Labeled>
          <Labeled label="No. Seal"><input value={form.seal_no} disabled={locked} onChange={e => setForm({ ...form, seal_no: e.target.value.toUpperCase() })} className={`${INPUT} uppercase`} /></Labeled>
          <Labeled label="No. DN"><input value={form.dn_no} disabled={locked} onChange={e => setForm({ ...form, dn_no: e.target.value.toUpperCase() })} className={`${INPUT} uppercase`} /></Labeled>
          <Labeled label="Trip ke-"><input value={form.trip_no} disabled={locked} inputMode="numeric" onChange={e => setForm({ ...form, trip_no: e.target.value.replace(/\D/g, '') })} className={INPUT} /></Labeled>
          <Labeled label="Chamber WH">
            <select value={form.chamber} disabled={locked} onChange={e => setForm({ ...form, chamber: e.target.value })} className={INPUT}>
              <option value="">-</option>
              {CHAMBERS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Labeled>
          <Labeled label="No. Loading Dock"><input value={form.dock_no} disabled={locked} maxLength={10} onChange={e => setForm({ ...form, dock_no: e.target.value })} className={INPUT} /></Labeled>
        </div>
        {!locked && (
          <button type="button" disabled={busy || !dirty} onClick={saveForm} className={`${BTN} w-full mt-2 bg-amber-600 text-white`}>
            {busy ? '⏳ Menyimpan...' : dirty ? '💾 Simpan data' : 'Tersimpan'}
          </button>
        )}
      </Card>

      {/* Link + QR untuk driver / kerani */}
      <Card title="Foto oleh driver / kerani" accent="border-indigo-300">
        <DriverLinkCard arrivalId={a.id} hasLink={!!a.driver_token} closed={closed} driverName={a.driver_name} driverPhone={a.driver_phone}
          vehicleNo={a.vehicle_no} queueNo={a.queue_no} notify={notify} onRefresh={refresh} />
      </Card>

      {/* Foto gate */}
      <Card title={`Evidence gate · wajib kurang ${gateMissing.length}`}>
        <PhotoChecklist arrivalId={a.id} stampContext={stampContext} categories={GATE_PHOTOS.filter(c => !c.containerOnly || !!form.container_no || a.photos.some(p => p.category === c.key))}
          photos={a.photos} missing={gateMissing} disabled={a.status === 'CANCELLED'} notify={notify} onChange={onPhotos} />
        {!a.container_no && <p className="text-[11px] text-gray-500 mt-1">Foto no. kontainer & seal muncul setelah No. Kontainer diisi (armada tanpa kontainer tidak wajib).</p>}
        {a.photos.some(p => p.source === 'DRIVER') && <p className="text-[11px] text-indigo-700 font-semibold mt-1">Foto bertanda DRIVER dikirim lewat link. Periksa dulu; hapus & minta ulang kalau tidak jelas, baru Gate OK.</p>}
      </Card>

      {/* Status */}
      {actions.length > 0 && (
        <Card title="Update status">
          <div className="grid grid-cols-2 gap-2">
            {actions.map(k => (
              <button key={k} type="button" disabled={busy || (k === 'gate_check' && gateMissing.length > 0)} onClick={() => runAction(k)}
                title={k === 'gate_check' && gateMissing.length ? 'Lengkapi foto gate wajib dulu' : undefined}
                className={`${BTN} min-h-12 ${k === 'cancel' ? 'bg-white border border-red-300 text-red-700' : 'bg-gray-900 text-white'} ${actions.length === 1 ? 'col-span-2' : ''}`}>
                {DOCK_ACTIONS[k].label}
              </button>
            ))}
          </div>
          {actions.includes('gate_check') && gateMissing.length > 0 && <p className="text-[11px] text-red-700 font-semibold mt-1">Lengkapi foto gate wajib (*) sebelum Gate OK.</p>}
        </Card>
      )}

      {/* Foto proses */}
      <Card title={`Foto proses ${DIRECTION_SHORT[a.direction].toLowerCase()} (security / checker)`}>
        <div className="mb-3">
          <TotalKoliField value={a.total_koli ?? null} verb={DIRECTION_SHORT[a.direction]} disabled={a.status === 'CANCELLED'}
            meta={[a.total_koli_by, a.total_koli_at && fmtDateTime(a.total_koli_at)].filter(Boolean).join(' · ')}
            onSave={saveKoli} />
          {a.status === 'DONE' && (a.total_koli ?? null) === null && <p className="text-[11px] text-orange-700 font-semibold mt-1">Proses sudah selesai tapi total koli belum diisi.</p>}
        </div>
        <PhotoChecklist arrivalId={a.id} stampContext={stampContext} categories={PROCESS_PHOTOS} photos={a.photos} disabled={a.status === 'CANCELLED'} notify={notify} onChange={onPhotos} />
      </Card>

      {/* Report WA */}
      <Card title="Report WhatsApp">
        <GenerateReportButton target={{ scope: 'dock', dock_arrival_id: a.id }} notify={notify} refreshKey={`${a.photos.length}-${a.status}-${a.total_koli ?? ''}`} />
      </Card>
    </Shell>
  );
}

function SuggestionRow({ s, busy, onLink }: { s: PlanSuggestion; busy: boolean; onLink: () => void }) {
  const p = s.plan;
  return (
    <li className="flex items-center justify-between gap-2 text-xs border border-gray-200 rounded p-1.5">
      <div className="min-w-0">
        <div className="font-bold flex flex-wrap items-center gap-1">
          {fmtDate(p.plan_date)}{p.slot_time ? ` ${fmtEta(p.slot_time)}` : ''} · {p.chamber || '-'} Dock {p.dock_no || '-'}
          <span className="px-1.5 rounded bg-gray-100 text-gray-700 font-semibold" title={planDiffLabel(s.dayDiff)}>{s.dayDiff === 0 ? 'H' : s.dayDiff > 0 ? `H+${s.dayDiff}` : `H${s.dayDiff}`}</span>
        </div>
        <div className="text-gray-600 truncate">{p.vendor_name || '-'} · Kont {p.container_no || '-'} · DN {p.dn_no || '-'} · Trip {p.trip_no ?? '-'}</div>
        <div className="text-[10px] text-gray-500">{s.reasons.join(' · ') || 'Kemiripan rendah'}</div>
      </div>
      <button type="button" disabled={busy} onClick={onLink} className={`${BTN} bg-indigo-700 text-white flex-none`}>Link</button>
    </li>
  );
}

function Shell({ title, onClose, children }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/70 sm:p-4" onClick={onClose}>
      <div className="bg-gray-50 w-full max-w-2xl max-h-[94vh] overflow-y-auto rounded-t-2xl sm:rounded-xl border-t-4 border-indigo-500 p-3 sm:p-4"
        onClick={e => e.stopPropagation()}>
        <div className="sticky -top-3 sm:-top-4 z-10 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-gray-50 flex justify-between items-center gap-2 mb-2 font-extrabold text-base text-gray-900 border-b border-gray-200">
          <span>{title}</span>
          <button type="button" onClick={onClose} className="min-h-9 px-3 rounded-md border border-gray-300 text-sm font-bold bg-white">Tutup</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Card({ title, accent = 'border-gray-200', children }: { title: string; accent?: string; children: React.ReactNode }) {
  return (
    <section className={`bg-white rounded-lg border ${accent} p-3 mb-3`}>
      <h3 className="text-xs font-extrabold uppercase tracking-wide text-gray-600 mb-2">{title}</h3>
      {children}
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="block text-[11px] font-bold text-gray-600 mb-0.5">{label}</span>{children}</label>;
}
