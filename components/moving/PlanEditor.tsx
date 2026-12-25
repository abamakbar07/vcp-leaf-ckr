'use client';
// Plan moving (Admin): upload Excel, ubah baris, pratinjau terhadap IB terbaru, lalu terbitkan / simpan sebagai versi baru.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { readNamedSheet, writeWorkbook } from '@/lib/excel';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { DccCard, fmtDate, fmtNum, type Notify } from '@/components/dcc/ui';
import {
  LOCATION_CAPACITY, MOVING_SHEET, MOVING_SN_EXAMPLE, MOVING_TEMPLATE, PLAN_MAX_LINES, draftFromSheet, isSnPlan, lineKey, validateLines,
  type MovingDetail, type MovingDraftLine, type MovingPlanCheck, type MovingPlanSn,
} from '@/lib/moving';

const SHOW = 200;
const CELL = 'min-h-9 w-full rounded border border-gray-300 bg-white px-1.5 text-xs font-semibold';
const EMPTY: MovingDraftLine = { serial_no: '', wave: '1', source_location: '', dest_location: '', sku: '', qty: '' };

export const downloadTemplate = () => writeWorkbook([{ name: MOVING_SHEET, rows: MOVING_TEMPLATE }, { name: 'Contoh per SN', rows: MOVING_SN_EXAMPLE }], 'Template_Moving.xlsx');

export function PlanEditor({ detail, notify, onSaved }: { detail?: MovingDetail; notify: Notify; onSaved: (id: number) => void }) {
  const job = detail?.job;
  const [name, setName] = useState(job?.name ?? '');
  const [rows, setRows] = useState<MovingDraftLine[]>(() => (job?.plan_level === 'SN' ? [] : detail?.lines ?? []).filter(l => !l.removed).map(l => ({
    serial_no: '', wave: String(l.wave), source_location: l.source_location ?? '', dest_location: l.dest_location, sku: l.sku, qty: String(l.qty),
  })));
  const [loading, setLoading] = useState(job?.plan_level === 'SN');
  const [q, setQ] = useState('');
  const [check, setCheck] = useState<MovingPlanCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Plan per SN: baris di layar = satu SN, diambil dari daftar SN versi yang berlaku
  useEffect(() => {
    if (!detail || detail.job.plan_level !== 'SN') return;
    let live = true;
    const lineOf = new Map(detail.lines.map(l => [lineKey(l), l]));
    api<{ sns: MovingPlanSn[] }>(`/api/moving/jobs/${detail.job.id}/plan`).then(r => {
      if (!live) return;
      setRows(r.sns.map(s => {
        const l = lineOf.get(s.line_key)!;
        return { serial_no: s.serial_no, wave: String(l.wave), source_location: l.source_location ?? '', dest_location: l.dest_location, sku: l.sku === 'TANPA SKU' ? '' : l.sku, qty: '1' };
      }));
      setLoading(false);
    }).catch(e => notify((e as Error).message, 'error'));
    return () => { live = false; };
  }, [detail, notify]);

  const bySn = useMemo(() => isSnPlan(rows), [rows]);
  const { lines, errors } = useMemo(() => validateLines(rows), [rows]);
  const errorOf = useMemo(() => new Map(errors.map(e => [e.row - 1, e.error])), [errors]);
  const shown = useMemo(() => {
    const t = q.trim().toUpperCase();
    return rows.map((r, i) => ({ r, i })).filter(({ r, i }) =>
      t === '!' ? errorOf.has(i) : !t || r.serial_no.toUpperCase().includes(t) || r.sku.toUpperCase().includes(t) || r.source_location.toUpperCase().includes(t) || r.dest_location.toUpperCase().includes(t));
  }, [rows, q, errorOf]);

  const change = (next: MovingDraftLine[]) => { setRows(next); setCheck(null); };
  const edit = (i: number, k: keyof MovingDraftLine, v: string) => change(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r)));

  const onFile = async (f: File) => {
    setBusy(true);
    try {
      const { sheet, rows: raw } = await readNamedSheet(f, MOVING_SHEET);
      const draft = draftFromSheet(raw);
      if (draft.length === 0) { notify(`Sheet "${sheet}" tidak punya baris moving. Cek nama kolomnya dengan template.`, 'error'); return; }
      if (draft.length > PLAN_MAX_LINES) { notify(`Maksimal ${fmtNum(PLAN_MAX_LINES)} baris per plan.`, 'error'); return; }
      change(draft);
      setQ('');
      if (!name.trim()) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 120));
      notify(`${fmtNum(draft.length)} baris dibaca dari sheet "${sheet}".`);
    } catch (e) { notify(`File tidak bisa dibaca: ${(e as Error).message}`, 'error'); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const preview = async () => {
    setBusy(true);
    try { setCheck(await api<MovingPlanCheck>('/api/moving/plans/check', { method: 'POST', json: { lines, job_id: job?.id } })); }
    catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const save = async () => {
    setBusy(true);
    try {
      const r = job
        ? await api<{ id: number; version: number }>(`/api/moving/jobs/${job.id}/plan`, { method: 'PUT', json: { name, lines, version: job.version } })
        : await api<{ id: number; version: number }>('/api/moving/plans', { method: 'POST', json: { name, lines } });
      notify(job ? `Plan disimpan sebagai versi ${r.version}.` : 'Plan diterbitkan. Operator sudah bisa scan.');
      onSaved(r.id);
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <DccCard title={job ? 'Ubah plan' : 'Isi plan'} actions={
        <>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="File plan moving" onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void downloadTemplate()} className={BTN_SECONDARY}><Download size={14} aria-hidden /> Template</button>
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={rows.length ? BTN_SECONDARY : BTN_PRIMARY}><Upload size={14} aria-hidden /> {job ? 'Ganti dengan file revisi' : 'Upload Excel'}</button>
          </div>
        </>
      }>
        <label htmlFor="mv-name" className={FIELD_LABEL}>Nama plan</label>
        <input id="mv-name" value={name} onChange={e => setName(e.target.value)} maxLength={120} placeholder="mis. Moving FSUB ke KR04, 22 Des" className={FIELD} />
        <p className="mt-2 text-[11px] text-gray-500">
          Sheet &quot;{MOVING_SHEET}&quot; dibaca otomatis. Wajib: New Location, SKU, Qty (box). Source Location boleh kosong, artinya box boleh dari lokasi mana saja.
          {' '}Untuk plan per SN, isi Serial No di semua baris: cukup Serial No dan New Location, SKU dan lokasi asal diambil dari IB. SN di luar daftar akan memunculkan peringatan saat di-scan.
          {job && ' Scan yang sudah ada tidak hilang, dan tandanya tetap mengikuti versi plan saat box di-scan.'}
        </p>
      </DccCard>

      <DccCard title={`Baris plan${bySn ? ' per SN' : ''} (${fmtNum(rows.length)})`} actions={
        <div className="flex flex-wrap items-center gap-2">
          {rows.length > 0 && <input value={q === '!' ? '' : q} onChange={e => setQ(e.target.value)} placeholder="Cari SN / SKU / lokasi" aria-label="Cari baris" className={`${FIELD} !w-44`} />}
          <button type="button" onClick={() => { change([{ ...EMPTY }, ...rows]); setQ(''); }} className={BTN_SECONDARY}><Plus size={14} aria-hidden /> Tambah baris</button>
        </div>
      }>
        {errors.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            {fmtNum(errors.length)} baris perlu diperbaiki.
            <button type="button" onClick={() => setQ(q === '!' ? '' : '!')} className="underline">{q === '!' ? 'Tampilkan semua' : 'Tampilkan baris itu saja'}</button>
          </div>
        )}
        {loading ? <p className="text-xs text-gray-500">Memuat daftar SN...</p> : rows.length === 0 ? <p className="text-xs text-gray-500">Upload file Excel atau tambah baris satu per satu.</p> : (
          <div className="max-h-[55vh] overflow-auto rounded border border-gray-200">
            <table className="w-full min-w-[920px] text-xs">
              <thead className="sticky top-0 z-10 bg-gray-50"><tr className="text-left text-gray-500">
                <th className="w-10 p-1.5">No</th><th className="w-72 p-1.5">Serial No</th><th className="w-14 p-1.5">Wave</th><th className="p-1.5">Source Location</th><th className="p-1.5">New Location</th><th className="w-28 p-1.5">SKU</th><th className="w-20 p-1.5">Qty (box)</th><th className="w-10" />
              </tr></thead>
              <tbody>
                {shown.slice(0, SHOW).map(({ r, i }) => (
                  <tr key={i} className={`border-t border-gray-100 align-top ${errorOf.has(i) ? 'bg-red-50' : ''}`}>
                    <td className="p-1.5 text-gray-500">{i + 1}</td>
                    <td className="p-1"><input value={r.serial_no} placeholder={bySn ? 'wajib' : 'opsional'} aria-label={`Serial No baris ${i + 1}`} onChange={e => edit(i, 'serial_no', e.target.value.toUpperCase())} className={`${CELL} font-mono`} /></td>
                    <td className="p-1"><input value={r.wave} inputMode="numeric" aria-label={`Wave baris ${i + 1}`} onChange={e => edit(i, 'wave', e.target.value)} className={CELL} /></td>
                    <td className="p-1"><input value={r.source_location} placeholder={bySn ? 'dari IB' : 'mana saja'} aria-label={`Source Location baris ${i + 1}`} onChange={e => edit(i, 'source_location', e.target.value.toUpperCase())} className={`${CELL} font-mono`} /></td>
                    <td className="p-1">
                      <input value={r.dest_location} aria-label={`New Location baris ${i + 1}`} onChange={e => edit(i, 'dest_location', e.target.value.toUpperCase())} className={`${CELL} font-mono`} />
                      {errorOf.has(i) && <div className="mt-0.5 text-[11px] font-semibold text-red-700">{errorOf.get(i)}</div>}
                    </td>
                    <td className="p-1"><input value={r.sku} aria-label={`SKU baris ${i + 1}`} onChange={e => edit(i, 'sku', e.target.value.toUpperCase())} className={`${CELL} font-mono`} /></td>
                    <td className="p-1"><input value={r.qty} inputMode="numeric" aria-label={`Qty baris ${i + 1}`} onChange={e => edit(i, 'qty', e.target.value)} className={CELL} /></td>
                    <td className="p-1"><button type="button" onClick={() => change(rows.filter((_, n) => n !== i))} aria-label={`Hapus baris ${i + 1}`} className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600"><Trash2 size={15} aria-hidden /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {shown.length > SHOW && <p className="mt-1 text-[11px] text-gray-500">Menampilkan {SHOW} dari {fmtNum(shown.length)} baris. Pakai pencarian untuk baris lainnya; semua baris tetap ikut disimpan.</p>}
      </DccCard>

      {rows.length > 0 && (
        <DccCard title="Pratinjau">
          {!check ? (
            <>
              <p className="mb-2 text-xs text-gray-500">Bandingkan plan dengan IB terbaru sebelum {job ? 'disimpan' : 'diterbitkan'}.</p>
              <button type="button" disabled={busy || errors.length > 0} onClick={() => void preview()} className={BTN_PRIMARY}>{busy ? 'Memeriksa...' : 'Periksa plan'}</button>
            </>
          ) : (
            <>
              <CheckSummary c={check} />
              <button type="button" disabled={busy || !name.trim()} onClick={() => void save()} className={`${BTN_PRIMARY} mt-3 min-h-11`}>{busy ? 'Menyimpan...' : job ? `Simpan sebagai versi ${job.version + 1}` : 'Terbitkan plan'}</button>
              {!name.trim() && <p className="mt-1 text-xs font-semibold text-red-700">Isi nama plan dulu.</p>}
            </>
          )}
        </DccCard>
      )}
    </div>
  );
}

function CheckSummary({ c }: { c: MovingPlanCheck }) {
  const clean = !c.unknown_locations.length && !c.qty_diff.length && !c.over_capacity.length && !c.unchecked_locations.length && !c.unknown_serials.length && !c.sn_diff.length;
  return (
    <div className="space-y-3 text-xs">
      <p className="text-sm"><b>{fmtNum(c.lines)}</b> baris, <b>{fmtNum(c.boxes)}</b> box. Dibandingkan dengan IB {fmtDate(c.ib_as_of_date)}.</p>
      {clean && <p className="font-bold text-green-700">Plan cocok dengan IB dan tidak ada lokasi yang lewat {LOCATION_CAPACITY} box.</p>}
      {!clean && <p className="text-gray-500">Peringatan di bawah tidak menghalangi plan untuk disimpan.</p>}
      <Group title={`Isi lokasi tujuan akan lewat ${LOCATION_CAPACITY} box`} items={c.over_capacity.map(o => `${o.location_id}: ${o.fill} sekarang + ${o.incoming} dari plan = ${o.fill + o.incoming} box`)} />
      <Group title="Qty plan beda dari IB" items={c.qty_diff.map(d => `${d.sku} di ${d.source_location ?? 'semua lokasi'}: plan ${d.plan}, IB ${d.ib}`)} />
      <Group title="SN tidak ada di IB terbaru" items={c.unknown_serials} />
      <Group title="SKU atau lokasi asal di file beda dari IB (yang dipakai: IB)" items={c.sn_diff.map(d => `${d.serial_no}: file ${d.plan}, IB ${d.ib}`)} />
      <Group title="Lokasi tidak ada di master atau tidak aktif" items={c.unknown_locations} />
      <Group title="Isi lokasi tidak bisa dicek (gudangnya tidak ada di IB terbaru)" items={c.unchecked_locations} />
    </div>
  );
}

function Group({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <details open={items.length <= 12} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
      <summary className="cursor-pointer font-bold">{title} ({fmtNum(items.length)})</summary>
      <ul className="mt-1 max-h-60 overflow-y-auto font-mono">{items.map(i => <li key={i} className="break-all py-0.5">{i}</li>)}</ul>
    </details>
  );
}
