'use client';
// Detail 1 kedatangan: edit data registrasi, arahan chamber/dock, link ke plan, data kontainer/seal/DN, foto gate, status, foto proses, report WA.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Phone, X } from 'lucide-react';
import { DccCard, StatusWord } from '@/components/dcc/ui';
import { ACT_PRIMARY, BTN_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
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
import { INPUT, Labeled, PlanDiffBadge, QueueNo, StatusBadge, actionLabel, api, type Notify } from './ui';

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
    await patch({ ...(dirty && form ? form : {}), action }, `✅ ${actionLabel(action)}`);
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
    return <Shell onClose={onClose} title="Memuat..."><div className="p-6 text-center text-body text-mute">Memuat detail...</div></Shell>;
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

  const missingNames = GATE_PHOTOS.filter(c => gateMissing.includes(c.key)).map(c => c.label).join(', ');
  const next = actions.find(k => k !== 'cancel');
  const gateBlocked = next === 'gate_check' && gateMissing.length > 0;

  return (
    <Shell onClose={onClose} title={<><QueueNo value={a.queue_no} className="text-title" /><span className="min-w-0 truncate text-title font-extrabold">{a.vehicle_no}</span></>}
      footer={next && (
        <>
          {gateBlocked && <StatusWord tone="error" className="mb-2 [@media(max-height:480px)]:!hidden">Kurang {gateMissing.length} foto wajib: {missingNames}</StatusWord>}
          <button type="button" disabled={busy || gateBlocked} onClick={() => runAction(next)} title={gateBlocked ? 'Lengkapi foto gate wajib dulu' : undefined} className={ACT_PRIMARY}>{actionLabel(next)}</button>
        </>
      )}>
      {/* Ringkasan */}
      <div className="mb-3">
        <StatusBadge status={a.status} className="!text-body" />
        <p className="mt-1 text-title font-extrabold">{place || <span className="text-lead text-mute">Dock belum ditentukan</span>}</p>
        <p className="text-body">{DIRECTION_SHORT[a.direction]} · {MATERIAL_LABEL[a.material]} · {a.vendor_name}</p>
        <p className="flex flex-wrap items-center gap-x-3 text-body">{a.driver_name}<a href={`tel:${a.driver_phone}`} className="inline-flex min-h-tap items-center gap-1.5 font-bold underline underline-offset-4"><Phone size={18} aria-hidden />{a.driver_phone}</a></p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-note text-mute">Registrasi {fmtDateTime(a.registered_at)}</span>
          {canEdit && !editing && <button type="button" onClick={() => setEditing(true)} className={BTN_SECONDARY}><Pencil size={18} aria-hidden /> Edit data</button>}
        </div>
      </div>
      {editing && (
        <ArrivalEditForm arrival={a} busy={busy} onCancel={() => setEditing(false)}
          onSave={changes => patch({ ...(dirty && form ? form : {}), ...changes }, '✅ Data registrasi diperbarui.')} />
      )}
      {a.status === 'DEPARTED' && isAdmin && <StatusWord tone="warning" className="mb-3">Kedatangan sudah berangkat: perubahan data dianggap koreksi Admin dan tercatat di audit log.</StatusWord>}

      {/* Data armada */}
      <DccCard title="Data kontainer & penempatan">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="max-sm:col-span-2"><Labeled label="No. Kontainer"><input value={form.container_no} disabled={locked} onChange={e => setForm({ ...form, container_no: e.target.value.toUpperCase() })} className={`${INPUT} uppercase`} />{form.container_no !== (a.container_no || '') && <ContainerHint value={form.container_no} />}</Labeled></div>
          <Labeled label="No. Seal"><input value={form.seal_no} disabled={locked} onChange={e => setForm({ ...form, seal_no: e.target.value.toUpperCase() })} className={`${INPUT} uppercase`} /></Labeled>
          <Labeled label="No. DN"><input value={form.dn_no} disabled={locked} onChange={e => setForm({ ...form, dn_no: e.target.value.toUpperCase() })} className={`${INPUT} uppercase`} /></Labeled>
          <Labeled label="Chamber WH">
            <select value={form.chamber} disabled={locked} onChange={e => setForm({ ...form, chamber: e.target.value })} className={INPUT}>
              <option value="">-</option>
              {CHAMBERS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Labeled>
          <Labeled label="No. Loading Dock"><input value={form.dock_no} disabled={locked} maxLength={10} onChange={e => setForm({ ...form, dock_no: e.target.value })} className={INPUT} /></Labeled>
          <Labeled label="Trip ke-"><input value={form.trip_no} disabled={locked} inputMode="numeric" onChange={e => setForm({ ...form, trip_no: e.target.value.replace(/\D/g, '') })} className={INPUT} /></Labeled>
        </div>
        {!locked && (
          <button type="button" disabled={busy || !dirty} onClick={saveForm} className={`${dirty ? BTN_PRIMARY : BTN_SECONDARY} mt-3 min-h-12 w-full`}>
            {busy ? 'Menyimpan...' : dirty ? 'Simpan data' : 'Tersimpan'}
          </button>
        )}
      </DccCard>

      {/* Foto gate */}
      <DccCard title="Evidence gate" actions={gateMissing.length ? <StatusWord tone="error">Kurang {gateMissing.length} foto</StatusWord> : <StatusWord tone="success">Foto wajib lengkap</StatusWord>}>
        <PhotoChecklist arrivalId={a.id} stampContext={stampContext} categories={GATE_PHOTOS.filter(c => !c.containerOnly || !!form.container_no || a.photos.some(p => p.category === c.key))}
          photos={a.photos} missing={gateMissing} disabled={a.status === 'CANCELLED'} notify={notify} onChange={onPhotos} />
        {!a.container_no && <p className="mt-2 text-note text-mute">Foto no. kontainer & seal muncul setelah No. Kontainer diisi (armada tanpa kontainer tidak wajib).</p>}
        {a.photos.some(p => p.source === 'DRIVER') && <StatusWord tone="warning" className="mt-2">Foto bertanda DRIVER dikirim lewat link. Periksa dulu; hapus & minta ulang kalau tidak jelas, baru Gate OK.</StatusWord>}
      </DccCard>

      {/* Link + QR untuk driver / kerani */}
      <DccCard title="Foto oleh driver / kerani">
        <DriverLinkCard arrivalId={a.id} hasLink={!!a.driver_token} closed={closed} driverName={a.driver_name} driverPhone={a.driver_phone}
          vehicleNo={a.vehicle_no} queueNo={a.queue_no} notify={notify} onRefresh={refresh} />
      </DccCard>

      {/* Plan */}
      <DccCard title="Plan">
        {a.plan ? (
          <div className="mb-3 text-body">
            <p className="flex flex-wrap items-center gap-x-3 font-bold">{fmtDate(a.plan.plan_date)}{a.plan.slot_time ? ` ${fmtEta(a.plan.slot_time)}` : ''} <PlanDiffBadge diff={a.planDayDiff} /></p>
            <p className="text-note text-mute">{a.plan.vendor_name || '-'} · Kont {a.plan.container_no || '-'} · DN {a.plan.dn_no || '-'} · Trip {a.plan.trip_no ?? '-'} · {a.plan.chamber || '-'} Dock {a.plan.dock_no || '-'}</p>
            {!closed && <button type="button" disabled={busy} onClick={() => link(null)} className="min-h-tap text-note font-bold text-bad-ink underline underline-offset-4">Lepas link plan</button>}
          </div>
        ) : (
          <StatusWord tone="warning" className="mb-3">Belum terhubung ke planning.</StatusWord>
        )}

        {!closed && a.suggestions.length > 0 && (
          <div className="mb-3">
            <h3 className="text-note font-bold">{a.plan ? 'Plan lain yang mirip' : 'Saran plan'}</h3>
            <ul>
              {a.suggestions.map(s => <SuggestionRow key={s.plan.id} s={s} busy={busy} onLink={() => link(s.plan.id)} />)}
            </ul>
          </div>
        )}

        {!closed && (
          <form onSubmit={search} className="flex gap-2">
            <input value={q} onChange={e => setQ(e.target.value)} aria-label="Cari plan" placeholder="No. kontainer / DN / vendor" className={INPUT} />
            <button type="submit" className={BTN_SECONDARY}>Cari</button>
          </form>
        )}
        {found && (
          <ul className="mt-2 max-h-72 overflow-y-auto">
            {found.length === 0 && <li className="text-note text-mute">Tidak ada plan yang cocok.</li>}
            {found.map(p => (
              <li key={p.id} className="flex items-center justify-between gap-3 border-b border-line py-2 text-note">
                <span className="min-w-0">
                  <strong>{fmtDate(p.plan_date)}</strong> · {p.vendor_name || '-'} · Kont {p.container_no || '-'} · DN {p.dn_no || '-'} · Trip {p.trip_no ?? '-'}
                  {p.arrival && <StatusWord tone="warning" className="flex">Sudah dipakai {p.arrival.queue_no}</StatusWord>}
                </span>
                <button type="button" disabled={busy || (!!p.arrival && p.arrival.id !== a.id)} onClick={() => link(p.id)} className={`${BTN_SECONDARY} shrink-0`}>Link</button>
              </li>
            ))}
          </ul>
        )}
      </DccCard>

      {/* Foto proses */}
      <DccCard title={`Foto proses ${DIRECTION_SHORT[a.direction].toLowerCase()} (security / checker)`}>
        <div className="mb-3">
          <TotalKoliField value={a.total_koli ?? null} verb={DIRECTION_SHORT[a.direction]} disabled={a.status === 'CANCELLED'}
            meta={[a.total_koli_by, a.total_koli_at && fmtDateTime(a.total_koli_at)].filter(Boolean).join(' · ')}
            onSave={saveKoli} />
          {a.status === 'DONE' && (a.total_koli ?? null) === null && <StatusWord tone="warning" className="mt-1">Proses sudah selesai tapi total koli belum diisi.</StatusWord>}
        </div>
        <PhotoChecklist arrivalId={a.id} stampContext={stampContext} categories={PROCESS_PHOTOS} photos={a.photos} disabled={a.status === 'CANCELLED'} notify={notify} onChange={onPhotos} />
      </DccCard>

      {/* Report WA */}
      <DccCard title="Report WhatsApp">
        <GenerateReportButton target={{ scope: 'dock', dock_arrival_id: a.id }} notify={notify} refreshKey={`${a.photos.length}-${a.status}-${a.total_koli ?? ''}`} />
      </DccCard>

      {actions.includes('cancel') && (
        <DccCard title="Batalkan kedatangan">
          <button type="button" disabled={busy} onClick={() => runAction('cancel')} className={`${BTN_SECONDARY} min-h-12 w-full !border-bad-ink !text-bad-ink`}>{actionLabel('cancel')}</button>
        </DccCard>
      )}
    </Shell>
  );
}

function SuggestionRow({ s, busy, onLink }: { s: PlanSuggestion; busy: boolean; onLink: () => void }) {
  const p = s.plan;
  return (
    <li className="flex items-center justify-between gap-3 border-b border-line py-2 text-note">
      <div className="min-w-0">
        <p className="font-bold">
          {fmtDate(p.plan_date)}{p.slot_time ? ` ${fmtEta(p.slot_time)}` : ''} · {p.chamber || '-'} Dock {p.dock_no || '-'}{' '}
          <span title={planDiffLabel(s.dayDiff)}>({s.dayDiff === 0 ? 'H' : s.dayDiff > 0 ? `H+${s.dayDiff}` : `H${s.dayDiff}`})</span>
        </p>
        <p className="text-mute">{p.vendor_name || '-'} · Kont {p.container_no || '-'} · DN {p.dn_no || '-'} · Trip {p.trip_no ?? '-'}</p>
        <p className="text-mute">{s.reasons.join(' · ') || 'Kemiripan rendah'}</p>
      </div>
      <button type="button" disabled={busy} onClick={onLink} className={`${BTN_SECONDARY} shrink-0`}>Link</button>
    </li>
  );
}

/** footer = langkah berikutnya, selalu terlihat walau isi panel panjang */
function Shell({ title, footer, onClose, children }: { title: React.ReactNode; footer?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose} data-dialog>
      <div role="dialog" aria-modal="true" aria-label="Detail kedatangan" className="flex max-h-[96svh] w-full max-w-2xl flex-col border-t-4 border-ink bg-page text-ink" onClick={e => e.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-1 pl-3 pr-1 sm:pl-4">
          <div className="flex min-w-0 items-baseline gap-3">{title}</div>
          <button type="button" onClick={onClose} className="inline-flex min-h-12 shrink-0 items-center gap-1 px-3 text-note font-bold -outline-offset-4 hover:bg-soft"><X size={22} aria-hidden /> Tutup</button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">{children}</div>
        {footer && <div className="shrink-0 border-t-[3px] border-ink p-3 sm:px-4">{footer}</div>}
      </div>
    </div>
  );
}
