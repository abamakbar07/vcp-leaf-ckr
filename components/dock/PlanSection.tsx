'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Tab "Planning" (Admin): import Excel / input manual plan kedatangan, status kecocokan plan vs aktual (H-1/H+1),
// dan panel kedatangan yang belum terhubung ke plan (link satu klik).
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CHAMBERS, DIRECTIONS, DIRECTION_SHORT, DOCK_MATCH_WINDOW_DAYS, MATERIALS, MATERIAL_LABEL, PLAN_TEMPLATE, addDays, wibDate,
} from '@/config/dockTimeslot';
import { fmtDate, fmtEta } from '@/config/reportShare';
import { getVal, parseExcelDate, parseExcelTime, readFirstSheet, writeWorkbook } from '@/lib/excel';
import type { ArrivalItem, PlanItem } from '@/lib/dock/types';
import { BTN, INPUT, PlanDiffBadge, StatusBadge, api, timeWib, type Notify } from './ui';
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

const MATCH_LABEL: Record<PlanItem['matchStatus'], [string, string]> = {
  ARRIVED: ['Sudah datang', 'bg-green-100 text-green-800'],
  PENDING: ['Belum datang', 'bg-gray-100 text-gray-700'],
  NO_SHOW: ['Tidak datang', 'bg-red-100 text-red-800'],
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
    <div className="space-y-3">
      {/* Toolbar */}
      <section className="bg-white rounded-lg border border-gray-200 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold">Dari<input type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} className={`${INPUT} w-40`} /></label>
          <label className="text-xs font-bold">Sampai<input type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} className={`${INPUT} w-40`} /></label>
          <button type="button" onClick={load} disabled={loading} className={`${BTN} bg-gray-900 text-white`}>{loading ? '⏳' : '🔄'}</button>
          <div className="flex-1" />
          <button type="button" onClick={() => writeWorkbook([{ name: 'Plan Dock', rows: PLAN_TEMPLATE }], 'template_plan_loading_dock.xlsx')}
            className={`${BTN} border border-gray-300 bg-white`}>⬇️ Template Excel</button>
          <label className={`${BTN} inline-flex items-center bg-green-700 text-white cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            📥 Import Excel
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { importExcel(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <button type="button" onClick={() => setEditing({ id: null, form: emptyForm(today) })} className={`${BTN} bg-indigo-700 text-white`}>➕ Tambah plan</button>
        </div>
        <p className="text-[11px] text-gray-500 mt-2">
          Import memperbarui baris dengan tanggal + no. kontainer + DN + trip yang sama. Kedatangan dicocokkan ke plan dalam rentang ±{DOCK_MATCH_WINDOW_DAYS} hari
          (H-1 / H+1 tetap bisa di-link; tanggal plan & aktual tidak saling menimpa). Plan yang lewat {DOCK_MATCH_WINDOW_DAYS} hari tanpa kedatangan ditandai &quot;Tidak datang&quot;.
        </p>
      </section>

      {/* Kedatangan belum terhubung */}
      {unlinked.length > 0 && (
        <section className="bg-orange-50 rounded-lg border border-orange-200 p-3">
          <h3 className="text-sm font-extrabold text-orange-900 mb-2">Kedatangan belum terhubung ke plan ({unlinked.length})</h3>
          <ul className="space-y-2">
            {unlinked.map(a => (
              <li key={a.id} className="bg-white rounded-md border border-orange-200 p-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <strong className="text-sm">{a.vehicle_no}</strong>
                  <span className="text-gray-500">{a.queue_no} · {fmtDate(a.arrival_date)} {timeWib(a.registered_at)}</span>
                  <StatusBadge status={a.status} />
                  <span>{DIRECTION_SHORT[a.direction]} · {MATERIAL_LABEL[a.material]} · {a.vendor_name}</span>
                  <span className="text-gray-500">Kont {a.container_no || '-'} · DN {a.dn_no || '-'}</span>
                </div>
                {a.suggestions.length === 0 ? <div className="text-gray-500">Belum ada plan yang mirip dalam ±{DOCK_MATCH_WINDOW_DAYS} hari. Lengkapi no. kontainer / DN, atau cari dari detail kedatangan.</div> : (
                  <div className="flex flex-wrap gap-1">
                    {a.suggestions.slice(0, 3).map(s => (
                      <button key={s.plan.id} type="button" disabled={busy} onClick={() => linkArrival(a.id, s.plan.id)}
                        className="text-left px-2 py-1 rounded border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50">
                        <span className="font-bold">Link → {fmtDate(s.plan.plan_date)}</span> <PlanDiffBadge diff={s.dayDiff} />
                        <span className="block text-[10px] text-gray-600">{s.plan.container_no || s.plan.dn_no} · {s.plan.chamber || '-'} Dock {s.plan.dock_no || '-'} · {s.reasons.filter(r => !r.startsWith('Plan H')).join(', ') || 'mirip'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Daftar plan */}
      <section className="bg-white rounded-lg border border-gray-200 p-3">
        <div className="flex flex-wrap gap-1 mb-2">
          {(['ALL', 'ARRIVED', 'PENDING', 'NO_SHOW'] as const).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)}
              className={`px-2 min-h-8 rounded text-[11px] font-bold border ${filter === f ? 'bg-gray-900 text-white border-gray-900' : 'bg-white border-gray-300'}`}>
              {f === 'ALL' ? `Semua (${plans.length})` : `${MATCH_LABEL[f][0]} (${count(f)})`}
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-900 text-white">
              <tr>
                <th className="p-2 text-left">Tgl / Jam</th><th className="p-2 text-left">Vendor</th><th className="p-2 text-left">Kegiatan</th>
                <th className="p-2 text-left">Kontainer / DN</th><th className="p-2 text-center">Trip</th><th className="p-2 text-left">Chamber / Dock</th>
                <th className="p-2 text-left">Aktual</th><th className="p-2 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={8} className="p-4 text-center text-gray-500">{loading ? 'Memuat...' : 'Belum ada plan di rentang ini.'}</td></tr>}
              {shown.map(p => (
                <tr key={p.id} className="border-b align-top">
                  <td className="p-2 whitespace-nowrap"><strong>{fmtDate(p.plan_date)}</strong><div className="text-gray-500">{p.slot_time ? fmtEta(p.slot_time) : '-'}</div></td>
                  <td className="p-2">{p.vendor_name || '-'}{p.notes && <div className="text-gray-500">{p.notes}</div>}</td>
                  <td className="p-2">{DIRECTION_SHORT[p.direction]}<div className="text-gray-500">{MATERIAL_LABEL[p.material]}</div></td>
                  <td className="p-2 font-mono">{p.container_no || '-'}<div className="text-gray-500">{p.dn_no || '-'}</div></td>
                  <td className="p-2 text-center">{p.trip_no ?? '-'}</td>
                  <td className="p-2 font-bold">{p.chamber || '-'}<div className="text-gray-500 font-normal">Dock {p.dock_no || '-'}</div></td>
                  <td className="p-2">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${MATCH_LABEL[p.matchStatus][1]}`}>{MATCH_LABEL[p.matchStatus][0]}</span>
                    {p.arrival && (
                      <div className="mt-1">
                        <strong>{p.arrival.vehicle_no}</strong> <span className="text-gray-500">{p.arrival.queue_no}</span>
                        <div className="flex flex-wrap items-center gap-1">{fmtDate(p.arrival.arrival_date)} <PlanDiffBadge diff={p.arrivalDayDiff} /></div>
                      </div>
                    )}
                  </td>
                  <td className="p-2 text-center whitespace-nowrap">
                    <button type="button" onClick={() => setEditing({ id: p.id, form: formOf(p) })} className="underline font-bold mr-2">Edit</button>
                    <button type="button" onClick={() => remove(p)} className="underline font-bold text-red-700">Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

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
  const F = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <label className="block"><span className="block text-[11px] font-bold text-gray-600 mb-0.5">{label}</span>{children}</label>
  );
  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/70 sm:p-4" onClick={onClose}>
      <form onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); onSave(); }}
        className="bg-white w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-xl border-t-4 border-indigo-500 p-4">
        <div className="flex justify-between items-center mb-3 font-extrabold">{title}
          <button type="button" onClick={onClose} className="min-h-9 px-3 rounded-md border border-gray-300 text-sm font-bold">X</button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {F({ label: 'Tanggal plan *', children: <input type="date" required value={form.plan_date} onChange={e => set('plan_date', e.target.value)} className={INPUT} /> })}
          {F({ label: 'Jam slot', children: <input type="time" value={form.slot_time} onChange={e => set('slot_time', e.target.value)} className={INPUT} /> })}
          <div className="col-span-2">{F({ label: 'Vendor', children: <input value={form.vendor_name} onChange={e => set('vendor_name', e.target.value)} className={INPUT} /> })}</div>
          {F({ label: 'Kegiatan *', children: (
            <select value={form.direction} onChange={e => set('direction', e.target.value)} className={INPUT}>
              {DIRECTIONS.map(d => <option key={d} value={d}>{DIRECTION_SHORT[d]}</option>)}
            </select>
          ) })}
          {F({ label: 'Jenis *', children: (
            <select value={form.material} onChange={e => set('material', e.target.value)} className={INPUT}>
              {MATERIALS.map(m => <option key={m} value={m}>{MATERIAL_LABEL[m]}</option>)}
            </select>
          ) })}
          {F({ label: 'No. Kontainer', children: <><input value={form.container_no} onChange={e => set('container_no', e.target.value.toUpperCase())} className={`${INPUT} uppercase`} /><ContainerHint value={form.container_no} /></> })}
          {F({ label: 'No. DN', children: <input value={form.dn_no} onChange={e => set('dn_no', e.target.value.toUpperCase())} className={`${INPUT} uppercase`} /> })}
          {F({ label: 'Trip ke-', children: <input value={form.trip_no} inputMode="numeric" placeholder="Kosong = belum tahu" onChange={e => set('trip_no', e.target.value.replace(/\D/g, ''))} className={INPUT} /> })}
          {F({ label: 'Chamber WH', children: (
            <select value={form.chamber} onChange={e => set('chamber', e.target.value)} className={INPUT}>
              <option value="">-</option>
              {CHAMBERS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          ) })}
          {F({ label: 'No. Loading Dock', children: <input value={form.dock_no} maxLength={10} onChange={e => set('dock_no', e.target.value)} className={INPUT} /> })}
          <div className="col-span-2">{F({ label: 'Catatan', children: <input value={form.notes} maxLength={300} onChange={e => set('notes', e.target.value)} className={INPUT} /> })}</div>
        </div>
        <p className="text-[11px] text-gray-500 mt-2">Isi minimal No. Kontainer atau No. DN (dipakai untuk mencocokkan kedatangan).</p>
        <button type="submit" disabled={busy} className={`${BTN} w-full mt-3 min-h-11 bg-indigo-700 text-white`}>{busy ? '⏳ Menyimpan...' : '💾 Simpan plan'}</button>
      </form>
    </div>
  );
}
