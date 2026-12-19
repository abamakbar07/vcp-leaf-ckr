'use client';
// Tab Kelola (Admin): siklus DCC, rencana harian, master lokasi (import + Aktif/Tidak aktif + ikut DCC), export detail scan.
import { useMemo, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { getVal, readFirstSheet, writeWorkbook } from '@/lib/excel';
import { DCC_RESULT_LABEL, reconcileLabel, remarkSuggestion, type DccExportRow, type DccOverview, type DccResult } from '@/lib/dcc';
import { sortLayouts } from '@/config/dccLayouts';
import { ConfirmDialog, DccCard, fmtDate, fmtDateTime, fmtNum, type Notify } from './ui';

const BTN = 'inline-flex min-h-10 items-center justify-center gap-1 rounded-lg px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY = `${BTN} bg-blue-600 text-white hover:bg-blue-700`;
const SECONDARY = `${BTN} border border-gray-300 bg-white text-gray-800 hover:bg-gray-100`;
const FIELD = 'min-h-10 rounded-md border border-gray-300 bg-white px-2.5 text-sm font-semibold';

const monthName = () => new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });

export function ManageTab({ data, notify, onChanged }: { data: DccOverview; notify: Notify; onChanged: () => void }) {
  return (
    <div className="space-y-3">
      <CycleSection data={data} notify={notify} onChanged={onChanged} />
      <PlanSection data={data} notify={notify} onChanged={onChanged} />
      <ExportSection data={data} notify={notify} />
      <MasterSection data={data} notify={notify} onChanged={onChanged} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function CycleSection({ data, notify, onChanged }: { data: DccOverview; notify: Notify; onChanged: () => void }) {
  const groups = useMemo(() => [...new Set(data.locations.filter(l => l.active && l.included).map(l => l.zone_group))].sort(), [data.locations]);
  const busyGroups = useMemo(() => new Set(data.cycles.filter(c => c.status === 'OPEN').flatMap(c => c.zone_groups)), [data.cycles]);
  const [name, setName] = useState(`DCC ${monthName()}`);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState<number | null>(null);

  const create = async () => {
    setBusy(true);
    try {
      await api('/api/dcc/cycles', { method: 'POST', json: { name, zone_groups: sel } });
      notify('Siklus DCC dibuat.', 'success');
      setSel([]);
      onChanged();
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const close = async () => {
    if (closing === null) return;
    setBusy(true);
    try {
      await api(`/api/dcc/cycles/${closing}/close`, { method: 'POST' });
      notify('Siklus ditutup.', 'success');
      onChanged();
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); setClosing(null); }
  };

  const closingCycle = data.cycles.find(c => c.id === closing);
  const remaining = closingCycle && data.cycle?.id === closingCycle.id ? data.locations.filter(l => l.in_cycle && l.status !== 'SELESAI').length : null;

  return (
    <DccCard title="Siklus DCC">
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-bold text-gray-500">Buat siklus baru</div>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} aria-label="Nama siklus" className={`${FIELD} w-full`} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {groups.length === 0 && <span className="text-xs text-gray-500">Import master lokasi dulu.</span>}
            {groups.map(g => {
              const used = busyGroups.has(g);
              const on = sel.includes(g);
              return (
                <button key={g} type="button" disabled={used} aria-pressed={on} onClick={() => setSel(s => on ? s.filter(x => x !== g) : [...s, g])}
                  title={used ? 'Masih ada di siklus berjalan' : undefined}
                  className={`min-h-10 rounded-lg border px-3 text-xs font-bold disabled:opacity-40 ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'}`}>
                  {g} <span className="font-normal">({data.locations.filter(l => l.zone_group === g && l.active && l.included).length})</span>
                </button>
              );
            })}
          </div>
          <button type="button" disabled={busy || !name.trim() || sel.length === 0} onClick={create} className={`${PRIMARY} mt-2`}>Buat siklus</button>
          <p className="mt-1 text-[11px] text-gray-500">Semua lokasi Aktif yang ikut DCC di gudang terpilih masuk siklus dengan status Belum.</p>
        </div>
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500"><th className="py-1">Siklus</th><th>Gudang</th><th>Mulai</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.cycles.map(c => (
                <tr key={c.id} className="border-t border-gray-100">
                  <td className="py-1.5 font-semibold">{c.name}</td>
                  <td>{c.zone_groups.join(', ')}</td>
                  <td>{fmtDateTime(c.started_at)}</td>
                  <td>{c.status === 'OPEN' ? <span className="font-bold text-blue-700">Berjalan</span> : `Ditutup ${fmtDate(c.closed_at)}`}</td>
                  <td className="text-right">{c.status === 'OPEN' && <button type="button" onClick={() => setClosing(c.id)} className={SECONDARY}>Tutup</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <ConfirmDialog open={closing !== null} title={`Tutup siklus ${closingCycle?.name ?? ''}?`} confirmLabel="Tutup siklus" danger busy={busy}
        body={remaining ? `${fmtNum(remaining)} lokasi belum selesai. Hitungan yang masih terbuka akan dibatalkan.` : 'Hitungan yang masih terbuka akan dibatalkan.'}
        onConfirm={close} onClose={() => setClosing(null)} />
    </DccCard>
  );
}

// ---------------------------------------------------------------------------------------------

function PlanSection({ data, notify, onChanged }: { data: DccOverview; notify: Notify; onChanged: () => void }) {
  const [date, setDate] = useState(data.today);
  const [layout, setLayout] = useState('');
  const [aisle, setAisle] = useState('');
  const [busy, setBusy] = useState(false);
  const cycle = data.cycle?.status === 'OPEN' ? data.cycle : null;
  const inCycle = data.locations.filter(l => l.in_cycle && l.active);
  const layouts = sortLayouts(inCycle.map(l => l.layout));
  const targets = inCycle.filter(l => l.status !== 'SELESAI' && (!layout || l.layout === layout) && (!aisle || l.location_id.includes(aisle.trim().toUpperCase())));
  const planned = inCycle.filter(l => l.planned_date === date);

  const save = async (ids: string[], planned_date: string | null) => {
    if (!cycle || ids.length === 0) return;
    setBusy(true);
    try {
      const r = await api<{ updated: number }>(`/api/dcc/cycles/${cycle.id}/plan`, { method: 'PATCH', json: { location_ids: ids, planned_date } });
      notify(planned_date ? `${r.updated} lokasi direncanakan ${fmtDate(planned_date)}.` : `Rencana ${r.updated} lokasi dihapus.`, 'success');
      onChanged();
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  return (
    <DccCard title="Rencana harian (opsional)">
      {!cycle ? <p className="text-xs text-gray-500">Tidak ada siklus berjalan.</p> : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-bold text-gray-500">Tanggal<input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${FIELD} mt-1 block`} /></label>
            <label className="text-xs font-bold text-gray-500">Denah
              <select value={layout} onChange={e => setLayout(e.target.value)} className={`${FIELD} mt-1 block`}>
                <option value="">Semua</option>{layouts.map(k => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-gray-500">Bagian kode lokasi<input value={aisle} onChange={e => setAisle(e.target.value)} placeholder="mis. HMS-A0" className={`${FIELD} mt-1 block w-36`} /></label>
            <button type="button" disabled={busy || !date || targets.length === 0} onClick={() => save(targets.map(l => l.location_id), date)} className={PRIMARY}>
              Rencanakan {fmtNum(targets.length)} lokasi
            </button>
            <button type="button" disabled={busy || planned.length === 0} onClick={() => save(planned.map(l => l.location_id), null)} className={SECONDARY}>
              Hapus rencana tanggal ini ({planned.length})
            </button>
          </div>
          <p className="mt-1 text-[11px] text-gray-500">Hanya lokasi yang belum Selesai. Checker tetap boleh menghitung lokasi lain.</p>
        </>
      )}
    </DccCard>
  );
}

// ---------------------------------------------------------------------------------------------

const RESULT_KEYS: DccResult[] = ['MATCH', 'BEDA_LOKASI', 'BEDA_WH', 'TAK_DIKENAL', 'TIDAK_DITEMUKAN'];

function ExportSection({ data, notify }: { data: DccOverview; notify: Notify }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [zone, setZone] = useState('');
  const [loc, setLoc] = useState('');
  const [results, setResults] = useState<DccResult[]>(RESULT_KEYS);
  const [busy, setBusy] = useState(false);
  const groups = data.cycle?.zone_groups ?? [];

  const run = async (format: 'xlsx' | 'csv') => {
    if (!data.cycle) return;
    setBusy(true);
    try {
      const qs = new URLSearchParams({ cycle: String(data.cycle.id) });
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (zone) qs.set('zone', zone);
      if (loc.trim()) qs.set('location', loc.trim());
      if (results.length < RESULT_KEYS.length) qs.set('results', results.join(','));
      const { rows } = await api<{ rows: DccExportRow[] }>(`/api/dcc/export?${qs}`);
      if (rows.length === 0) { notify('Tidak ada data dengan filter ini.', 'warning'); return; }
      const out = rows.map(r => ({
        'Serial No': r.serial_no, 'SKU': r.sku ?? '', 'LOT': r.lotnum ?? '', 'Qty': r.qty ?? '',
        'Lokasi Fisik (Scan)': r.result === 'TIDAK_DITEMUKAN' ? '' : r.count_location_id,
        'Lokasi Dihitung': r.count_location_id, 'Zone Group Dihitung': r.count_zone_group ?? '',
        'Lokasi IB': r.ib_location_id ?? '', 'Zone ID IB': r.ib_zone_id ?? '', 'Zone Group IB': r.ib_zone_group ?? '',
        'Hasil': DCC_RESULT_LABEL[r.result], 'Rekonsiliasi': reconcileLabel(r.reconcile),
        'Remark Suggestion': remarkSuggestion(r.result, r.reconcile),
        'Di Baseline': r.in_baseline ? 'Ya' : 'Tidak', 'Juga Ter-scan di': r.dup_location_id ?? '',
        'Tanggal Hitung': r.work_date, 'Waktu Scan': r.scanned_at ? fmtDateTime(r.scanned_at) : '',
        'Checker': r.scanned_by ?? r.closed_by ?? '', 'IB Baseline': r.ib_as_of_date ?? '',
      }));
      const base = `DCC_detail_${data.cycle.name.replace(/[^\w-]+/g, '_')}_${data.today}`;
      if (format === 'xlsx') {
        await writeWorkbook([{ name: 'Detail Scan', rows: out }], `${base}.xlsx`);
      } else {
        const head = Object.keys(out[0]);
        const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
        const csv = [head.join(','), ...out.map(r => head.map(h => esc((r as Record<string, unknown>)[h])).join(','))].join('\n');
        const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url; a.download = `${base}.csv`; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
      notify(`${fmtNum(rows.length)} baris diexport.`, 'success');
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  return (
    <DccCard title="Export detail scan (untuk penyesuaian di WMS)">
      {!data.cycle ? <p className="text-xs text-gray-500">Belum ada siklus.</p> : (
        <>
          <p className="mb-2 text-[11px] text-gray-500">Satu baris per SN dari hasil hitung terakhir tiap lokasi di siklus <b>{data.cycle.name}</b>. Kolom Lokasi IB vs Lokasi Fisik bisa dipakai sebagai daftar koreksi lokasi.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-bold text-gray-500">Dari<input type="date" value={from} onChange={e => setFrom(e.target.value)} className={`${FIELD} mt-1 block`} /></label>
            <label className="text-xs font-bold text-gray-500">Sampai<input type="date" value={to} onChange={e => setTo(e.target.value)} className={`${FIELD} mt-1 block`} /></label>
            <label className="text-xs font-bold text-gray-500">Gudang
              <select value={zone} onChange={e => setZone(e.target.value)} className={`${FIELD} mt-1 block`}>
                <option value="">Semua</option>{groups.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-gray-500">Lokasi<input value={loc} onChange={e => setLoc(e.target.value)} placeholder="opsional" className={`${FIELD} mt-1 block w-40`} /></label>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {RESULT_KEYS.map(r => {
              const on = results.includes(r);
              return (
                <button key={r} type="button" aria-pressed={on} onClick={() => setResults(s => on ? s.filter(x => x !== r) : [...s, r])}
                  className={`min-h-9 rounded-lg border px-2.5 text-xs font-bold ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-600'}`}>{DCC_RESULT_LABEL[r]}</button>
              );
            })}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy || results.length === 0} onClick={() => run('xlsx')} className={PRIMARY}><Download size={14} aria-hidden /> Excel</button>
            <button type="button" disabled={busy || results.length === 0} onClick={() => run('csv')} className={SECONDARY}><Download size={14} aria-hidden /> CSV</button>
          </div>
        </>
      )}
    </DccCard>
  );
}

// ---------------------------------------------------------------------------------------------

function MasterSection({ data, notify, onChanged }: { data: DccOverview; notify: Notify; onChanged: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [state, setState] = useState<'all' | 'active' | 'inactive' | 'excluded'>('all');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const groups = useMemo(() => [...new Set(data.locations.map(l => l.zone_group))].sort(), [data.locations]);
  const rows = useMemo(() => data.locations.filter(l =>
    (!group || l.zone_group === group) &&
    (!q || l.location_id.includes(q.trim().toUpperCase())) &&
    (state === 'all' || (state === 'active' ? l.active : state === 'inactive' ? !l.active : !l.included)),
  ), [data.locations, group, q, state]);

  const onFile = async (f: File) => {
    setBusy(true);
    try {
      const raw = await readFirstSheet(f);
      const payload = raw.map(r => ({
        warehouse_id: getVal(r, ['Warehouse ID', 'warehouse_id', 'Warehouse']),
        location_id: getVal(r, ['Location ID', 'location_id', 'Location']),
        zone_group: getVal(r, ['Zone Group', 'zone_group']),
        zone_id: getVal(r, ['Zone', 'Zone ID', 'zone_id']),
      })).filter(r => String(r.location_id || '').trim());
      const res = await api<{ added: number; updated: number }>('/api/dcc/locations', { method: 'POST', json: { rows: payload } });
      notify(`Master lokasi: ${res.added} baru (Aktif), ${res.updated} diperbarui.`, 'success');
      onChanged();
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const patch = async (body: Record<string, unknown>, label: string) => {
    if (sel.size === 0) return;
    setBusy(true);
    try {
      const r = await api<{ updated: number }>('/api/dcc/locations', { method: 'PATCH', json: { location_ids: [...sel], ...body } });
      notify(`${r.updated} lokasi ${label}.`, 'success');
      setSel(new Set());
      onChanged();
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const allSel = rows.length > 0 && rows.every(r => sel.has(r.location_id));
  const toggleAll = () => setSel(s => { const n = new Set(s); rows.forEach(r => (allSel ? n.delete(r.location_id) : n.add(r.location_id))); return n; });

  return (
    <DccCard title={`Master lokasi (${fmtNum(data.locations.length)})`} actions={
      <>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={PRIMARY}><Upload size={14} aria-hidden /> Import master location.xlsx</button>
      </>
    }>
      <p className="mb-2 text-[11px] text-gray-500">Kolom file: Warehouse ID, Location ID, Zone Group, Zone. Lokasi baru otomatis Aktif (KR02 dan STAGE default tidak ikut DCC). Lokasi lama hanya diperbarui datanya, statusnya tidak berubah. Lokasi tidak pernah dihapus supaya riwayat tetap ada.</p>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari lokasi" aria-label="Cari lokasi" className={`${FIELD} w-44`} />
        <select value={group} onChange={e => setGroup(e.target.value)} aria-label="Zone group" className={FIELD}>
          <option value="">Semua zone group</option>{groups.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        <select value={state} onChange={e => setState(e.target.value as typeof state)} aria-label="Status" className={FIELD}>
          <option value="all">Semua status</option><option value="active">Aktif</option><option value="inactive">Tidak aktif</option><option value="excluded">Tidak ikut DCC</option>
        </select>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        <span className="self-center text-xs font-bold text-gray-600">{sel.size} dipilih:</span>
        <button type="button" disabled={busy || !sel.size} onClick={() => patch({ active: true }, 'diaktifkan')} className={SECONDARY}>Aktifkan</button>
        <button type="button" disabled={busy || !sel.size} onClick={() => patch({ active: false }, 'dinonaktifkan')} className={SECONDARY}>Nonaktifkan</button>
        <button type="button" disabled={busy || !sel.size} onClick={() => patch({ dcc_included: true }, 'diikutkan DCC')} className={SECONDARY}>Ikut DCC</button>
        <button type="button" disabled={busy || !sel.size} onClick={() => patch({ dcc_included: false }, 'dikeluarkan dari DCC')} className={SECONDARY}>Tidak ikut DCC</button>
      </div>
      <div className="max-h-96 overflow-auto rounded border border-gray-200">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-gray-50"><tr className="text-left text-gray-500">
            <th className="w-10 p-1.5"><input type="checkbox" checked={allSel} onChange={toggleAll} aria-label="Pilih semua" className="h-4 w-4" /></th>
            <th>Lokasi</th><th>Zone group</th><th>Denah</th><th>Status</th><th>DCC</th><th className="pr-2 text-right">Box IB</th>
          </tr></thead>
          <tbody>
            {rows.slice(0, 1000).map(l => (
              <tr key={l.location_id} className="border-t border-gray-100">
                <td className="p-1.5"><input type="checkbox" checked={sel.has(l.location_id)} aria-label={`Pilih ${l.location_id}`} className="h-4 w-4"
                  onChange={() => setSel(s => { const n = new Set(s); if (n.has(l.location_id)) n.delete(l.location_id); else n.add(l.location_id); return n; })} /></td>
                <td className="font-mono">{l.location_id}</td>
                <td>{l.zone_group}</td>
                <td>{l.layout}</td>
                <td>{l.active ? <span className="font-bold text-green-700">Aktif</span> : <span className="font-bold text-gray-500">Tidak aktif</span>}</td>
                <td>{l.included ? 'Ikut' : <span className="text-gray-500">Tidak</span>}</td>
                <td className="pr-2 text-right tabular-nums">{fmtNum(l.ib_boxes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DccCard>
  );
}
