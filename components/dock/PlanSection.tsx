'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Tab "Planning" (Admin): import Excel / input manual plan kedatangan, status kecocokan plan vs aktual (H-1/H+1),
// dan panel kedatangan yang belum terhubung ke plan (link satu klik).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, Plus, RefreshCw, Upload, X } from 'lucide-react';
import { CELL_HEAD, DccCard, EmptyIcon, StatusWord } from '@/components/dcc/ui';
import { ACT_PRIMARY, BTN_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
import {
  CHAMBERS, DIRECTIONS, DIRECTION_SHORT, DOCK_MATCH_WINDOW_DAYS, MATERIALS, MATERIAL_LABEL, PLAN_TEMPLATE, addDays, wibDate,
} from '@/config/dockTimeslot';
import { fmtDate, fmtEta } from '@/config/reportShare';
import { getVal, parseExcelDate, parseExcelTime, readFirstSheet, writeWorkbook } from '@/lib/excel';
import type { ArrivalItem, PlanItem } from '@/lib/dock/types';
import { INPUT, Labeled, PlanDiffBadge, StatusBadge, api, timeWib, type Notify } from './ui';
import ContainerHint from './ContainerHint';

interface PlanForm {
  plan_date: string; slot_time: string; vendor_name: string; direction: string; material: string;
  container_no: string; dn_no: string; trip_no: string; chamber: string; dock_no: string; notes: string;
}

const emptyForm = (date: string): PlanForm => ({
  plan_date: date, slot_time: '', vendor_name: '', direction: 'UNLOADING', material: 'LEAF_CLOVE',
  container_no: '', dn_no: '', trip_no: '', chamber: '', dock_no: '', notes: '',
});

const formOf = (p: PlanItem): PlanForm => ({
  plan_date: p.plan_date, slot_time: p.slot_time ? p.slot_time.slice(0, 5) : '', vendor_name: p.vendor_name,
  direction: p.direction, material: p.material, container_no: p.container_no, dn_no: p.dn_no, trip_no: p.trip_no ? String(p.trip_no) : '',
  chamber: p.chamber || '', dock_no: p.dock_no || '', notes: p.notes || '',
});

const MATCH: Record<PlanItem['matchStatus'], { label: string; badge: ReactNode }> = {
  ARRIVED: { label: 'Sudah datang', badge: <StatusWord tone="success">Sudah datang</StatusWord> },
  PENDING: { label: 'Belum datang', badge: <StatusWord icon={<EmptyIcon />}>Belum datang</StatusWord> },
  NO_SHOW: { label: 'Tidak datang', badge: <StatusWord tone="error">Tidak datang</StatusWord> },
};

/** Baris Excel -> field plan (nama header fleksibel, Bahasa Indonesia / Inggris) */
function mapExcelRow(row: Record<string, any>, i: number) {
  const rawTime = getVal(row, ['slot_time', 'jam', 'jam slot', 'slot', 'eta', 'time']);
  const rawDate = getVal(row, ['plan_date', 'tanggal', 'tgl', 'date', 'tanggal plan', 'tgl plan']);
  return {
    __row: i + 2, // +1 header, +1 basis-1
    plan_date: rawDate === '' ? '' : parseExcelDate(rawDate),
    slot_time: rawTime === '' ? '' : parseExcelTime(rawTime),
    vendor_name: getVal(row, ['vendor', 'vendor_name', 'nama vendor', 'ekspedisi', 'supplier']),
    direction: getVal(row, ['kegiatan', 'direction', 'loading/unloading', 'tipe', 'type']),
    material: getVal(row, ['jenis', 'material', 'jenis muatan']),
    container_no: getVal(row, ['container_no', 'no kontainer', 'no. kontainer', 'container', 'kontainer', 'no container']),
    dn_no: getVal(row, ['dn_no', 'no dn', 'no. dn', 'dn', 'delivery note']),
    trip_no: getVal(row, ['trip', 'trip_no', 'trip ke', 'trip ke-', 'rit']),
    chamber: getVal(row, ['chamber', 'chamber wh', 'gudang', 'wh']),
    dock_no: getVal(row, ['dock', 'dock_no', 'loading dock', 'no dock', 'no. dock']),
    notes: getVal(row, ['notes', 'catatan', 'keterangan']),
  };
}

export default function PlanSection({ notify }: { notify: Notify }) {
  const today = wibDate();
  const [from, setFrom] = useState(addDays(today, -1));
  const [to, setTo] = useState(addDays(today, 1));
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [unlinked, setUnlinked] = useState<ArrivalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: number | null; form: PlanForm } | null>(null);
  const [filter, setFilter] = useState<'ALL' | PlanItem['matchStatus']>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const j = await api<{ plans: PlanItem[]; unlinked: ArrivalItem[]; from: string; to: string }>(`/api/dock/plans?from=${from}&to=${to}`);
      setPlans(j.plans); setUnlinked(j.unlinked);
    } catch (e) { notify(`❌ ${e instanceof Error ? e.message : e}`, 'error'); }
    finally { setLoading(false); }
  }, [from, to, notify]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const importExcel = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const rows = (await readFirstSheet(file)).map(mapExcelRow).filter(r => r.container_no !== '' || r.dn_no !== '' || r.vendor_name !== '');
      if (rows.length === 0) throw new Error('File kosong / header tidak dikenali. Gunakan template.');
      const j = await api<{ saved: number }>('/api/dock/plans', { method: 'POST', json: { plans: rows } });
      notify(`✅ ${j.saved} plan tersimpan (baris yang sama diperbarui).`, 'success');
      const dates = rows.map(r => r.plan_date).filter(Boolean).sort();
      if (dates.length) { setFrom(dates[0] < from ? dates[0] : from); setTo(dates[dates.length - 1] > to ? dates[dates.length - 1] : to); }
      load();
    } catch (e) { notify(`❌ Import gagal: ${e instanceof Error ? e.message : e}`, 'error'); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing.id) await api(`/api/dock/plans/${editing.id}`, { method: 'PATCH', json: { plan: editing.form } });
      else await api('/api/dock/plans', { method: 'POST', json: { plan: editing.form } });
      notify('✅ Plan tersimpan.', 'success');
      setEditing(null);
      load();
    } catch (e) { notify(`❌ ${e instanceof Error ? e.message : e}`, 'error'); }
    finally { setBusy(false); }
  };

  const remove = async (p: PlanItem) => {
    if (!confirm(`Hapus plan ${fmtDate(p.plan_date)} · ${p.container_no || p.dn_no}?${p.arrival ? `\nKedatangan ${p.arrival.queue_no} akan terlepas dari plan ini.` : ''}`)) return;
    try { await api(`/api/dock/plans/${p.id}`, { method: 'DELETE' }); notify('Plan dihapus.', 'success'); load(); }
    catch (e) { notify(`❌ ${e instanceof Error ? e.message : e}`, 'error'); }
  };

  const linkArrival = async (arrivalId: number, planId: number) => {
    setBusy(true);
    try {
      await api(`/api/dock/arrivals/${arrivalId}`, { method: 'PATCH', json: { plan_id: planId } });
      notify('✅ Kedatangan terhubung ke plan.', 'success');
      load();
    } catch (e) { notify(`❌ ${e instanceof Error ? e.message : e}`, 'error'); }
    finally { setBusy(false); }
  };

  const shown = useMemo(() => plans.filter(p => filter === 'ALL' || p.matchStatus === filter), [plans, filter]);
  const count = (s: PlanItem['matchStatus']) => plans.filter(p => p.matchStatus === s).length;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <section>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" onClick={() => setEditing({ id: null, form: emptyForm(today) })} className={`${BTN_PRIMARY} max-sm:min-h-12 max-sm:w-full`}><Plus size={18} aria-hidden /> Tambah plan</button>
          <label className={`${BTN_SECONDARY} cursor-pointer focus-within:outline-3 focus-within:outline-focus max-sm:flex-1 ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            <Upload size={18} aria-hidden /> Import Excel
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={e => { importExcel(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={() => writeWorkbook([{ name: 'Plan Dock', rows: PLAN_TEMPLATE }], 'template_plan_loading_dock.xlsx')}
            className={`${BTN_SECONDARY} max-sm:flex-1`}><Download size={18} aria-hidden /> Template Excel</button>
        </div>
        <details className="mt-1 text-note text-mute">
          <summary className="flex min-h-tap cursor-pointer items-center font-bold text-ink underline underline-offset-4">Cara import dan pencocokan</summary>
          <p className="max-w-[75ch]">
            Import memperbarui baris dengan tanggal + no. kontainer + DN + trip yang sama. Kedatangan dicocokkan ke plan dalam rentang ±{DOCK_MATCH_WINDOW_DAYS} hari
            (H-1 / H+1 tetap bisa di-link; tanggal plan & aktual tidak saling menimpa). Plan yang lewat {DOCK_MATCH_WINDOW_DAYS} hari tanpa kedatangan ditandai &quot;Tidak datang&quot;.
          </p>
        </details>
      </section>

      {/* Kedatangan belum terhubung */}
      {unlinked.length > 0 && (
        <DccCard title={<StatusWord tone="warning" className="!text-lead">Kedatangan belum terhubung ke plan ({unlinked.length})</StatusWord>}>
          <ul>
            {unlinked.map(a => (
              <li key={a.id} className="border-b border-line py-2.5 text-note">
                <div className="flex flex-wrap items-center gap-x-3">
                  <strong className="text-lead">{a.vehicle_no}</strong>
                  <StatusBadge status={a.status} />
                  <span className="text-mute">{a.queue_no} · {fmtDate(a.arrival_date)} {timeWib(a.registered_at)}</span>
                </div>
                <p>{DIRECTION_SHORT[a.direction]} · {MATERIAL_LABEL[a.material]} · {a.vendor_name} · Kont {a.container_no || '-'} · DN {a.dn_no || '-'}</p>
                {a.suggestions.length === 0 ? <p className="text-mute">Belum ada plan yang mirip dalam ±{DOCK_MATCH_WINDOW_DAYS} hari. Lengkapi no. kontainer / DN, atau cari dari detail kedatangan.</p> : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {a.suggestions.slice(0, 3).map(s => (
                      <button key={s.plan.id} type="button" disabled={busy} onClick={() => linkArrival(a.id, s.plan.id)}
                        className="min-h-tap border border-mute px-3 py-1.5 text-left hover:bg-soft disabled:opacity-50 max-sm:w-full">
                        <span className="flex flex-wrap items-center gap-x-3 font-bold">Link ke {fmtDate(s.plan.plan_date)} <PlanDiffBadge diff={s.dayDiff} /></span>
                        <span className="block text-mute">{s.plan.container_no || s.plan.dn_no} · {s.plan.chamber || '-'} Dock {s.plan.dock_no || '-'} · {s.reasons.filter(r => !r.startsWith('Plan H')).join(', ') || 'mirip'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </DccCard>
      )}

      {/* Daftar plan */}
      <DccCard title="Daftar plan">
        <div className="mb-3 grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
          <label className="min-w-0 flex-1 text-note font-semibold text-mute sm:flex-none">Dari<input type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} className={`${INPUT} mt-1 block text-ink sm:w-44`} /></label>
          <label className="min-w-0 flex-1 text-note font-semibold text-mute sm:flex-none">Sampai<input type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} className={`${INPUT} mt-1 block text-ink sm:w-44`} /></label>
          <select aria-label="Filter plan" value={filter} onChange={e => setFilter(e.target.value as typeof filter)} className={`${INPUT} min-w-0 sm:w-auto`}>
            {(['ALL', 'ARRIVED', 'PENDING', 'NO_SHOW'] as const).map(f => <option key={f} value={f}>{f === 'ALL' ? `Semua (${plans.length})` : `${MATCH[f].label} (${count(f)})`}</option>)}
          </select>
          <button type="button" onClick={load} disabled={loading} className={BTN_SECONDARY}><RefreshCw size={18} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} /> Muat ulang</button>
        </div>
        {shown.length === 0 ? <p className="py-6 text-center text-body text-mute">{loading ? 'Memuat...' : 'Belum ada plan di rentang ini.'}</p> : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Daftar plan">
            <table className="w-full min-w-[56rem] text-note">
              <thead>
                <tr className={`${CELL_HEAD} [&_th]:py-1.5 [&_th]:pr-3`}><th>Tgl / Jam</th><th>Status</th><th>Vendor</th><th>Kegiatan</th><th>Kontainer / DN</th><th>Trip</th><th>Chamber / Dock</th><th /></tr>
              </thead>
              <tbody>
                {shown.map(p => (
                  <tr key={p.id} className="border-b border-line align-top [&_td]:py-2.5 [&_td]:pr-3">
                    <td className="whitespace-nowrap"><strong className="text-body">{fmtDate(p.plan_date)}</strong><div className="text-mute">{p.slot_time ? fmtEta(p.slot_time) : '-'}</div></td>
                    <td>
                      {MATCH[p.matchStatus].badge}
                      {p.arrival && <div><strong>{p.arrival.vehicle_no}</strong> <span className="text-mute">{p.arrival.queue_no} · {fmtDate(p.arrival.arrival_date)}</span><div><PlanDiffBadge diff={p.arrivalDayDiff} /></div></div>}
                    </td>
                    <td>{p.vendor_name || '-'}{p.notes && <div className="text-mute">{p.notes}</div>}</td>
                    <td>{DIRECTION_SHORT[p.direction]}<div className="text-mute">{MATERIAL_LABEL[p.material]}</div></td>
                    <td className="font-mono">{p.container_no || '-'}<div className="text-mute">{p.dn_no || '-'}</div></td>
                    <td>{p.trip_no ?? '-'}</td>
                    <td><strong>{p.chamber || '-'}</strong><div className="text-mute">Dock {p.dock_no || '-'}</div></td>
                    <td className="whitespace-nowrap !py-1 text-right">
                      <button type="button" onClick={() => setEditing({ id: p.id, form: formOf(p) })} className="min-h-tap px-3 font-bold underline underline-offset-4">Edit</button>
                      <button type="button" onClick={() => remove(p)} className="min-h-tap px-2 font-bold text-bad-ink underline underline-offset-4">Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DccCard>

      {editing && (
        <PlanEditor title={editing.id ? 'Edit plan' : 'Tambah plan'} form={editing.form} busy={busy}
          onChange={form => setEditing({ ...editing, form })} onSave={save} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function PlanEditor({ title, form, busy, onChange, onSave, onClose }: {
  title: string; form: PlanForm; busy: boolean; onChange: (f: PlanForm) => void; onSave: () => void; onClose: () => void;
}) {
  const set = (k: keyof PlanForm, v: string) => onChange({ ...form, [k]: v });
  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/70 sm:p-4" onClick={onClose} data-dialog>
      <form onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); onSave(); }}
        role="dialog" aria-modal="true" aria-label={title} className="max-h-[92svh] w-full max-w-lg overflow-y-auto border-t-4 border-ink bg-page p-4 text-ink">
        <div className="flex justify-between items-center mb-3 text-title font-extrabold">{title}
          <button type="button" onClick={onClose} aria-label="Tutup" className="-mr-2 grid h-11 w-11 place-items-center hover:bg-soft"><X size={24} aria-hidden /></button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Tanggal plan *"><input type="date" required value={form.plan_date} onChange={e => set('plan_date', e.target.value)} className={INPUT} /></Labeled>
          <Labeled label="Jam slot"><input type="time" value={form.slot_time} onChange={e => set('slot_time', e.target.value)} className={INPUT} /></Labeled>
          <div className="col-span-2"><Labeled label="Vendor"><input value={form.vendor_name} onChange={e => set('vendor_name', e.target.value)} className={INPUT} /></Labeled></div>
          <Labeled label="Kegiatan *">
            <select value={form.direction} onChange={e => set('direction', e.target.value)} className={INPUT}>
              {DIRECTIONS.map(d => <option key={d} value={d}>{DIRECTION_SHORT[d]}</option>)}
            </select>
          </Labeled>
          <Labeled label="Jenis *">
            <select value={form.material} onChange={e => set('material', e.target.value)} className={INPUT}>
              {MATERIALS.map(m => <option key={m} value={m}>{MATERIAL_LABEL[m]}</option>)}
            </select>
          </Labeled>
          <Labeled label="No. Kontainer"><><input value={form.container_no} onChange={e => set('container_no', e.target.value.toUpperCase())} className={`${INPUT} uppercase`} /><ContainerHint value={form.container_no} /></></Labeled>
          <Labeled label="No. DN"><input value={form.dn_no} onChange={e => set('dn_no', e.target.value.toUpperCase())} className={`${INPUT} uppercase`} /></Labeled>
          <Labeled label="Trip ke-"><input value={form.trip_no} inputMode="numeric" placeholder="Kosong = belum tahu" onChange={e => set('trip_no', e.target.value.replace(/\D/g, ''))} className={INPUT} /></Labeled>
          <Labeled label="Chamber WH">
            <select value={form.chamber} onChange={e => set('chamber', e.target.value)} className={INPUT}>
              <option value="">-</option>
              {CHAMBERS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Labeled>
          <Labeled label="No. Loading Dock"><input value={form.dock_no} maxLength={10} onChange={e => set('dock_no', e.target.value)} className={INPUT} /></Labeled>
          <div className="col-span-2"><Labeled label="Catatan"><input value={form.notes} maxLength={300} onChange={e => set('notes', e.target.value)} className={INPUT} /></Labeled></div>
        </div>
        <p className="mt-3 text-note text-mute">Isi minimal No. Kontainer atau No. DN (dipakai untuk mencocokkan kedatangan).</p>
        <button type="submit" disabled={busy} className={`${ACT_PRIMARY} mt-3`}>{busy ? 'Menyimpan...' : 'Simpan plan'}</button>
      </form>
    </div>
  );
}
