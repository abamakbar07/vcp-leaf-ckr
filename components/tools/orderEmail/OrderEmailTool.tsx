/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Download, FolderOpen, Plus, Trash2 } from 'lucide-react';
import {
  Bar, CheckLabel, Figures, Flag, LINK_BTN, Notice, ROW, ROW_BTN, Section, TABLE, TABLE_BOX, THEAD, type Tone,
} from '@/components/admin/ui';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import { SegmentedTabs } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { writeWorkbook } from '@/lib/excel';
import {
  buildImportRows, buildModel, describeDiff,
  type OrderGroup, type OrderVersion, type RowsDiff,
} from '@/lib/tools/orderEmail';
import { parseMsgFile } from '@/lib/tools/orderEmailMsg';
import { getDirHandle, loadState, saveState, setDirHandle, type OrderEmailState } from '@/lib/tools/orderEmailStore';
import { syncDnLinks, uploadEmailPdfs, type DnUploadState, type ServerDnCache } from '@/lib/tools/orderDnClient';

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

/** Progress scan email + upload PDF DN + sinkron DN (ditampilkan di panel progress) */
interface IngestProgress {
  running: boolean;
  phase: 'read' | 'upload' | 'sync' | 'done';
  fileIdx: number;
  fileTotal: number;
  fileName: string;
  dn: string;
  dnIdx: number;
  dnTotal: number;
  dnState: DnUploadState | '';
  emailsNew: number;
  emailsDup: number;
  readFail: number;
  uploaded: number;
  skipped: number;
  failed: number;
  failedDns: string[];
  links: number | null;
  linkErr: string;
}
const PROG0: IngestProgress = {
  running: true, phase: 'read', fileIdx: 0, fileTotal: 0, fileName: '', dn: '', dnIdx: 0, dnTotal: 0, dnState: '',
  emailsNew: 0, emailsDup: 0, readFail: 0, uploaded: 0, skipped: 0, failed: 0, failedDns: [], links: null, linkErr: '',
};

const EMPTY: OrderEmailState = { emails: {}, acks: {}, seenFiles: {}, dnSynced: {} };

export default function OrderEmailTool() {
  const { notify, toast } = useToast();
  const [state, setState] = useState<OrderEmailState>(EMPTY);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState('');
  const [prog, setProg] = useState<IngestProgress | null>(null);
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

  // Jangan sampai tab ditutup saat upload DN berjalan
  const running = !!prog?.running;
  useEffect(() => {
    if (!running) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [running]);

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
    const pg: IngestProgress = { ...PROG0, fileTotal: files.length, failedDns: [] };
    const show = (patch: Partial<IngestProgress> = {}) => { Object.assign(pg, patch); setProg({ ...pg, failedDns: [...pg.failedDns] }); };
    const paint = () => new Promise(r => setTimeout(r, 15)); // beri kesempatan UI menggambar
    const touched = new Set<string>();
    setBusy('Memproses email...');
    show();
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const sig = `${f.name}|${f.size}|${f.lastModified}`;
      const seenId = next.seenFiles[sig];
      if (seenId && next.dnSynced[seenId]) { pg.emailsDup++; pg.fileIdx = i + 1; continue; }
      show({ phase: 'read', fileIdx: i + 1, fileName: f.name, dn: '', dnIdx: 0, dnTotal: 0, dnState: '' });
      await paint();
      try {
        const { email: e, pdfFiles } = await parseMsgFile(f);
        if (next.emails[e.id]) pg.emailsDup++;
        else {
          next.emails[e.id] = e; pg.emailsNew++;
          e.sheets.forEach(s => touched.add(`${s.category}|${s.sendDate}`));
        }
        next.seenFiles[sig] = e.id;
        if (!next.dnSynced[e.id]) {
          if (pdfFiles.length) show({ phase: 'upload', dnTotal: pdfFiles.length });
          try {
            const r = await uploadEmailPdfs(next.emails[e.id], pdfFiles, dnCache.current, ev => {
              if (ev.state === 'uploaded') pg.uploaded++;
              if (ev.state === 'skipped') pg.skipped++;
              if (ev.state === 'failed') { pg.failed++; pg.failedDns.push(ev.dn); }
              show({ phase: 'upload', dn: ev.dn, dnIdx: ev.index, dnTotal: ev.total, dnState: ev.state });
            });
            if (!r.failed) next.dnSynced[e.id] = true;
          } catch (err) {
            console.error('PDF DN', f.name, err);
            show({ failed: pg.failed + (pdfFiles.length || 1), failedDns: [...pg.failedDns, `${f.name} (cek DN di server gagal)`] });
          }
        }
      } catch (err) { console.error(f.name, err); pg.readFail++; }
    }
    if (touched.size) {
      show({ phase: 'sync', dn: '', dnState: '' });
      const gs = buildModel(Object.values(next.emails), next.acks).filter(g => touched.has(g.key));
      try { pg.links = await syncDnLinks(gs); } catch (err: any) { pg.linkErr = err?.message || String(err); }
    }
    show({ running: false, phase: 'done', fileIdx: files.length });
    setBusy('');
    await commit(next);
    const pdfMsg = pg.uploaded || pg.failed ? `, PDF DN: ${pg.uploaded} terupload${pg.failed ? `, ${pg.failed} gagal (ulangi scan)` : ''}` : '';
    const bad = pg.readFail > 0 || pg.failed > 0 || !!pg.linkErr;
    notify(`${pg.emailsNew} email baru, ${pg.emailsDup} sudah ada${pg.readFail ? `, ${pg.readFail} gagal dibaca` : ''}${pdfMsg}${pg.linkErr ? `. ⚠️ Sinkron DN gagal: ${pg.linkErr}` : ''}`, bad ? 'warning' : 'success');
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
      <section className={`mb-5 ${dragging ? 'outline-3 outline-offset-4 outline-focus' : ''}`}>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" onClick={scanFolder} disabled={!!busy} className={`${emailCount ? BTN_SECONDARY : BTN_PRIMARY} max-sm:w-full`}><FolderOpen size={16} aria-hidden /> Scan folder inbox</button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy} className={`${BTN_SECONDARY} max-sm:w-full`}><Plus size={16} aria-hidden /> Pilih file .msg</button>
          <input ref={fileRef} type="file" accept=".msg" multiple className="hidden"
            onChange={e => { ingest(Array.from(e.target.files || [])); e.target.value = ''; }} />
          <div className="flex w-full items-end gap-2 sm:ml-auto sm:w-auto">
            <div className="shrink-0">
              <label className={FIELD_LABEL} htmlFor="oe-wh">WH ID</label>
              <input id="oe-wh" value={whId} title="WH ID yang ditulis di Excel Import Order" className={`${FIELD} !w-24 uppercase`}
                onChange={e => { setWhId(e.target.value); try { localStorage.setItem(WH_KEY, e.target.value); } catch { /* abaikan */ } }} />
            </div>
            <button type="button" disabled={!groups.length} onClick={() => download(groups, dlName(groups))} className={`${BTN_PRIMARY} max-sm:flex-1`}>
              <Download size={16} aria-hidden /> Unduh Excel ({groups.length} order)
            </button>
          </div>
        </div>
        <p className="mt-2 text-note text-ink" role="status">
          {busy || (emailCount
            ? `${emailCount} email dimuat · email terakhir ${lastSent ? fmtSent(lastSent) : '-'}`
            : 'Simpan email order (.msg) ke satu folder lalu klik Scan folder inbox, atau seret file .msg ke halaman ini.')}
        </p>
        <p className="text-note text-mute">Rekap order disimpan di browser ini. PDF DN dan nomor DN per PO + ETA dikirim ke server supaya bisa dicetak bareng Surat Jalan.</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-5">
          <CheckLabel checked={hidePast} onChange={setHidePast}>Sembunyikan tanggal kirim yang sudah lewat</CheckLabel>
          <button type="button" onClick={syncAllDn} disabled={!emailCount || !!busy} className={LINK_BTN}>Sinkron ulang DN ke server</button>
          <button type="button" onClick={ackAll} disabled={!emailCount} className={LINK_BTN}>Tandai semua sudah dicek</button>
          <button type="button" onClick={clearAll} disabled={!emailCount} className={`${LINK_BTN} !text-bad-ink`}><Trash2 size={16} aria-hidden /> Hapus data</button>
        </div>
      </section>

      {prog && <IngestPanel p={prog} onClose={() => setProg(null)} />}

      {/* ---- perlu dicek ---- */}
      {emailCount > 0 && (pending.length === 0 ? <p className="mb-5 text-note"><Flag tone="success">Semua versi sudah dicek</Flag></p> : (
        <Section title={`Perlu dicek (${pending.length})`} className="!pb-5">
          <ul className="border-b border-line">
            {pending.map(g => {
              const v = g.pending[g.pending.length - 1];
              return (
                <li key={g.key}>
                  <a href={`#oe-${g.key.replace(/\W/g, '_')}`} className="flex min-h-tap flex-wrap items-center gap-x-3 border-t border-line py-1.5 text-note text-ink hover:bg-soft">
                    <b className="underline underline-offset-4">{dayLabel(g.sendDate)} · {g.category}</b>
                    {g.pendingRevision ? <Flag tone="warning">{describeDiff(v.diff).join(' · ')}</Flag> : <span>{describeDiff(v.diff).join(' · ')}</span>}
                    <span className="text-mute">email {fmtSent(v.sent)}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </Section>
      ))}

      {/* ---- per tanggal kirim ---- */}
      {!ready && <p className="py-6 text-center text-note text-mute">Memuat...</p>}
      {ready && emailCount > 0 && byDate.length === 0 && (
        <p className="py-6 text-center text-note text-mute">Tidak ada order untuk tanggal kirim ke depan. Matikan &quot;Sembunyikan tanggal kirim yang sudah lewat&quot; untuk melihat semua.</p>
      )}
      {byDate.map(([date, gs]) => (
        <Section key={date} title={<>Kirim {dayLabel(date)}{date === today && <span className="font-semibold text-mute"> (hari ini)</span>}</>}
          actions={gs.length > 1 && <button type="button" onClick={() => download(gs, dlName(gs))} className={BTN_SECONDARY}><Download size={16} aria-hidden /> Excel tanggal ini</button>}>
          <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
            {gs.map(g => (
              <CategoryCard key={g.key} g={g}
                tab={tab[g.key] || 'isi'} onTab={t => setTab(s => ({ ...s, [g.key]: t }))}
                open={open} onToggle={k => setOpen(s => ({ ...s, [k]: !s[k] }))}
                onAck={k => ack([k])} onAckGroup={() => ackGroup(g)}
                onDownload={() => download([g], dlName([g]))} />
            ))}
          </div>
        </Section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const DN_STATE_LABEL: Record<DnUploadState, string> = {
  uploading: 'mengupload', uploaded: 'terupload', skipped: 'sudah ada di server', failed: 'gagal',
};

function IngestPanel({ p, onClose }: { p: IngestProgress; onClose: () => void }) {
  const steps: { key: IngestProgress['phase']; label: string }[] = [
    { key: 'read', label: 'Baca email' }, { key: 'upload', label: 'Upload PDF DN' }, { key: 'sync', label: 'Sinkron DN per order' },
  ];
  const order = ['read', 'upload', 'sync', 'done'];
  const at = order.indexOf(p.phase);
  const pct = p.fileTotal ? Math.round((100 * (p.running ? Math.max(p.fileIdx - 1, 0) : p.fileIdx)) / p.fileTotal) : 0;
  const dnPct = p.dnTotal ? Math.round((100 * p.dnIdx) / p.dnTotal) : 0;
  const bad = p.failed > 0 || p.readFail > 0 || !!p.linkErr;
  const counts: { label: string; value: number; tone?: Tone }[] = [
    { label: 'Email baru', value: p.emailsNew }, { label: 'Email sudah ada', value: p.emailsDup },
    { label: 'PDF DN terupload', value: p.uploaded }, { label: 'PDF sudah ada', value: p.skipped },
    ...(p.failed > 0 ? [{ label: 'PDF gagal', value: p.failed, tone: 'error' as const }] : []),
    ...(p.readFail > 0 ? [{ label: 'Email gagal dibaca', value: p.readFail, tone: 'error' as const }] : []),
    ...(p.links !== null ? [{ label: 'DN order tersinkron', value: p.links }] : []),
  ];

  return (
    <div aria-live="polite">
      <Section title={p.running ? 'Memproses email order...' : <Flag tone={bad ? 'warning' : 'success'}>{bad ? 'Selesai dengan catatan' : 'Selesai'}</Flag>} className="!pb-6"
        actions={!p.running && <button type="button" onClick={onClose} className={LINK_BTN}>Tutup</button>}>
        <ol className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-note">
          {steps.map((st, i) => {
            const now = p.running && at === i;
            return (
              <li key={st.key} aria-current={now ? 'step' : undefined} className={now ? 'font-extrabold text-ink' : 'text-mute'}>
                {(at > i || !p.running) && !now ? <Flag tone="success">{st.label}</Flag> : `${i + 1}. ${st.label}`}
              </li>
            );
          })}
        </ol>

        <Progress label={p.running && p.fileName ? `Email ${p.fileIdx}/${p.fileTotal}: ${p.fileName}` : `Email ${p.fileIdx}/${p.fileTotal}`} right={`${pct}%`} pct={pct} />
        {p.running && p.phase === 'upload' && p.dnTotal > 0 && (
          <Progress label={`PDF DN ${p.dnIdx}/${p.dnTotal}${p.dn ? `: ${p.dn}` : ''}${p.dnState ? ` · ${DN_STATE_LABEL[p.dnState]}` : ''}`} right={`${dnPct}%`} pct={dnPct} />
        )}
        {p.running && p.phase === 'sync' && <p className="mb-2 text-note text-mute">Menyimpan nomor DN per PO + ETA ke server...</p>}

        <Figures className="mt-3" items={counts} />

        {!p.running && p.failedDns.length > 0 && (
          <Notice tone="error" className="mt-3"><strong>Gagal upload:</strong> {p.failedDns.slice(0, 20).join(', ')}{p.failedDns.length > 20 ? ` (+${p.failedDns.length - 20})` : ''}. Scan ulang untuk mencoba lagi; yang sudah berhasil tidak diupload ulang.</Notice>
        )}
        {!p.running && p.linkErr && <Notice tone="error" className="mt-3"><strong>Sinkron DN gagal:</strong> {p.linkErr}. Klik &quot;Sinkron ulang DN ke server&quot;.</Notice>}
        {p.running && <p className="mt-2 text-note font-bold text-ink">Jangan tutup tab ini sampai selesai.</p>}
      </Section>
    </div>
  );
}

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
    <div id={`oe-${g.key.replace(/\W/g, '_')}`} className="min-w-0 scroll-mt-[calc(var(--app-header-h)_+_1rem)]">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-title font-extrabold text-ink">{g.category}</h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-note">
          {g.pendingRevision ? <Flag tone="warning">Ada revisi belum dicek</Flag>
            : g.pendingNew ? <Flag tone="warning">Order baru belum dicek</Flag>
              : g.pending.length ? <Flag tone="warning">Update DN/netto belum dicek</Flag> : null}
          {!s.dnFilled ? <Flag tone="neutral">DN belum dikirim</Flag>
            : s.dnFilled < s.lots ? <Flag tone="warning">DN belum lengkap</Flag> : null}
          {s.dnDistinct > 0 && s.pdfMissing.length > 0 && <Flag tone="error">PDF kurang {s.pdfMissing.length}</Flag>}
          {allOk && <Flag tone="success">Beres</Flag>}
        </div>
      </div>

      <Figures className="my-2" items={[
        { label: 'PO', value: s.po }, { label: 'Baris lot', value: s.lots }, { label: 'Qty (CT)', value: nf(s.qty) }, { label: 'Netto (kg)', value: s.netto ? nf(s.netto) : '–' },
      ]} />
      <Progress label="NO DN terisi" right={`${s.dnFilled}/${s.lots} baris · ${s.dnDistinct} DN`} pct={dnPct} />
      <Progress label="PDF DN diterima" right={`${s.pdfHave}/${s.dnDistinct}`} pct={pdfPct} />
      <p className="my-2 text-note text-mute">Versi terakhir: {fmtSent(g.latest.sent)} · {g.versions.length} email</p>

      <div className="mb-2 flex flex-wrap gap-2">
        <button type="button" onClick={onDownload} className={BTN_SECONDARY}><Download size={16} aria-hidden /> Excel</button>
        {g.pending.length > 0 && <button type="button" onClick={onAckGroup} className={BTN_SECONDARY}><Check size={16} strokeWidth={3} aria-hidden /> Tandai semua dicek</button>}
      </div>
      <SegmentedTabs className="mb-2" ariaLabel={`Tampilan ${g.category}`} value={tab} onChange={onTab}
        items={[{ key: 'isi', label: 'Isi terbaru' }, { key: 'riwayat', label: `Riwayat (${g.versions.length})` }]} />

      {tab === 'isi' ? <LatestTable g={g} open={open} onToggle={onToggle} /> : <History g={g} onAck={onAck} />}
    </div>
  );
}

function Progress({ label, right, pct }: { label: string; right: string; pct: number }) {
  return (
    <div className="mb-2">
      <div className="mb-0.5 flex justify-between gap-3 text-note text-mute"><span className="min-w-0 truncate">{label}</span><span className="shrink-0 text-ink tabular-nums">{right}</span></div>
      <Bar pct={pct} />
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
      <div className={`${TABLE_BOX} max-h-96`}>
        <table className={TABLE}>
          <thead className={THEAD}>
            <tr>
              <th>PO</th><th className="!text-right">Lot</th><th className="!text-right">Qty</th><th>ETA</th><th>DN</th>
              <th>Blend</th>{hasMat && <th>Material</th>}<th className="!text-right">Netto</th>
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
                  <tr onClick={() => onToggle(key)} className={`cursor-pointer ${ROW} hover:bg-soft`}>
                    <td className="!py-0.5">
                      <button type="button" aria-expanded={!!open[key]} className="inline-flex min-h-tap items-center gap-1 font-bold text-ink lg:min-h-8">
                        <ChevronRight size={16} strokeWidth={3} aria-hidden className={`shrink-0 ${open[key] ? 'rotate-90' : ''}`} />{po}
                        {changedPO.has(po) && <Flag tone="warning">berubah</Flag>}
                      </button>
                    </td>
                    <td className="text-right tabular-nums">{L.length}</td><td className="text-right font-bold tabular-nums">{nf(qty)}</td>
                    <td>{etas.join(', ')}</td><td>{dns.join(', ') || '–'}</td>
                    <td>{L[0].blend}</td>{hasMat && <td>{L[0].mat}</td>}
                    <td className="text-right tabular-nums">{net ? nf(net) : '–'}</td>
                  </tr>
                  {open[key] && L.map(r => (
                    <tr key={`${po}|${r.lot}`} className="bg-soft text-mute">
                      <td className="!pl-7">{r.lot}</td><td /><td className="text-right tabular-nums">{nf(r.qty || 0)}</td><td>{r.eta}</td><td /><td />{hasMat && <td />}
                      <td className="text-right tabular-nums">{r.netto != null ? nf(r.netto) : '–'}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {changedPO.size > 0 && <p className="mt-1 text-note text-mute">&quot;berubah&quot; = PO yang berubah di versi terakhir.</p>}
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
    <ul className="border-b border-line text-note">
      {g.versions.slice().reverse().map((v: OrderVersion) => {
        const items = changeItems(v.diff);
        return (
          <li key={v.ackKey} className="border-t border-line py-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="min-w-0"><b className="text-ink">{fmtSent(v.sent)}</b> · {describeDiff(v.diff).join(' · ')}</p>
              {v.empty ? <span className="text-mute">sama dengan sebelumnya</span>
                : v.acked ? <Flag tone="success">sudah dicek</Flag>
                  : <button type="button" onClick={() => onAck(v.ackKey)} className={ROW_BTN}>Tandai sudah dicek</button>}
            </div>
            {items.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-mute">
                {items.map(i => <li key={i.k}><b className="text-ink">{i.head}</b> {i.text}</li>)}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
