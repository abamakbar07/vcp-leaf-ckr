/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/apiClient';
import {
  batchPrefix, dupKey, fmtBytes, planPaths, parseSelection, prefixToLabel,
  type HiokiSelection,
} from '@/lib/tools/hioki';
import { FolderOpen } from 'lucide-react';
import { Bar, CheckLabel, DROP_CLS, Figures, Flag, Notice, ROW, Section, TABLE, TABLE_BOX, THEAD } from '@/components/admin/ui';
import { ACT_PRIMARY, BTN_SECONDARY } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';

interface Props {
  notify: (msg: string, type?: ToastType) => void;
}

type FileState = 'pending' | 'uploading' | 'done' | 'error';
const CONCURRENCY = 3;

export default function UploadPanel({ notify }: Props) {
  const [sel, setSel] = useState<HiokiSelection | null>(null);
  const [dupKeys, setDupKeys] = useState<Set<string>>(new Set());
  const [skipDup, setSkipDup] = useState(false);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<Record<string, { s: FileState; msg?: string }>>({});
//   const [pickedAt, setPickedAt] = useState<Date>(new Date());

  const [pickedAt, setPickedAt] = useState<Date | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const batchRef = useRef<{ prefix: string; iso: string; plan: ReturnType<typeof planPaths> } | null>(null);

  // Atribut folder-picker diset manual (tidak ada di tipe React)
  useEffect(() => {
    inputRef.current?.setAttribute('webkitdirectory', '');
    inputRef.current?.setAttribute('directory', '');
  }, []);

  // Jangan sampai tab ditutup saat upload berjalan
  useEffect(() => {
    if (!running) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [running]);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    const s = parseSelection(list); // salin dulu sebelum input dikosongkan
    e.target.value = '';
    setSel(s); setStatus({}); batchRef.current = null; setPickedAt(new Date()); setSkipDup(false); setDupKeys(new Set());

    if (s.luw.length === 0) return notify('⚠️ Tidak ada file .luw di folder yang dipilih.', 'warning');

    // Cari file dengan nama + ukuran yang sama dari upload sebelumnya (hanya sebagai informasi / opsi lewati)
    setChecking(true);
    try {
      const serials = Array.from(new Set(s.luw.map(f => f.serial)));
      const { rows } = await api<{ rows: any[] }>('/api/tools/hioki/existing', { method: 'POST', json: { serials } });
      setDupKeys(new Set(rows.map(r => dupKey(r.serial_device, r.original_name, Number(r.size_bytes)))));
    } catch (err: any) {
      notify(`⚠️ Gagal cek riwayat upload: ${err.message}`, 'warning');
    } finally { setChecking(false); }
  };

  const isDup = (f: { serial: string; name: string; size: number }) => dupKeys.has(dupKey(f.serial, f.name, f.size));

  const queue = useMemo(() => (sel ? sel.luw.filter(f => !(skipDup && isDup(f))) : []), [sel, skipDup, dupKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  const dupCount = useMemo(() => (sel ? sel.luw.filter(isDup).length : 0), [sel, dupKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  const bySerial = useMemo(() => {
    const m = new Map<string, { count: number; size: number; dup: number; names: string[] }>();
    sel?.luw.forEach(f => {
      const cur = m.get(f.serial) || { count: 0, size: 0, dup: 0, names: [] };
      cur.count += 1; cur.size += f.size; cur.names.push(f.name);
      if (isDup(f)) cur.dup += 1;
      m.set(f.serial, cur);
    });
    return Array.from(m.entries());
  }, [sel, dupKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSt = (id: string, s: FileState, msg?: string) => setStatus(p => ({ ...p, [id]: { s, msg } }));

  const start = async () => {
    if (!sel || queue.length === 0) return;

    // Prefix diambil sekali saat upload dimulai; percobaan ulang memakai prefix yang sama
    if (!batchRef.current) {
      const d = new Date();
      const prefix = batchPrefix(d);
      batchRef.current = { prefix, iso: d.toISOString(), plan: planPaths(sel.luw, prefix) };
    }
    const { prefix, iso, plan } = batchRef.current;
    const todo = queue.filter(f => status[f.id]?.s !== 'done');
    if (todo.length === 0) return;

    setRunning(true);
    queue.forEach(f => { if (status[f.id]?.s !== 'done') setSt(f.id, 'pending'); });

    let idx = 0; let ok = 0; let fail = 0;
    const worker = async () => {
      while (true) {
        const i = idx++;
        if (i >= todo.length) return;
        const f = todo[i];
        const { path } = plan[f.id];
        setSt(f.id, 'uploading');
        try {
          // 1) URL upload bertanda tangan dari server (cek login + pola path), 2) PUT langsung ke storage,
          // 3) catat ke tabel lewat API (uploader = user yang login; server hapus file kalau pencatatan gagal)
          const { signedUrl } = await api<{ signedUrl: string }>('/api/tools/hioki/upload-url', {
            method: 'POST', json: { storage_path: path, serial_device: f.serial, batch_id: prefix },
          });
          const fd = new FormData();
          fd.append('cacheControl', '3600');
          fd.append('', f.file);
          const put = await fetch(signedUrl, { method: 'PUT', body: fd });
          if (!put.ok) throw new Error(`Upload ke storage gagal (${put.status})`);
          await api('/api/tools/hioki', {
            method: 'POST',
            json: {
              batch_id: prefix, batch_at: iso, serial_device: f.serial, original_name: f.name,
              storage_path: path, size_bytes: f.size, file_modified_at: new Date(f.file.lastModified).toISOString(),
              source_path: f.relPath,
            },
          });
          setSt(f.id, 'done'); ok += 1;
        } catch (err: any) {
          setSt(f.id, 'error', err.message || String(err)); fail += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));
    setRunning(false);
    if (fail === 0) notify(`🎉 ${ok} file berhasil diupload dengan prefix ${prefix}_`, 'success');
    else notify(`⚠️ ${ok} berhasil, ${fail} gagal. Tekan "Ulangi yang gagal".`, 'warning');
  };

  const reset = () => { setSel(null); setStatus({}); batchRef.current = null; setDupKeys(new Set()); setSkipDup(false); };

  const counts = useMemo(() => {
    const vals = queue.map(f => status[f.id]?.s);
    return {
      done: vals.filter(v => v === 'done').length,
      error: vals.filter(v => v === 'error').length,
      uploading: vals.filter(v => v === 'uploading').length,
    };
  }, [queue, status]);

  const pct = queue.length > 0 ? Math.round((counts.done / queue.length) * 100) : 0;
  const totalSize = queue.reduce((s, f) => s + f.size, 0);
  const failedItems = sel ? queue.filter(f => status[f.id]?.s === 'error') : [];
  const finished = queue.length > 0 && counts.done === queue.length;
  const started = Object.keys(status).length > 0;
  const examplePrefix = batchRef.current?.prefix ?? (pickedAt ? batchPrefix(pickedAt) : '');

  return (
    <div>
      <Section title="1. Pilih folder induk"
        note={<>Struktur <code>data/hioki/serial_device/file.luw</code>. Boleh pilih folder <em>data</em>, <em>hioki</em>, atau langsung folder serial. Semua file <strong>.luw</strong> di dalamnya terdeteksi; nama folder serial dibaca sebagai serial device.</>}>
        <label className={`${DROP_CLS} ${running ? 'pointer-events-none opacity-60' : 'hover:bg-soft'} border-mute`}>
          <span className="flex items-center gap-2 text-body font-extrabold text-ink"><FolderOpen size={20} aria-hidden /> Pilih folder</span>
          <span className="text-note text-mute">Pakai browser di PC / laptop. Pemilih folder umumnya tidak ada di HP Android.</span>
          <input ref={inputRef} type="file" multiple onChange={onPick} disabled={running} className="sr-only" id="hiokiFolder" />
        </label>
      </Section>

      {sel && (
        <>
          <Section title="2. Hasil deteksi" note={sel.rootName && <>Folder: <strong>{sel.rootName}</strong></>}
            actions={<button type="button" onClick={reset} disabled={running} className={BTN_SECONDARY}>Ganti folder</button>}>
            <Figures className="mb-3" items={[
              { label: 'File .luw', value: sel.luw.length }, { label: 'Serial device', value: bySerial.length },
              { label: 'Total ukuran', value: fmtBytes(sel.luw.reduce((s, f) => s + f.size, 0)) }, { label: 'Diabaikan', value: sel.ignored },
            ]} />

            {sel.ignored > 0 && (
              <p className="mb-2 text-note text-mute">Bukan .luw, tidak diupload: {Object.entries(sel.ignoredExt).map(([e, n]) => `${e} (${n})`).join(', ')}</p>
            )}
            {sel.luw.some(f => f.serial === 'UNKNOWN') && (
              <Notice tone="error" className="mb-3">Ada file tanpa folder serial (serial = UNKNOWN). Pilih folder yang di dalamnya ada folder serial device.</Notice>
            )}

            <div className={`${TABLE_BOX} max-h-72`}>
              <table className={TABLE}>
                <thead className={THEAD}><tr><th>Serial device</th><th>File</th><th>Ukuran</th><th>Sama dgn upload lama</th></tr></thead>
                <tbody>
                  {bySerial.map(([serial, v]) => (
                    <tr key={serial} className={`${ROW} align-top`}>
                      <td className="!py-3 font-bold lg:!py-2">{serial}</td>
                      <td className="!py-0">
                        <details><summary className="min-h-tap min-w-tap cursor-pointer content-center font-bold lg:min-h-9">{v.count} file</summary>
                          <ul className="max-h-40 overflow-auto pb-2 text-mute">{v.names.map(n => <li key={n}>{n}</li>)}</ul>
                        </details>
                      </td>
                      <td className="!py-3 lg:!py-2">{fmtBytes(v.size)}</td>
                      <td className="!py-3 lg:!py-2">{checking ? '...' : v.dup > 0 ? <Flag tone="warning">{v.dup} file</Flag> : <span className="text-mute">-</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="3. Upload">
            <div className="mb-3 text-note text-mute">
              Nama file di server diberi prefix tanggal dan jam upload, contoh:
              <code className="my-0.5 block break-all font-bold text-ink">{examplePrefix}_{sel.luw[0]?.name ?? 'namafile.luw'}</code>
              Jam final diambil saat tombol Upload ditekan{batchRef.current ? ` (batch ini: ${prefixToLabel(batchRef.current.prefix)})` : ''}. Satu kali upload = satu prefix yang sama untuk semua file.
            </div>

            {dupCount > 0 && (
              <div className="mb-3">
                <CheckLabel checked={skipDup} disabled={running || started} onChange={setSkipDup}>Lewati {dupCount} file yang nama &amp; ukurannya sama dengan upload sebelumnya</CheckLabel>
                <p className="pl-7 text-note text-mute">Tanpa centang semuanya disimpan (aman, tiap upload punya prefix berbeda). File yang isinya berubah tapi ukurannya sama bisa ikut terlewati, jadi centang hanya bila yakin.</p>
              </div>
            )}

            <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-note">
              <span className="text-ink"><strong>{queue.length}</strong> file ({fmtBytes(totalSize)}) akan diupload</span>
              {started && <Flag tone="success">{counts.done} selesai</Flag>}
              {counts.error > 0 && <Flag tone="error">{counts.error} gagal</Flag>}
            </div>
            <Bar pct={pct} className="mb-3 h-3" />

            <button type="button" onClick={start} disabled={running || checking || queue.length === 0 || finished} className={ACT_PRIMARY}>
              {running ? `Mengupload... ${counts.done}/${queue.length}` : finished ? 'Selesai' : counts.error > 0 ? `Ulangi yang gagal (${failedItems.length})` : `Upload ${queue.length} File`}
            </button>

            {failedItems.length > 0 && !running && (
              <Notice tone="error" role="alert" className="mt-3">
                <ul className="max-h-48 overflow-auto">
                  {failedItems.map(f => <li key={f.id} className="border-b border-line py-1 last:border-b-0"><strong className="break-all">{f.serial}/{f.name}</strong>: {status[f.id]?.msg}</li>)}
                </ul>
              </Notice>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
