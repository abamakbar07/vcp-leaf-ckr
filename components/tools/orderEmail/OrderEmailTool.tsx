/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { useToast } from '@/components/ui/Toast';
import { writeWorkbook } from '@/lib/excel';
import {
  buildImportRows, buildModel, describeDiff,
  type OrderGroup, type OrderVersion, type RowsDiff,
} from '@/lib/tools/orderEmail';
import { parseMsgFile } from '@/lib/tools/orderEmailMsg';
import { getDirHandle, loadState, saveState, setDirHandle, type OrderEmailState } from '@/lib/tools/orderEmailStore';
import { syncDnLinks, uploadEmailPdfs, type ServerDnCache } from '@/lib/tools/orderDnClient';

const WH_KEY = 'order_email_wh_id';
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const p2 = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const nf = (n: number) => Number(n || 0).toLocaleString('id-ID');

function dayLabel(s: string) {
  const p = s.split('-');
  if (p.length < 3) return s;
  const d = new Date(+p[0], +p[1] - 1, +p[2]);
  return `${DAYS[d.getDay()]}, ${+p[2]} ${MON[+p[1] - 1]} ${p[0]}`;
}
function fmtSent(iso: string) {
  const d = new Date(iso);
  return `${d.getDate()} ${MON[d.getMonth()]} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

const badge = (tone: 'amber' | 'green' | 'blue' | 'red' | 'gray') => ({
  amber: 'bg-amber-100 text-amber-800', green: 'bg-green-100 text-green-800', blue: 'bg-blue-100 text-blue-800',
  red: 'bg-red-100 text-red-800', gray: 'bg-gray-100 text-gray-600',
}[tone]) + ' inline-block rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap';

const EMPTY: OrderEmailState = { emails: {}, acks: {}, seenFiles: {}, dnSynced: {} };

export default function OrderEmailTool() {
  const { notify, toast } = useToast();
  const [state, setState] = useState<OrderEmailState>(EMPTY);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState('');
  const [hidePast, setHidePast] = useState(true);
  const [whId, setWhId] = useState('WH01');
  const [today, setToday] = useState(''); // diisi di browser saja (new Date() tidak boleh dihitung saat prerender)
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState<Record<string, 'isi' | 'riwayat'>>({});
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const stateRef = useRef(state);
  const dnCache = useRef<ServerDnCache>(new Map());
  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => {
    setToday(ymd(new Date()));
    try { setWhId(localStorage.getItem(WH_KEY) || 'WH01'); } catch { /* storage diblokir */ }
    loadState().then(s => { setState(s); setReady(true); }).catch(() => setReady(true));
  }, []);

  const commit = useCallback(async (next: OrderEmailState) => { setState(next); await saveState(next); }, []);

  const model = useMemo(() => buildModel(Object.values(state.emails), state.acks), [state.emails, state.acks]);
  const groups = useMemo(() => model.filter(g => !hidePast || !today || g.sendDate >= today), [model, hidePast, today]);
  const pending = groups.filter(g => g.pending.length > 0);
  const emailCount = Object.keys(state.emails).length;
  const lastSent = Object.values(state.emails).map(e => e.sent).sort().pop();

  // ---------- baca email ----------
  // Email baru: dibaca + PDF DN diupload ke server. Email lama yang PDF-nya belum pernah terupload dibaca ulang sekali.
  // Setelah itu nomor DN per order (PO + ETA) dari versi terbaru disinkron ke server untuk halaman Surat Jalan.
  const ingest = useCallback(async (list: File[]) => {
    const files = list.filter(f => /\.msg$/i.test(f.name));
    if (!files.length) { notify('Tidak ada file .msg', 'warning'); return; }
    const cur = stateRef.current;
    const next: OrderEmailState = { emails: { ...cur.emails }, acks: { ...cur.acks }, seenFiles: { ...cur.seenFiles }, dnSynced: { ...cur.dnSynced } };
    let added = 0, dup = 0, fail = 0;
    const pdf = { uploaded: 0, failed: 0 };
    const touched = new Set<string>();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const sig = `${f.name}|${f.size}|${f.lastModified}`;
      const seenId = next.seenFiles[sig];
      if (seenId && next.dnSynced[seenId]) { dup++; continue; }
      setBusy(`Membaca ${i + 1}/${files.length}: ${f.name}`);
      await new Promise(r => setTimeout(r, 15)); // beri kesempatan UI menggambar
      try {
        const { email: e, pdfFiles } = await parseMsgFile(f);
        if (next.emails[e.id]) dup++;
        else {
          next.emails[e.id] = e; added++;
          e.sheets.forEach(s => touched.add(`${s.category}|${s.sendDate}`));
        }
        next.seenFiles[sig] = e.id;
        if (!next.dnSynced[e.id]) {
          if (pdfFiles.length) setBusy(`Upload PDF DN ${i + 1}/${files.length}: ${f.name}`);
          try {
            const r = await uploadEmailPdfs(next.emails[e.id], pdfFiles, dnCache.current);
            pdf.uploaded += r.uploaded; pdf.failed += r.failed;
            if (!r.failed) next.dnSynced[e.id] = true;
          } catch (err) { console.error('PDF DN', f.name, err); pdf.failed += pdfFiles.length || 1; }
        }
      } catch (err) { console.error(f.name, err); fail++; }
    }
    let linkErr = '';
    if (touched.size) {
      setBusy('Sinkron DN per order ke server...');
      const gs = buildModel(Object.values(next.emails), next.acks).filter(g => touched.has(g.key));
      await syncDnLinks(gs).catch(err => { linkErr = err.message || String(err); });
    }
    setBusy('');
    await commit(next);
    const pdfMsg = pdf.uploaded || pdf.failed ? `, PDF DN: ${pdf.uploaded} terupload${pdf.failed ? `, ${pdf.failed} gagal (ulangi scan)` : ''}` : '';
    const bad = fail > 0 || pdf.failed > 0 || !!linkErr;
    notify(`${added} email baru, ${dup} sudah ada${fail ? `, ${fail} gagal dibaca` : ''}${pdfMsg}${linkErr ? `. ⚠️ Sinkron DN gagal: ${linkErr}` : ''}`, bad ? 'warning' : 'success');
  }, [commit, notify]);

  const syncAllDn = async () => {
    setBusy('Sinkron DN per order ke server...');
    try {
      const n = await syncDnLinks(model);
      notify(`☁ ${n} DN order tersinkron ke server (${model.length} tanggal kirim × kategori)`, 'success');
    } catch (err: any) { notify(`❌ Sinkron DN gagal: ${err.message || err}`, 'error'); }
    finally { setBusy(''); }
  };

  const scanFolder = async () => {
    const w: any = window;
    if (!w.showDirectoryPicker) { notify('Browser belum mendukung scan folder. Pakai Chrome/Edge atau tombol Pilih file .msg', 'warning'); return; }
    let h: any = await getDirHandle();
    try {
      if (h && (await h.requestPermission({ mode: 'read' })) !== 'granted') h = null;
      if (!h) { h = await w.showDirectoryPicker({ id: 'orderemailinbox', mode: 'read' }); await setDirHandle(h); }
    } catch { return; }
    const files: File[] = [];
    for await (const ent of h.values()) if (ent.kind === 'file' && /\.msg$/i.test(ent.name)) files.push(await ent.getFile());
    await ingest(files);
  };

  // ---------- cek / ack ----------
  const ack = (keys: string[]) => commit({ ...state, acks: { ...state.acks, ...Object.fromEntries(keys.map(k => [k, true])) } });
  const ackGroup = (g: OrderGroup) => ack(g.versions.filter(v => !v.empty).map(v => v.ackKey));
  const ackAll = () => {
    if (!confirm('Tandai SEMUA versi (termasuk yang belum dibuka) sebagai sudah dicek?')) return;
    ack(model.flatMap(g => g.versions.map(v => v.ackKey)));
  };
  const clearAll = () => {
    if (!confirm('Hapus semua data yang tersimpan di browser ini? (file .msg aslimu dan PDF DN di server tidak terhapus)')) return;
    commit(EMPTY);
  };

  // ---------- download Excel (format Import Order) ----------
  const download = (gs: OrderGroup[], filename: string) => {
    const wh = whId.trim().toUpperCase() || 'WH01';
    const res = buildImportRows(gs, wh);
    if (!res.importRows.length) { notify('❌ Tidak ada baris order untuk diunduh', 'error'); return; }
    const sheets: { name: string; rows: any[] }[] = [
      { name: 'Import Order', rows: res.importRows },
      { name: 'Detail', rows: res.detailRows },
    ];
    if (res.warnings.length) sheets.push({ name: 'Peringatan', rows: res.warnings.map((w, i) => ({ No: i + 1, Peringatan: w })) });
    writeWorkbook(sheets, filename);
    notify(res.warnings.length
      ? `⬇ ${filename}: ${res.importRows.length} baris. ⚠️ ${res.warnings.length} peringatan, lihat sheet "Peringatan"`
      : `⬇ ${filename}: ${res.importRows.length} baris siap import`, res.warnings.length ? 'warning' : 'success');
  };
  const dlName = (gs: OrderGroup[]) => {
    const dates = Array.from(new Set(gs.map(g => g.sendDate))).sort();
    const cats = Array.from(new Set(gs.map(g => g.category))).join('-');
    const when = dates.length === 1 ? dates[0] : `${dates[0]}_sd_${dates[dates.length - 1]}`;
    return `Order_Import_${cats}_${when}.xlsx`;
  };

  // ---------- drag & drop ----------
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setDragging(false); ingest(Array.from(e.dataTransfer.files)); };

  const byDate = useMemo(() => {
    const m = new Map<string, OrderGroup[]>();
    groups.forEach(g => m.set(g.sendDate, [...(m.get(g.sendDate) || []), g]));
    return Array.from(m.entries());
  }, [groups]);

  return (
    <div onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      {toast}

      {/* ---- bar aksi ---- */}
      <section className={`bg-white rounded-lg shadow-sm border p-4 mb-4 ${dragging ? 'border-blue-500 ring-2 ring-blue-300' : 'border-gray-200'}`}>
        <div className="flex flex-wrap items-end gap-2">
          <button onClick={scanFolder} disabled={!!busy} className={BTN_PRIMARY}>📂 Scan folder inbox</button>
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} className={BTN_SECONDARY}>+ Pilih file .msg</button>
          <input ref={fileRef} type="file" accept=".msg" multiple className="hidden"
            onChange={e => { ingest(Array.from(e.target.files || [])); e.target.value = ''; }} />
          <div className="ml-auto flex flex-wrap items-end gap-2">
            <div>
              <label className={FIELD_LABEL} htmlFor="oe-wh">WH ID untuk Import</label>
              <input id="oe-wh" value={whId} className={`${FIELD} w-28 uppercase`}
                onChange={e => { setWhId(e.target.value); try { localStorage.setItem(WH_KEY, e.target.value); } catch { /* abaikan */ } }} />
            </div>
            <button disabled={!groups.length} onClick={() => download(groups, dlName(groups))} className={BTN_PRIMARY} style={{ background: '#15803d' }}>
              ⬇ Download Excel ({groups.length} order)
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          {busy || (emailCount
            ? `${emailCount} email dimuat · email terakhir ${lastSent ? fmtSent(lastSent) : '-'}`
            : 'Simpan email order (.msg) ke satu folder lalu klik Scan folder inbox, atau drag & drop file .msg ke halaman ini.')}
          {' '}Rekap order disimpan di browser ini. PDF DN dan nomor DN per PO + ETA dikirim ke server supaya bisa dicetak bareng Surat Jalan.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <label className="flex items-center gap-1.5 font-semibold text-gray-700">
            <input type="checkbox" checked={hidePast} onChange={e => setHidePast(e.target.checked)} /> Sembunyikan tanggal kirim yang sudah lewat
          </label>
          <button onClick={syncAllDn} disabled={!emailCount || !!busy} className="font-bold text-blue-700 underline disabled:opacity-40">☁ Sinkron ulang DN ke server</button>
          <button onClick={ackAll} disabled={!emailCount} className="font-bold text-blue-700 underline disabled:opacity-40">Tandai semua sudah dicek</button>
          <button onClick={clearAll} disabled={!emailCount} className="font-bold text-red-700 underline disabled:opacity-40">Hapus data</button>
        </div>
      </section>

      {/* ---- perlu dicek ---- */}
      {emailCount > 0 && (
        <section className={`bg-white rounded-lg shadow-sm border border-gray-200 border-l-4 p-4 mb-4 ${pending.length ? 'border-l-amber-500' : 'border-l-green-600'}`}>
          <h2 className="font-bold text-sm text-gray-900 mb-2">{pending.length ? `Perlu dicek (${pending.length})` : '✓ Semua versi sudah dicek'}</h2>
          <ul className="space-y-1.5">
            {pending.map(g => {
              const v = g.pending[g.pending.length - 1];
              return (
                <li key={g.key}>
                  <a href={`#oe-${g.key.replace(/\W/g, '_')}`} className="flex flex-wrap items-center gap-2 rounded px-1.5 py-1 hover:bg-gray-50">
                    <b>{dayLabel(g.sendDate)}</b> · {g.category}
                    <span className={badge(g.pendingRevision ? 'amber' : 'blue')}>{describeDiff(v.diff).join(' · ')}</span>
                    <span className="text-xs text-gray-500">email {fmtSent(v.sent)}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* ---- per tanggal kirim ---- */}
      {!ready && <div className="p-6 text-center text-gray-400">Memuat...</div>}
      {ready && emailCount > 0 && byDate.length === 0 && (
        <div className="p-6 text-center text-gray-500">Tidak ada order untuk tanggal kirim ke depan. Matikan &quot;Sembunyikan tanggal kirim yang sudah lewat&quot; untuk melihat semua.</div>
      )}
      {byDate.map(([date, gs]) => (
        <section key={date} className="bg-white rounded-lg shadow-sm border border-gray-200 mb-4 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-2.5">
            <h3 className="font-bold text-gray-900">{dayLabel(date)}{date === today && <span className="ml-2 text-xs font-normal text-gray-500">hari ini</span>}</h3>
            {gs.length > 1 && <button onClick={() => download(gs, dlName(gs))} className={`${BTN_SECONDARY} min-h-8`}>⬇ Excel tanggal ini</button>}
          </div>
          <div className="grid md:grid-cols-2 md:divide-x md:divide-gray-200">
            {gs.map(g => (
              <CategoryCard key={g.key} g={g}
                tab={tab[g.key] || 'isi'} onTab={t => setTab(s => ({ ...s, [g.key]: t }))}
                open={open} onToggle={k => setOpen(s => ({ ...s, [k]: !s[k] }))}
                onAck={k => ack([k])} onAckGroup={() => ackGroup(g)}
                onDownload={() => download([g], dlName([g]))} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function CategoryCard({ g, tab, onTab, open, onToggle, onAck, onAckGroup, onDownload }: {
  g: OrderGroup; tab: 'isi' | 'riwayat'; onTab: (t: 'isi' | 'riwayat') => void;
  open: Record<string, boolean>; onToggle: (key: string) => void;
  onAck: (ackKey: string) => void; onAckGroup: () => void; onDownload: () => void;
}) {
  const s = g.stats;
  const dnPct = s.lots ? Math.round((100 * s.dnFilled) / s.lots) : 0;
  const pdfPct = s.dnDistinct ? Math.round((100 * s.pdfHave) / s.dnDistinct) : 0;
  const allOk = !g.pending.length && s.dnFilled === s.lots && !s.pdfMissing.length;

  return (
    <div id={`oe-${g.key.replace(/\W/g, '_')}`} className="p-4 scroll-mt-24 min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <b className="text-base text-gray-900">{g.category}</b>
        <div className="flex flex-wrap gap-1.5">
          {g.pendingRevision ? <span className={badge('amber')}>⚠ Ada revisi belum dicek</span>
            : g.pendingNew ? <span className={badge('blue')}>Order baru belum dicek</span>
              : g.pending.length ? <span className={badge('blue')}>Update DN/netto belum dicek</span> : null}
          {!s.dnFilled ? <span className={badge('gray')}>DN belum dikirim</span>
            : s.dnFilled < s.lots ? <span className={badge('amber')}>DN belum lengkap</span> : null}
          {s.dnDistinct > 0 && s.pdfMissing.length > 0 && <span className={badge('red')}>PDF kurang {s.pdfMissing.length}</span>}
          {allOk && <span className={badge('green')}>✓ Beres</span>}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5 my-2">
        {([['PO', s.po], ['Baris lot', s.lots], ['Qty (CT)', nf(s.qty)], ['Netto (kg)', s.netto ? nf(s.netto) : '–']] as const).map(([l, v]) => (
          <div key={l} className="rounded-lg bg-gray-100 px-2 py-1.5"><div className="text-[11px] text-gray-500">{l}</div><div className="font-bold">{v}</div></div>
        ))}
      </div>
      <Progress label="NO DN terisi" right={`${s.dnFilled}/${s.lots} baris · ${s.dnDistinct} DN`} pct={dnPct} />
      <Progress label="PDF DN diterima" right={`${s.pdfHave}/${s.dnDistinct}`} pct={pdfPct} />
      <div className="my-2 text-xs text-gray-500">Versi terakhir: {fmtSent(g.latest.sent)} · {g.versions.length} email</div>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <button onClick={() => onTab('isi')} className={`${BTN_SECONDARY} min-h-8 ${tab === 'isi' ? '!bg-blue-600 !text-white !border-blue-600' : ''}`}>Isi terbaru</button>
        <button onClick={() => onTab('riwayat')} className={`${BTN_SECONDARY} min-h-8 ${tab === 'riwayat' ? '!bg-blue-600 !text-white !border-blue-600' : ''}`}>Riwayat ({g.versions.length})</button>
        <div className="ml-auto flex gap-1.5">
          {g.pending.length > 0 && <button onClick={onAckGroup} className={`${BTN_SECONDARY} min-h-8`}>Tandai semua dicek</button>}
          <button onClick={onDownload} className={`${BTN_SECONDARY} min-h-8`}>⬇ Excel</button>
        </div>
      </div>

      {tab === 'isi' ? <LatestTable g={g} open={open} onToggle={onToggle} /> : <History g={g} onAck={onAck} />}
    </div>
  );
}

function Progress({ label, right, pct }: { label: string; right: string; pct: number }) {
  return (
    <div className="mb-1.5">
      <div className="flex justify-between gap-2 text-xs text-gray-500"><span>{label}</span><span>{right}</span></div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-gray-200"><i className={`block h-full ${pct < 100 ? 'bg-amber-500' : 'bg-green-600'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function LatestTable({ g, open, onToggle }: { g: OrderGroup; open: Record<string, boolean>; onToggle: (key: string) => void }) {
  const rows = g.latest.rows;
  const d = g.latest.diff;
  const changedPO = new Set<string>();
  if (!d.first) {
    d.added.concat(d.removed).forEach(r => changedPO.add(r.po));
    [...d.qty, ...d.eta, ...d.blend, ...d.dnChange].forEach(x => changedPO.add(x.row.po));
  }
  const by = new Map<string, typeof rows>();
  rows.forEach(r => by.set(r.po, [...(by.get(r.po) || []), r]));
  const hasMat = rows.some(r => r.mat);

  return (
    <>
      <div className="max-h-96 overflow-auto rounded-md border border-gray-200">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-gray-900 text-white">
            <tr>
              <th className="p-2 text-left">PO</th><th className="p-2 text-left">Blend</th>{hasMat && <th className="p-2 text-left">Material</th>}
              <th className="p-2 text-right">Lot</th><th className="p-2 text-right">Qty</th><th className="p-2 text-right">Netto</th>
              <th className="p-2 text-left">ETA</th><th className="p-2 text-left">DN</th>
            </tr>
          </thead>
          <tbody>
            {Array.from(by.entries()).map(([po, L]) => {
              const key = `${g.key}|${po}`;
              const qty = L.reduce((a, r) => a + (r.qty || 0), 0);
              const net = L.reduce((a, r) => a + (r.netto || 0), 0);
              const etas = Array.from(new Set(L.map(r => r.eta).filter(Boolean)));
              const dns = Array.from(new Set(L.map(r => r.dn).filter(Boolean)));
              return (
                <Fragment key={po}>
                  <tr onClick={() => onToggle(key)} className={`cursor-pointer border-b hover:bg-gray-50 ${changedPO.has(po) ? 'border-l-4 border-l-amber-500' : ''}`}>
                    <td className="p-2 font-bold">{open[key] ? '▾' : '▸'} {po}</td><td className="p-2">{L[0].blend}</td>
                    {hasMat && <td className="p-2">{L[0].mat}</td>}
                    <td className="p-2 text-right">{L.length}</td><td className="p-2 text-right">{nf(qty)}</td><td className="p-2 text-right">{net ? nf(net) : '–'}</td>
                    <td className="p-2">{etas.join(', ')}</td><td className="p-2">{dns.join(', ') || '–'}</td>
                  </tr>
                  {open[key] && L.map(r => (
                    <tr key={`${po}|${r.lot}`} className="border-b bg-gray-50 text-gray-600">
                      <td className="p-2 pl-6">{r.lot}</td><td /><td className={hasMat ? '' : 'hidden'} />
                      <td /><td className="p-2 text-right">{nf(r.qty || 0)}</td><td className="p-2 text-right">{r.netto != null ? nf(r.netto) : '–'}</td><td className="p-2">{r.eta}</td><td />
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {changedPO.size > 0 && <p className="mt-1 text-xs text-gray-500">Garis kuning = PO yang berubah di versi terakhir.</p>}
    </>
  );
}

function changeItems(d: RowsDiff) {
  if (d.first) return [];
  const lot = (r: { po: string; lot: string | null }) => `${r.po} · ${r.lot}`;
  const out: { k: string; head: string; text: string }[] = [];
  d.added.slice(0, 40).forEach(r => out.push({ k: `a${lot(r)}`, head: '+ Tambah', text: `${lot(r)} · qty ${r.qty} · ETA ${r.eta ?? '–'}` }));
  d.removed.slice(0, 40).forEach(r => out.push({ k: `r${lot(r)}`, head: '− Hapus', text: `${lot(r)} · qty ${r.qty}` }));
  d.qty.slice(0, 40).forEach(x => out.push({ k: `q${lot(x.row)}`, head: 'Qty', text: `${lot(x.row)}: ${x.from} → ${x.to}` }));
  d.eta.slice(0, 60).forEach(x => out.push({ k: `e${lot(x.row)}`, head: 'ETA', text: `${lot(x.row)}: ${x.from ?? '–'} → ${x.to ?? '–'}` }));
  d.blend.slice(0, 20).forEach(x => out.push({ k: `b${lot(x.row)}`, head: 'Blend', text: `${lot(x.row)}: ${x.from} → ${x.to}` }));
  d.dnChange.slice(0, 20).forEach(x => out.push({ k: `d${lot(x.row)}`, head: 'DN diganti', text: `${lot(x.row)}: ${x.from} → ${x.to}` }));
  d.nettoChange.slice(0, 20).forEach(x => out.push({ k: `n${lot(x.row)}`, head: 'Netto', text: `${lot(x.row)}: ${x.from} → ${x.to}` }));
  return out;
}

function History({ g, onAck }: { g: OrderGroup; onAck: (ackKey: string) => void }) {
  return (
    <div className="space-y-2">
      {g.versions.slice().reverse().map((v: OrderVersion) => {
        const needs = !v.empty && !v.acked;
        const items = changeItems(v.diff);
        return (
          <div key={v.ackKey} className={`rounded-lg border p-2.5 ${needs ? 'border-amber-500' : 'border-gray-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><b>{fmtSent(v.sent)}</b> <span className="text-gray-500">— {describeDiff(v.diff).join(' · ')}</span></div>
              {v.empty ? <span className={badge('gray')}>sama dengan sebelumnya</span>
                : v.acked ? <span className={badge('green')}>✓ sudah dicek</span>
                  : <button onClick={() => onAck(v.ackKey)} className={`${BTN_SECONDARY} min-h-7 !px-2`}>Tandai sudah dicek</button>}
            </div>
            {items.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-gray-600">
                {items.map(i => <li key={i.k}><b className="text-gray-900">{i.head}</b> {i.text}</li>)}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
