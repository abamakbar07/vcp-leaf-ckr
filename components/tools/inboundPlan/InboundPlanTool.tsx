'use client';
// Tool Planning Inbound (Admin): baca banyak email planning customer (.msg) sekaligus -> rencana kedatangan per kontainer/rit.
// Simpan langsung ke Plan Loading Dock & dokumen Inbound, atau unduh Excel sesuai template import yang sudah ada.
// Semua email dibaca di browser; yang dikirim ke server hanya hasil olahannya saat tombol simpan ditekan.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD } from '@/components/ui/styles';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/lib/apiClient';
import { writeWorkbook } from '@/lib/excel';
import { CHAMBERS } from '@/config/dockTimeslot';
import { refKey } from '@/lib/dock/validate';
import type { PlanItem } from '@/lib/dock/types';
import {
  SOURCE_LABEL, dockPlanExcelRows, inboundExcelRows, mergeEmails, recapExcelRows, shipmentTotal, toDockPlan, toInboundDoc,
  type DestMap, type ParsedPlanEmail, type PlanShipment,
} from '@/lib/tools/inboundPlan';
import { parsePlanMsg } from '@/lib/tools/inboundPlanMsg';

const MAP_KEY = 'inbound_plan_dest_map';
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const p2 = (n: number) => String(n).padStart(2, '0');
const nf = (n: number) => Number(n || 0).toLocaleString('id-ID');

function dayLabel(s: string) {
  const p = s.split('-');
  if (p.length < 3) return s || '(tanpa tanggal)';
  const d = new Date(+p[0], +p[1] - 1, +p[2]);
  return `${DAYS[d.getDay()]}, ${+p[2]} ${MON[+p[1] - 1]} ${p[0]}`;
}
const fmtSent = (iso: string) => {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${d.getDate()} ${MON[d.getMonth()]} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
const badge = (tone: 'amber' | 'green' | 'blue' | 'red' | 'gray') => ({
  amber: 'bg-amber-100 text-amber-800', green: 'bg-green-100 text-green-800', blue: 'bg-blue-100 text-blue-800',
  red: 'bg-red-100 text-red-800', gray: 'bg-gray-100 text-gray-600',
}[tone]) + ' inline-block rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap';

/** Saran awal mapping: kode tujuan yang sama dengan nama chamber */
function suggestDest(dest: string): { chamber: string; wh: string } {
  const d = dest.toUpperCase();
  const ch = (CHAMBERS as readonly string[]).find(c => c === d || c.replace(/-/g, '') === d.replace(/-/g, ''))
    || (d === 'GAGANG' ? 'CLOVE' : '');
  return { chamber: ch, wh: ch ? ch.replace(/^PMID.*/, 'PMID') : '' };
}

interface InboundPreview {
  wh_id: string; container_no: string; dn_no: string; trip_no: number; doc_date: string; skus: number; boxes: number;
  status: 'BARU' | 'REVISI'; scanned_boxes: number; closed: boolean;
}

export default function InboundPlanTool() {
  const { notify, toast } = useToast();
  const [emails, setEmails] = useState<ParsedPlanEmail[]>([]);
  const [destMap, setDestMap] = useState<DestMap>({});
  const [excluded, setExcluded] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState('');
  const [hidePast, setHidePast] = useState(true);
  const [today, setToday] = useState('');
  const [dragging, setDragging] = useState(false);
  const [inboundPreview, setInboundPreview] = useState<{ docs: ReturnType<typeof toInboundDoc>[]; rows: InboundPreview[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Nilai yang hanya ada di browser (localStorage / tanggal hari ini) dibaca setelah mount
  useEffect(() => {
    const d = new Date();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToday(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`);
    try { setDestMap(JSON.parse(localStorage.getItem(MAP_KEY) || '{}') || {}); } catch { /* abaikan */ }
  }, []);

  const shipments = useMemo(() => mergeEmails(emails), [emails]);
  const visible = useMemo(() => shipments.filter(s => !hidePast || !today || !s.eta || s.eta >= today), [shipments, hidePast, today]);
  const selected = useMemo(() => visible.filter(s => !excluded[s.key]), [visible, excluded]);
  const byDate = useMemo(() => {
    const m = new Map<string, PlanShipment[]>();
    visible.forEach(s => m.set(s.eta, [...(m.get(s.eta) || []), s]));
    return Array.from(m.entries());
  }, [visible]);
  const dests = useMemo(() => Array.from(new Set(shipments.map(s => s.dest))).sort(), [shipments]);

  // Kode tujuan baru -> isi saran awal (bisa diubah admin)
  const effMap = useMemo(() => {
    const m: DestMap = { ...destMap };
    dests.forEach(d => { if (!m[d]) m[d] = suggestDest(d); });
    return m;
  }, [destMap, dests]);

  const setDest = (dest: string, patch: Partial<{ chamber: string; wh: string }>) => {
    const next = { ...effMap, [dest]: { ...effMap[dest], ...patch } };
    setDestMap(next);
    try { localStorage.setItem(MAP_KEY, JSON.stringify(next)); } catch { /* abaikan */ }
  };

  const readFiles = async (list: FileList | File[] | null) => {
    const files = Array.from(list || []).filter(f => /\.msg$/i.test(f.name));
    if (files.length === 0) { notify('Pilih file email .msg (simpan email dari Outlook: File > Save As).', 'warning'); return; }
    setReading({ done: 0, total: files.length });
    const parsed: ParsedPlanEmail[] = [];
    for (let i = 0; i < files.length; i++) {
      parsed.push(await parsePlanMsg(files[i]));
      setReading({ done: i + 1, total: files.length });
    }
    // Email yang sama (mis. file disalin ulang) cukup sekali
    const ids = new Set(emails.map(e => e.id));
    const add = parsed.filter(e => { if (ids.has(e.id)) return false; ids.add(e.id); return true; });
    const dup = parsed.length - add.length;
    setEmails(prev => [...prev, ...add]);
    setReading(null);
    const fail = parsed.filter(e => e.error).length;
    notify(`${parsed.length - fail} email terbaca${fail ? `, ${fail} gagal` : ''}${dup ? ` (${dup} duplikat dilewati)` : ''}.`, fail ? 'warning' : 'success');
  };

  const missingMap = (list: PlanShipment[], field: 'chamber' | 'wh') => Array.from(new Set(list.filter(s => !effMap[s.dest]?.[field]).map(s => s.dest)));

  // ---- Simpan ke Plan Loading Dock ----
  const saveDock = async () => {
    const list = selected.filter(s => s.eta && (s.container || s.dn));
    const skipped = selected.length - list.length;
    if (list.length === 0) { notify('Tidak ada kiriman yang punya kontainer/DN untuk disimpan.', 'warning'); return; }
    const noCh = missingMap(list, 'chamber');
    if (noCh.length && !confirm(`Chamber untuk ${noCh.join(', ')} belum diisi. Tetap simpan tanpa chamber?`)) return;
    setBusy('dock');
    try {
      const dates = list.map(s => s.eta).sort();
      const j = await api<{ plans: PlanItem[] }>(`/api/dock/plans?from=${dates[0]}&to=${dates[dates.length - 1]}`);
      const existing = j.plans;
      // Plan yang sudah ada (tanggal sama + kontainer sama, atau DN+trip sama untuk truk) diperbarui, bukan dibuat dobel.
      const updates: { id: number; plan: ReturnType<typeof toDockPlan> }[] = [];
      const inserts: ReturnType<typeof toDockPlan>[] = [];
      list.forEach(s => {
        const p = toDockPlan(s, effMap);
        const hit = existing.find(e => e.plan_date === p.plan_date && (
          (p.container_no && refKey(e.container_no) === refKey(p.container_no))
          || (!p.container_no && p.dn_no && refKey(e.dn_no) === refKey(p.dn_no))
        ));
        if (!hit) { inserts.push(p); return; }
        updates.push({
          id: hit.id,
          plan: {
            ...p,
            slot_time: hit.slot_time ? hit.slot_time.slice(0, 5) : '',
            dock_no: hit.dock_no || '',
            vendor_name: p.vendor_name || hit.vendor_name,
            chamber: p.chamber || hit.chamber || '',
            dn_no: p.dn_no || hit.dn_no,
            trip_no: p.trip_no || (hit.trip_no ? String(hit.trip_no) : ''),
          },
        });
      });
      let saved = 0;
      if (inserts.length) saved += (await api<{ saved: number }>('/api/dock/plans', { method: 'POST', json: { plans: inserts.map((p, i) => ({ ...p, __row: i + 1 })) } })).saved;
      for (const u of updates) await api(`/api/dock/plans/${u.id}`, { method: 'PATCH', json: { plan: u.plan } });
      notify(`✅ Plan Loading Dock: ${saved} baru, ${updates.length} diperbarui${skipped ? `, ${skipped} dilewati (tanpa kontainer & DN)` : ''}.`, 'success');
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(''); }
  };

  // ---- Simpan ke Inbound (cek dulu BARU / REVISI) ----
  const checkInbound = async () => {
    const list = selected.filter(s => s.dn && s.eta && (s.container || s.nopol));
    const noDn = selected.length - list.length;
    if (list.length === 0) { notify('Belum ada kiriman dengan DN untuk dibuat dokumen Inbound.', 'warning'); return; }
    const noWh = missingMap(list, 'wh');
    if (noWh.length) { notify(`Isi WHID Inbound untuk ${noWh.join(', ')} dulu di tabel mapping.`, 'warning'); return; }
    const docs = list.map(s => toInboundDoc(s, effMap));
    setBusy('inbound');
    try {
      const j = await api<{ preview: InboundPreview[] }>('/api/inbound/docs', { method: 'POST', json: { docs, dryRun: true } });
      setInboundPreview({ docs, rows: j.preview });
      if (noDn) notify(`${noDn} kiriman belum punya DN, tidak ikut dibuat dokumen Inbound.`, 'warning');
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(''); }
  };

  const saveInbound = async () => {
    if (!inboundPreview) return;
    setBusy('inbound');
    try {
      const j = await api<{ saved: number; created: number; revised: number }>('/api/inbound/docs', {
        method: 'POST', json: { docs: inboundPreview.docs, source_file: `Planning email (${emails.length} email)` },
      });
      notify(`✅ Dokumen Inbound: ${j.created} baru, ${j.revised} revisi.`, 'success');
      setInboundPreview(null);
    } catch (e) {
      notify(`❌ ${e instanceof Error ? e.message : e}`, 'error');
    } finally { setBusy(''); }
  };

  const stamp = () => (today || 'planning').replace(/-/g, '');
  const download = (kind: 'dock' | 'inbound' | 'recap') => {
    if (selected.length === 0) { notify('Tidak ada kiriman yang dipilih.', 'warning'); return; }
    if (kind === 'dock') writeWorkbook([{ name: 'Plan Dock', rows: dockPlanExcelRows(selected, effMap) }], `plan_loading_dock_${stamp()}.xlsx`);
    if (kind === 'inbound') writeWorkbook([{ name: 'Inbound', rows: inboundExcelRows(selected.filter(s => s.dn), effMap) }], `inbound_plan_${stamp()}.xlsx`);
    if (kind === 'recap') writeWorkbook([{ name: 'Inbound_Plan', rows: recapExcelRows(selected) }], `rekap_planning_inbound_${stamp()}.xlsx`);
  };

  const totalCase = selected.reduce((t, s) => t + shipmentTotal(s), 0);
  const toggleDate = (list: PlanShipment[], on: boolean) => setExcluded(prev => {
    const n = { ...prev };
    list.forEach(s => { n[s.key] = !on; });
    return n;
  });

  return (
    <div className="space-y-4">
      {toast}

      {/* Upload */}
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); readFiles(e.dataTransfer.files); }}
        className={`rounded-xl border-2 border-dashed p-5 text-center ${dragging ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-white'}`}
      >
        <p className="text-sm font-bold text-gray-800">Tarik file email planning (.msg) ke sini, boleh banyak sekaligus</p>
        <p className="mt-1 text-xs text-gray-500">
          Dikenali: Order Material (blok kontainer HMS) dan Order Clove/Gagang. Hanya isi email terbaru yang dibaca (riwayat reply diabaikan).
          Email revisi untuk kiriman yang sama menggantikan versi sebelumnya.
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" className={BTN_PRIMARY} disabled={!!reading} onClick={() => fileRef.current?.click()}>📂 Pilih email</button>
          {emails.length > 0 && (
            <button type="button" className={BTN_SECONDARY} disabled={!!reading || !!busy}
              onClick={() => { setEmails([]); setExcluded({}); setInboundPreview(null); }}>Kosongkan</button>
          )}
        </div>
        <input ref={fileRef} type="file" accept=".msg" multiple className="hidden"
          onChange={e => { readFiles(e.target.files); e.target.value = ''; }} />
        {reading && <p className="mt-2 text-xs font-bold text-blue-700">Membaca email {reading.done}/{reading.total}…</p>}
      </div>

      {emails.length > 0 && (
        <details className="rounded-xl border border-gray-200 bg-white p-3" open={emails.some(e => e.error)}>
          <summary className="cursor-pointer text-sm font-bold text-gray-800">
            {emails.length} email · {emails.filter(e => e.error).length > 0 && <span className="text-red-600">{emails.filter(e => e.error).length} gagal · </span>}
            {shipments.length} kiriman
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-gray-500"><th className="p-1">File</th><th className="p-1">Format</th><th className="p-1">Dikirim</th><th className="p-1">Kiriman</th><th className="p-1">Status</th></tr></thead>
              <tbody>
                {[...emails].sort((a, b) => b.sent.localeCompare(a.sent)).map(e => (
                  <tr key={e.id} className="border-t border-gray-100">
                    <td className="p-1 font-semibold">{e.name}</td>
                    <td className="p-1">{e.source ? SOURCE_LABEL[e.source] : '-'}</td>
                    <td className="p-1 whitespace-nowrap">{fmtSent(e.sent)}</td>
                    <td className="p-1">{e.shipments.length}</td>
                    <td className="p-1">{e.error ? <span className={badge('red')}>{e.error}</span> : <span className={badge('green')}>OK</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {dests.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-3">
          <p className="text-sm font-bold text-gray-800">Mapping gudang tujuan → chamber</p>
          <p className="mb-2 text-xs text-gray-500">Kode Gd tujuan dari email (mis. KR04) dipetakan ke chamber Loading Dock dan WHID dokumen Inbound. Tersimpan di browser ini.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {dests.map(d => (
              <div key={d} className="flex items-center gap-2 rounded-lg bg-gray-50 p-2">
                <span className="w-20 shrink-0 text-xs font-black text-gray-800">{d}</span>
                <select className={FIELD} value={effMap[d]?.chamber || ''} onChange={e => setDest(d, { chamber: e.target.value, ...(effMap[d]?.wh ? {} : { wh: e.target.value.replace(/^PMID.*/, 'PMID') }) })}>
                  <option value="">Chamber…</option>
                  {CHAMBERS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <input className={FIELD} placeholder="WHID" value={effMap[d]?.wh || ''} onChange={e => setDest(d, { wh: e.target.value.toUpperCase().replace(/\s+/g, '') })} />
              </div>
            ))}
          </div>
        </div>
      )}

      {shipments.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white/95 p-3 backdrop-blur">
          <span className="text-sm font-bold text-gray-800">{selected.length} kiriman dipilih · {nf(totalCase)} case</span>
          <label className="flex items-center gap-1 text-xs font-semibold text-gray-600">
            <input type="checkbox" checked={hidePast} onChange={e => setHidePast(e.target.checked)} /> Sembunyikan plan yang sudah lewat
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} disabled={!!busy || selected.length === 0} onClick={saveDock}>
              {busy === 'dock' ? 'Menyimpan…' : '🚛 Simpan ke Plan Dock'}
            </button>
            <button type="button" className={BTN_PRIMARY} disabled={!!busy || selected.length === 0} onClick={checkInbound}>
              {busy === 'inbound' ? 'Memeriksa…' : '📥 Simpan ke Inbound'}
            </button>
            <button type="button" className={BTN_SECONDARY} disabled={selected.length === 0} onClick={() => download('dock')}>⬇️ Excel Plan Dock</button>
            <button type="button" className={BTN_SECONDARY} disabled={selected.length === 0} onClick={() => download('inbound')}>⬇️ Excel Inbound</button>
            <button type="button" className={BTN_SECONDARY} disabled={selected.length === 0} onClick={() => download('recap')}>⬇️ Rekap</button>
          </div>
        </div>
      )}

      {shipments.length > 0 && visible.length === 0 && (
        <p className="rounded-xl bg-gray-50 p-4 text-center text-sm text-gray-500">Semua plan sudah lewat. Hilangkan centang &quot;Sembunyikan plan yang sudah lewat&quot; untuk melihat.</p>
      )}

      {byDate.map(([date, list]) => {
        const allOn = list.every(s => !excluded[s.key]);
        return (
          <div key={date} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2">
              <input type="checkbox" checked={allOn} onChange={e => toggleDate(list, e.target.checked)} />
              <span className="text-sm font-black text-gray-900">Plan tiba {dayLabel(date)}</span>
              {date === today && <span className={badge('blue')}>HARI INI</span>}
              <span className="text-xs text-gray-500">{list.length} kiriman · {nf(list.reduce((t, s) => t + shipmentTotal(s), 0))} case</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-gray-500">
                    <th className="p-2" /><th className="p-2">Sumber</th><th className="p-2">#</th><th className="p-2">Kontainer / Nopol</th><th className="p-2">DN</th>
                    <th className="p-2">Tujuan</th><th className="p-2 text-right">LOT</th><th className="p-2 text-right">Case</th><th className="p-2">Muat</th><th className="p-2">Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(s => (
                    <Fragment key={s.key}>
                      <tr className={`border-t border-gray-100 ${excluded[s.key] ? 'opacity-40' : ''}`}>
                        <td className="p-2"><input type="checkbox" checked={!excluded[s.key]} onChange={e => setExcluded(p => ({ ...p, [s.key]: !e.target.checked }))} /></td>
                        <td className="p-2 whitespace-nowrap">
                          <span className="font-bold">{s.source === 'CLOVE' ? s.grade : s.grade || 'HMS'}</span>
                          {s.versions > 1 && <span className={`${badge('gray')} ml-1`} title={`Terakhir dari ${s.emailName}`}>{s.versions} versi</span>}
                        </td>
                        <td className="p-2 font-bold">{s.seq ?? '-'}</td>
                        <td className="p-2 font-mono font-bold">{s.container || s.nopol || '-'}</td>
                        <td className="p-2 font-mono">{s.dn || <span className={badge('amber')}>belum ada</span>}</td>
                        <td className="p-2 whitespace-nowrap">{s.dest}{effMap[s.dest]?.chamber ? ` → ${effMap[s.dest].chamber}` : ''}</td>
                        <td className="p-2 text-right">
                          <button type="button" className="font-bold text-blue-700 underline" onClick={() => setOpen(o => ({ ...o, [s.key]: !o[s.key] }))}>{s.lots.length}</button>
                        </td>
                        <td className="p-2 text-right font-bold">{nf(shipmentTotal(s))}</td>
                        <td className="p-2 whitespace-nowrap">{s.loadDate ? s.loadDate.slice(5).split('-').reverse().join('/') : '-'}{s.jamMuat ? ` ${s.jamMuat}` : ''}{s.shift ? ` · ${s.shift}` : ''}</td>
                        <td className="p-2">
                          <div className="flex flex-wrap gap-1">
                            {s.warnings.filter(w => w !== 'DN belum ada').map(w => <span key={w} className={badge('amber')}>{w}</span>)}
                            {s.vendor && <span className={badge('gray')}>{s.vendor}</span>}
                            {s.notes && <span className="text-gray-500">{s.notes}</span>}
                          </div>
                        </td>
                      </tr>
                      {open[s.key] && (
                        <tr className="bg-gray-50">
                          <td />
                          <td colSpan={9} className="p-2">
                            <table className="text-xs">
                              <thead><tr className="text-left text-gray-500"><th className="pr-4">LOT</th><th className="pr-4 text-right">Qty</th><th className="pr-4">Gd asal</th><th className="pr-4">Tuj</th><th className="pr-4">Batch</th><th>Fumigasi</th></tr></thead>
                              <tbody>
                                {s.lots.map((l, i) => (
                                  <tr key={i}><td className="pr-4 font-mono font-bold">{l.lot}</td><td className="pr-4 text-right">{nf(l.qty)}</td><td className="pr-4">{l.gd}</td><td className="pr-4">{l.tuj}</td><td className="pr-4">{l.batch}</td><td>{l.fumigasi}</td></tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {inboundPreview && (
        <div className="fixed inset-0 z-[800] flex items-center justify-center bg-black/40 p-3" onClick={() => !busy && setInboundPreview(null)}>
          <div className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-xl bg-white p-4 shadow-2xl" onClick={e => e.stopPropagation()}>
            <p className="text-base font-black text-gray-900">Simpan {inboundPreview.rows.length} dokumen Inbound?</p>
            <p className="mb-3 text-xs text-gray-500">
              {inboundPreview.rows.filter(r => r.status === 'BARU').length} baru, {inboundPreview.rows.filter(r => r.status === 'REVISI').length} revisi
              (dokumen yang sudah ada diperbarui daftar SKU-nya; hasil scan tetap).
            </p>
            <table className="w-full text-xs">
              <thead><tr className="text-left text-gray-500"><th className="p-1">Tanggal</th><th className="p-1">WH</th><th className="p-1">Container</th><th className="p-1">DN</th><th className="p-1">Rit</th><th className="p-1 text-right">SKU</th><th className="p-1 text-right">Box</th><th className="p-1">Status</th></tr></thead>
              <tbody>
                {inboundPreview.rows.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="p-1">{r.doc_date}</td><td className="p-1">{r.wh_id}</td><td className="p-1 font-mono">{r.container_no}</td><td className="p-1 font-mono">{r.dn_no}</td>
                    <td className="p-1">{r.trip_no}</td><td className="p-1 text-right">{r.skus}</td><td className="p-1 text-right">{nf(r.boxes)}</td>
                    <td className="p-1">
                      <span className={badge(r.status === 'BARU' ? 'green' : 'blue')}>{r.status}</span>
                      {r.closed && <span className={`${badge('red')} ml-1`}>CLOSED</span>}
                      {r.scanned_boxes > 0 && <span className="ml-1 text-gray-500">{nf(r.scanned_boxes)} sudah discan</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={BTN_SECONDARY} disabled={!!busy} onClick={() => setInboundPreview(null)}>Batal</button>
              <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={saveInbound}>{busy ? 'Menyimpan…' : 'Simpan'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
