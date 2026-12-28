/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/apiClient';
import { fmtBytes, prefixToLabel, sanitizeName, type HiokiRow } from '@/lib/tools/hioki';
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import { CheckCell, CheckLabel, Figures, Flag, ROW, ROW_BTN, ROW_BTN_DANGER, TABLE, TABLE_BOX, THEAD } from '@/components/admin/ui';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  notify: (msg: string, type?: ToastType) => void;
}

const SHOW_LIMIT = 500;
const ZIP_WARN_BYTES = 500 * 1024 * 1024;

const fmtDT = (iso: string | null) => (iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function triggerDownload(blobOrUrl: Blob | string, filename: string) {
  const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function CollectPanel({ notify }: Props) {
  const [rows, setRows] = useState<HiokiRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState<'pending' | 'all' | 'collected'>('pending');
  const [serial, setSerial] = useState('');
  const [batch, setBatch] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [markCollected, setMarkCollected] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Batas tanggal dihitung di zona waktu perangkat (sama seperti sebelumnya), dikirim sebagai ISO
      const params = new URLSearchParams({ status });
      if (from) params.set('from', new Date(`${from}T00:00:00`).toISOString());
      if (to) { const d = new Date(`${to}T00:00:00`); d.setDate(d.getDate() + 1); params.set('to', d.toISOString()); }
      const { rows: data } = await api<{ rows: HiokiRow[] }>(`/api/tools/hioki?${params}`);
      setRows(data);
      setSelected(new Set());
    } catch (err: any) { notify(`❌ Gagal memuat data: ${err.message}`, 'error'); }
    finally { setLoading(false); }
  }, [from, to, status, notify]);

  useEffect(() => { load(); }, [load]);

  const serials = useMemo(() => Array.from(new Set(rows.map(r => r.serial_device))).sort(), [rows]);
  const batches = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach(r => m.set(r.batch_id, (m.get(r.batch_id) || 0) + 1));
    return Array.from(m.entries());
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter(r =>
      (!serial || r.serial_device === serial) &&
      (!batch || r.batch_id === batch) &&
      (!needle || r.original_name.toLowerCase().includes(needle) || r.serial_device.toLowerCase().includes(needle))
    );
  }, [rows, serial, batch, q]);

  // Pilihan hanya dihitung dari baris yang sedang terfilter
  const picked = useMemo(() => filtered.filter(r => selected.has(r.id)), [filtered, selected]);
  const pickedSize = picked.reduce((s, r) => s + Number(r.size_bytes), 0);
  const allChecked = filtered.length > 0 && filtered.every(r => selected.has(r.id));
  const toggleAll = (on: boolean) => setSelected(prev => { const n = new Set(prev); filtered.forEach(r => (on ? n.add(r.id) : n.delete(r.id))); return n; });
  const toggleOne = (id: number, on: boolean) => setSelected(prev => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n; });

  const totalSize = filtered.reduce((s, r) => s + Number(r.size_bytes), 0);
  const uncollected = filtered.filter(r => !r.collected_at).length;

  const chunks = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

  // collected_by dicatat server dari user yang login
  const markRows = async (ids: number[], on: boolean) => {
    for (const c of chunks(ids, 1000)) await api('/api/tools/hioki', { method: 'PATCH', json: { ids: c, collected: on } });
  };

  type SignedFile = { id: number; name: string; url: string | null };
  const signUrls = async (ids: number[], attachment: boolean) => {
    const out: SignedFile[] = [];
    for (const c of chunks(ids, 200)) {
      const { files } = await api<{ files: SignedFile[] }>('/api/tools/hioki/download-urls', { method: 'POST', json: { ids: c, attachment } });
      out.push(...files);
    }
    return new Map(out.map(f => [f.id, f]));
  };

  const downloadOne = async (r: HiokiRow) => {
    try {
      const f = (await signUrls([r.id], true)).get(r.id);
      if (!f?.url) throw new Error('file tidak ditemukan');
      triggerDownload(f.url, r.stored_name);
    } catch (err: any) { notify(`❌ Gagal download: ${err.message}`, 'error'); }
  };

  const downloadZip = async () => {
    if (picked.length === 0) return notify('⚠️ Pilih minimal 1 file.', 'warning');
    if (pickedSize > ZIP_WARN_BYTES && !confirm(`Total ${fmtBytes(pickedSize)}. ZIP besar dibuat di memori browser dan bisa berat. Lanjutkan?`)) return;
    setBusy(true); setProgress({ done: 0, total: picked.length });
    try {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      const urls = await signUrls(picked.map(r => r.id), false);
      let idx = 0; let done = 0;
      const worker = async () => {
        while (true) {
          const i = idx++;
          if (i >= picked.length) return;
          const r = picked[i];
          const url = urls.get(r.id)?.url;
          if (!url) throw new Error(`${r.storage_path}: file tidak ditemukan`);
          const res = await fetch(url);
          if (!res.ok) throw new Error(`${r.storage_path}: download gagal (${res.status})`);
          const data = await res.blob();
          zip.file(`${sanitizeName(r.serial_device)}/${r.stored_name}`, data);
          done += 1; setProgress({ done, total: picked.length });
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, picked.length) }, worker));
      const blob = await zip.generateAsync({ type: 'blob' });
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1_$2');
      triggerDownload(blob, `Hioki_Collect_${stamp}.zip`);

      if (markCollected) { await markRows(picked.map(r => r.id), true); await load(); }
      notify(`✅ ${picked.length} file di-download${markCollected ? ' dan ditandai sudah di-collect' : ''}.`, 'success');
    } catch (err: any) { notify(`❌ Gagal membuat ZIP: ${err.message}`, 'error'); }
    finally { setBusy(false); setProgress(null); }
  };

  const resetCollect = async () => {
    if (picked.length === 0) return notify('⚠️ Pilih minimal 1 file.', 'warning');
    setBusy(true);
    try { await markRows(picked.map(r => r.id), false); notify('↩️ Status collect dikembalikan ke "belum".', 'success'); await load(); }
    catch (err: any) { notify(`❌ Gagal: ${err.message}`, 'error'); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (picked.length === 0) return notify('⚠️ Pilih minimal 1 file.', 'warning');
    if (!confirm(`Hapus ${picked.length} file (${fmtBytes(pickedSize)}) dari server? Tindakan ini tidak bisa dibatalkan.`)) return;
    setBusy(true);
    try {
      for (const c of chunks(picked, 1000)) await api('/api/tools/hioki', { method: 'DELETE', json: { ids: c.map(r => r.id) } });
      notify(`🗑️ ${picked.length} file dihapus.`, 'success');
      await load();
    } catch (err: any) { notify(`❌ Gagal hapus: ${err.message}`, 'error'); await load(); }
    finally { setBusy(false); }
  };

  return (
    <div>
      {/* FILTER */}
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
        <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="hk-from">Upload dari</label><input id="hk-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={FIELD} /></div>
        <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="hk-to">Sampai</label><input id="hk-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={FIELD} /></div>
        <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="hk-status">Status collect</label>
          <select id="hk-status" value={status} onChange={e => setStatus(e.target.value as any)} className={FIELD}>
            <option value="pending">Belum di-collect</option><option value="all">Semua</option><option value="collected">Sudah di-collect</option>
          </select></div>
        <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="hk-serial">Serial device</label>
          <select id="hk-serial" value={serial} onChange={e => setSerial(e.target.value)} className={FIELD}><option value="">Semua</option>{serials.map(s => <option key={s} value={s}>{s}</option>)}</select></div>
        <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="hk-batch">Batch upload</label>
          <select id="hk-batch" value={batch} onChange={e => setBatch(e.target.value)} className={FIELD}><option value="">Semua</option>{batches.map(([b, n]) => <option key={b} value={b}>{prefixToLabel(b)} ({n})</option>)}</select></div>
        <div className="min-w-0"><label className={FIELD_LABEL} htmlFor="hk-q">Cari nama file</label><input id="hk-q" type="text" value={q} onChange={e => setQ(e.target.value)} placeholder="nama / serial" className={FIELD} /></div>
      </div>

      <Figures className="mb-4" items={[
        { label: 'File', value: filtered.length }, { label: 'Belum di-collect', value: uncollected },
        { label: 'Total ukuran', value: fmtBytes(totalSize) }, { label: 'Serial device', value: new Set(filtered.map(r => r.serial_device)).size },
      ]} />

      {/* AKSI */}
      <div className="mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={downloadZip} disabled={busy || picked.length === 0} className={`${BTN_PRIMARY} max-sm:w-full`}>
            <Download size={16} aria-hidden /> {busy && progress ? `${progress.done}/${progress.total}...` : `Unduh ZIP (${picked.length})`}
          </button>
          <button type="button" onClick={resetCollect} disabled={busy || picked.length === 0} className={BTN_SECONDARY}>Reset status collect</button>
          <button type="button" onClick={load} disabled={loading || busy} className={BTN_SECONDARY}><RefreshCw size={16} aria-hidden /> {loading ? 'Memuat...' : 'Refresh'}</button>
          <button type="button" onClick={remove} disabled={busy || picked.length === 0} className={`${ROW_BTN_DANGER} sm:ml-auto lg:min-h-tap`}><Trash2 size={16} aria-hidden /> Hapus ({picked.length})</button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 text-note">
          <CheckLabel checked={markCollected} onChange={setMarkCollected}>Tandai sudah di-collect setelah ZIP diunduh</CheckLabel>
          {picked.length > 0 && <span>Terpilih: <strong>{picked.length}</strong> file ({fmtBytes(pickedSize)})</span>}
        </div>
        <p className="text-note text-mute">Isi ZIP: folder per serial device, nama file tetap memakai prefix tanggal &amp; jam upload.</p>
      </div>

      {/* TABEL */}
      <div className={`${TABLE_BOX} max-h-[60vh]`}>
        <table className={TABLE}>
          <thead className={THEAD}>
            <tr>
              <th className="w-11 !p-0"><CheckCell label="Pilih semua hasil filter" checked={allChecked} onChange={toggleAll} /></th>
              <th>File asli</th><th>Serial device</th><th>Collect</th><th>Batch upload</th><th>Ukuran</th><th>Diupload oleh</th><th><span className="sr-only">Unduh</span></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={8} className="!py-4 text-center text-mute">Memuat...</td></tr>}
            {!loading && filtered.length === 0 && <tr><td colSpan={8} className="!py-4 text-center text-mute">Tidak ada file untuk filter ini.</td></tr>}
            {!loading && filtered.slice(0, SHOW_LIMIT).map(r => (
              <tr key={r.id} className={`${ROW} ${selected.has(r.id) ? 'bg-soft' : ''}`}>
                <td className="!p-0"><CheckCell label={`Pilih ${r.original_name}`} checked={selected.has(r.id)} onChange={on => toggleOne(r.id, on)} /></td>
                <td className="font-bold">{r.original_name}</td>
                <td>{r.serial_device}</td>
                <td>{r.collected_at ? <Flag tone="success">{fmtDT(r.collected_at)}</Flag> : <span className="text-mute">belum</span>}</td>
                <td className="tabular-nums">{prefixToLabel(r.batch_id)}</td>
                <td className="tabular-nums">{fmtBytes(Number(r.size_bytes))}</td>
                <td>{r.uploaded_by}</td>
                <td className="!py-0.5"><button type="button" onClick={() => downloadOne(r)} aria-label={`Unduh ${r.original_name}`} className={`${ROW_BTN} min-w-tap`}><Download size={16} aria-hidden /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > SHOW_LIMIT && <p className="mt-1 text-note text-mute">Menampilkan {SHOW_LIMIT} dari {filtered.length} file. Pilih semua tetap mencakup seluruh hasil filter. Persempit filter bila perlu.</p>}
    </div>
  );
}
