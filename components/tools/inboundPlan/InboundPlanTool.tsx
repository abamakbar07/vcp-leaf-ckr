'use client';
// Tool Planning Inbound (Admin): baca banyak email planning customer (.msg) sekaligus -> rencana kedatangan per kontainer/rit.
// Simpan langsung ke Plan Loading Dock & dokumen Inbound, atau unduh Excel sesuai template import yang sudah ada.
// Semua email dibaca di browser; yang dikirim ke server hanya hasil olahannya saat tombol simpan ditekan.

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { CheckCell, CheckLabel, DropZone, Flag, LINK_BTN, ROW, Section, TABLE, TABLE_BOX, THEAD } from '@/components/admin/ui';
import Modal from '@/components/scanner/Modal';
import { ACT_PRIMARY, ACT_SECONDARY, BTN_PRIMARY, BTN_SECONDARY, FIELD } from '@/components/ui/styles';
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
  const [inboundPreview, setInboundPreview] = useState<{ docs: ReturnType<typeof toInboundDoc>[]; rows: InboundPreview[] } | null>(null);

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
    <div className="space-y-5">
      {toast}

      <div>
        <DropZone accept=".msg" multiple onFiles={readFiles} disabled={!!reading}
          label={reading ? `Membaca email ${reading.done}/${reading.total}...` : 'Pilih email planning (.msg)'}
          hint="Order Material (blok kontainer HMS) dan Order Clove/Gagang. Boleh banyak sekaligus, atau seret filenya ke sini." />
        <p className="mt-2 text-note text-mute">Hanya isi email terbaru yang dibaca (riwayat reply diabaikan). Email revisi menggantikan versi sebelumnya untuk kiriman yang sama.</p>
      </div>

      {emails.length > 0 && (
        <div className="flex flex-wrap items-start gap-x-4 border-t border-line">
          <details className="min-w-0 flex-1 basis-72" open={emails.some(e => e.error)}>
            <summary className="min-h-tap cursor-pointer content-center text-note font-bold text-ink">
              {emails.length} email · {emails.filter(e => e.error).length > 0 && <span className="text-bad-ink">{emails.filter(e => e.error).length} gagal · </span>}
              {shipments.length} kiriman
            </summary>
            <div className={`${TABLE_BOX} max-h-72`}>
              <table className={TABLE}>
                <thead className={THEAD}><tr><th>File</th><th>Status</th><th>Format</th><th>Dikirim</th><th>Kiriman</th></tr></thead>
                <tbody>
                  {[...emails].sort((a, b) => b.sent.localeCompare(a.sent)).map(e => (
                    <tr key={e.id} className={ROW}>
                      <td className="font-semibold">{e.name}</td>
                      <td>{e.error ? <Flag tone="error">{e.error}</Flag> : <Flag tone="success">Terbaca</Flag>}</td>
                      <td>{e.source ? SOURCE_LABEL[e.source] : '-'}</td>
                      <td>{fmtSent(e.sent)}</td>
                      <td className="tabular-nums">{e.shipments.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <button type="button" className={LINK_BTN} disabled={!!reading || !!busy}
            onClick={() => { setEmails([]); setExcluded({}); setInboundPreview(null); }}>Kosongkan</button>
        </div>
      )}

      {dests.length > 0 && (
        <Section title="Gudang tujuan ke chamber" className="!pb-2" note="Kode tujuan dari email (mis. KR04) ke chamber Loading Dock dan WHID dokumen Inbound. Tersimpan di browser ini.">
          <div className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
            {dests.map(d => (
              <div key={d} className="flex items-center gap-2">
                <span className="w-16 shrink-0 break-words text-note font-extrabold text-ink sm:w-24">{d}</span>
                <select aria-label={`Chamber untuk ${d}`} className={`${FIELD} min-w-0 flex-1`} value={effMap[d]?.chamber || ''} onChange={e => setDest(d, { chamber: e.target.value, ...(effMap[d]?.wh ? {} : { wh: e.target.value.replace(/^PMID.*/, 'PMID') }) })}>
                  <option value="">Chamber…</option>
                  {CHAMBERS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <input aria-label={`WHID untuk ${d}`} className={`${FIELD} !w-24 sm:!w-32`} placeholder="WHID" value={effMap[d]?.wh || ''} onChange={e => setDest(d, { wh: e.target.value.toUpperCase().replace(/\s+/g, '') })} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {shipments.length > 0 && (
        <div className="z-20 border-t-[3px] border-b border-t-ink border-b-line bg-page py-3 lg:sticky lg:top-[var(--app-header-h)]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <p className="text-lead font-extrabold text-ink">{selected.length} kiriman dipilih · {nf(totalCase)} case</p>
            <CheckLabel checked={hidePast} onChange={setHidePast}>Sembunyikan plan yang sudah lewat</CheckLabel>
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" className={`${BTN_PRIMARY} max-sm:w-full`} disabled={!!busy || selected.length === 0} onClick={saveDock}>
              {busy === 'dock' ? 'Menyimpan...' : 'Simpan ke Plan Dock'}
            </button>
            <button type="button" className={`${BTN_SECONDARY} max-sm:w-full`} disabled={!!busy || selected.length === 0} onClick={checkInbound}>
              {busy === 'inbound' ? 'Memeriksa...' : 'Simpan ke Inbound'}
            </button>
            <span className="flex flex-wrap gap-2 lg:ml-auto">
              <button type="button" className={BTN_SECONDARY} disabled={selected.length === 0} onClick={() => download('dock')}><Download size={16} aria-hidden /> Excel Plan Dock</button>
              <button type="button" className={BTN_SECONDARY} disabled={selected.length === 0} onClick={() => download('inbound')}><Download size={16} aria-hidden /> Excel Inbound</button>
              <button type="button" className={BTN_SECONDARY} disabled={selected.length === 0} onClick={() => download('recap')}><Download size={16} aria-hidden /> Rekap</button>
            </span>
          </div>
        </div>
      )}

      {shipments.length > 0 && visible.length === 0 && (
        <p className="py-4 text-center text-note text-mute">Semua plan sudah lewat. Hilangkan centang &quot;Sembunyikan plan yang sudah lewat&quot; untuk melihat.</p>
      )}

      {byDate.map(([date, list]) => {
        const allOn = list.every(s => !excluded[s.key]);
        return (
          <section key={date}>
            <div className="flex flex-wrap items-center gap-x-4">
              <CheckLabel checked={allOn} onChange={on => toggleDate(list, on)}>
                <span className="text-lead font-extrabold text-ink">Tiba {dayLabel(date)}{date === today && ' (hari ini)'}</span>
              </CheckLabel>
              <span className="text-note text-mute">{list.length} kiriman · {nf(list.reduce((t, s) => t + shipmentTotal(s), 0))} case</span>
            </div>
            <div className={TABLE_BOX}>
              <table className={TABLE}>
                <thead className={THEAD}>
                  <tr>
                    <th className="w-11"><span className="sr-only">Pilih</span></th><th>Kontainer / Nopol</th><th>Sumber</th><th>DN</th><th className="!text-right">Case</th>
                    <th>LOT</th><th>Tujuan</th><th>Muat</th><th>Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map(s => (
                    <Fragment key={s.key}>
                      <tr className={`${ROW} ${excluded[s.key] ? '[&>td:not(:first-child)]:line-through' : ''}`}>
                        <td className="!p-0"><CheckCell label={`Pilih ${s.container || s.nopol || s.dn || s.key}`} checked={!excluded[s.key]} onChange={on => setExcluded(p => ({ ...p, [s.key]: !on }))} /></td>
                        <td className="font-mono font-bold text-ink">{s.container || s.nopol || '-'}</td>
                        <td>
                          <span className="font-bold">{s.source === 'CLOVE' ? s.grade : s.grade || 'HMS'}</span> #{s.seq ?? '-'}
                          {s.versions > 1 && <span className="text-mute" title={`Terakhir dari ${s.emailName}`}> · {s.versions} versi</span>}
                        </td>
                        <td className="font-mono">{s.dn || <span className="font-sans"><Flag tone="warning">belum ada</Flag></span>}</td>
                        <td className="text-right font-bold tabular-nums">{nf(shipmentTotal(s))}</td>
                        <td className="!py-0">
                          <button type="button" aria-expanded={!!open[s.key]} className={`${LINK_BTN} lg:min-h-9`} onClick={() => setOpen(o => ({ ...o, [s.key]: !o[s.key] }))}>{s.lots.length} LOT</button>
                        </td>
                        <td>{s.dest}{effMap[s.dest]?.chamber ? ` → ${effMap[s.dest].chamber}` : ''}</td>
                        <td>{s.loadDate ? s.loadDate.slice(5).split('-').reverse().join('/') : '-'}{s.jamMuat ? ` ${s.jamMuat}` : ''}{s.shift ? ` · ${s.shift}` : ''}</td>
                        <td>
                          <div className="flex flex-wrap gap-x-3 text-mute">
                            {s.warnings.filter(w => w !== 'DN belum ada').map(w => <Flag key={w} tone="warning">{w}</Flag>)}
                            {s.vendor && <span>{s.vendor}</span>}
                            {s.notes && <span>{s.notes}</span>}
                          </div>
                        </td>
                      </tr>
                      {open[s.key] && (
                        <tr className="bg-soft">
                          <td colSpan={9} className="!p-0">
                            <table className="sticky left-0 w-auto sm:ml-11">
                              <thead><tr className="text-mute"><th className="!py-1">LOT</th><th className="!py-1 !text-right">Qty</th><th className="!py-1">Gd asal</th><th className="!py-1">Tuj</th><th className="!py-1">Batch</th><th className="!py-1">Fumigasi</th></tr></thead>
                              <tbody>
                                {s.lots.map((l, i) => (
                                  <tr key={i}><td className="!py-1 font-mono font-bold">{l.lot}</td><td className="!py-1 text-right tabular-nums">{nf(l.qty)}</td><td className="!py-1">{l.gd}</td><td className="!py-1">{l.tuj}</td><td className="!py-1">{l.batch}</td><td className="!py-1">{l.fumigasi}</td></tr>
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
          </section>
        );
      })}

      {inboundPreview && (
        <Modal wide title={`Simpan ${inboundPreview.rows.length} dokumen Inbound?`} onClose={busy ? undefined : () => setInboundPreview(null)}>
          <p className="mb-3 text-note text-ink">
            <strong>{inboundPreview.rows.filter(r => r.status === 'BARU').length} baru, {inboundPreview.rows.filter(r => r.status === 'REVISI').length} revisi.</strong>{' '}
            <span className="text-mute">Dokumen yang sudah ada diperbarui daftar SKU-nya; hasil scan tetap.</span>
          </p>
          <div className={`${TABLE_BOX} max-h-[50vh]`}>
            <table className={TABLE}>
              <thead className={THEAD}><tr><th>Status</th><th>Container</th><th>DN</th><th>Rit</th><th>WH</th><th>Tanggal</th><th className="!text-right">SKU</th><th className="!text-right">Box</th></tr></thead>
              <tbody>
                {inboundPreview.rows.map((r, i) => (
                  <tr key={i} className={`${ROW} align-top`}>
                    <td>
                      <span className="font-bold">{r.status === 'BARU' ? 'Baru' : 'Revisi'}</span>
                      {r.closed && <span className="block"><Flag tone="error">CLOSED</Flag></span>}
                      {r.scanned_boxes > 0 && <span className="block text-mute">{nf(r.scanned_boxes)} sudah discan</span>}
                    </td>
                    <td className="font-mono">{r.container_no}</td><td className="font-mono">{r.dn_no}</td>
                    <td>{r.trip_no}</td><td>{r.wh_id}</td><td>{r.doc_date}</td><td className="text-right tabular-nums">{r.skus}</td><td className="text-right tabular-nums">{nf(r.boxes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2.5">
            <button type="button" className={ACT_SECONDARY} disabled={!!busy} onClick={() => setInboundPreview(null)}>Batal</button>
            <button type="button" className={ACT_PRIMARY} disabled={!!busy} onClick={saveInbound}>{busy ? 'Menyimpan...' : 'Simpan'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
