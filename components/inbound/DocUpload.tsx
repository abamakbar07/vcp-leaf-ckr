'use client';
// Upload Excel dokumen inbound (Admin): satu file boleh berisi banyak Container + DN
import { useRef, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import Modal from '@/components/scanner/Modal';
import { readFirstSheet, writeWorkbook } from '@/lib/excel';
import { DOC_TEMPLATE, parseDocRows, type ParsedUpload } from '@/lib/inbound';
import { LotStatus } from '@/components/scanner/ScanStage';
import { ACT_PRIMARY, ACT_SECONDARY } from '@/components/ui/styles';
import { ApiError, BTN_GHOST, BTN_PRIMARY, INPUT, LABEL, WH_KEY, inboundApi, todayWib, Note, THEAD, type Notify } from './shared';

interface PreviewRow {
  wh_id: string; container_no: string; dn_no: string; trip_no: number | null; doc_date: string;
  skus: number; boxes: number; status: 'BARU' | 'REVISI'; existing_id: number | null; scanned_boxes: number; closed: boolean;
}

interface Props {
  whOptions: string[];
  notify: Notify;
  onClose: () => void;
  onDone: () => void;
}

export default function DocUpload({ whOptions, notify, onClose, onDone }: Props) {
  const [wh, setWh] = useState(() => (typeof window !== 'undefined' ? localStorage.getItem(WH_KEY) || '' : '') || whOptions[0] || '');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedUpload | null>(null);
  const [single, setSingle] = useState({ container_no: '', dn_no: '', trip_no: '', doc_date: todayWib() });
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [errors, setErrors] = useState<{ row: number; error: string }[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const editSingle = (f: (s: typeof single) => typeof single) => { setSingle(f); setPreview(null); };
  const reset = () => { setParsed(null); setPreview(null); setErrors([]); setMessage(''); };

  const docsToSend = (p: ParsedUpload) => (p.hasDocColumns ? p.docs : p.docs.map(d => ({ ...d, ...single, wh_id: d.wh_id || wh })));

  const check = async (p: ParsedUpload) => {
    setBusy(true); setPreview(null); setErrors([]); setMessage('');
    try {
      const res = await inboundApi<{ preview: PreviewRow[] }>('/api/inbound/docs', { method: 'POST', json: { docs: docsToSend(p), dryRun: true } });
      setPreview(res.preview);
    } catch (e) {
      const err = e as ApiError;
      setMessage(err.message);
      if (Array.isArray(err.data?.errors)) setErrors(err.data.errors as { row: number; error: string }[]);
    } finally { setBusy(false); }
  };

  const onFile = async (file: File) => {
    reset();
    if (!wh.trim()) { setMessage('Isi WHID default dulu (dipakai kalau kolom WHID di file kosong).'); return; }
    try {
      const raw = await readFirstSheet(file);
      const p = parseDocRows(raw, { wh_id: wh, doc_date: todayWib() });
      setFileName(file.name); setParsed(p);
      if (p.rowErrors.length) { setErrors(p.rowErrors); setMessage(`${p.rowErrors.length} baris tidak valid. Perbaiki file lalu upload ulang.`); return; }
      if (p.docs.length === 0) { setMessage('Tidak ada baris SKU yang terbaca. Pakai template.'); return; }
      if (p.hasDocColumns) await check(p);
    } catch (e) { setMessage(`Gagal membaca file: ${(e as Error).message}`); }
    if (fileRef.current) fileRef.current.value = '';
  };

  const doImport = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      const res = await inboundApi<{ saved: number; created: number; revised: number }>('/api/inbound/docs', {
        method: 'POST', json: { docs: docsToSend(parsed), source_file: fileName },
      });
      localStorage.setItem(WH_KEY, wh.trim().toUpperCase());
      notify(`🎉 ${res.saved} dokumen tersimpan (${res.created} baru, ${res.revised} revisi).`, 'success');
      onDone();
    } catch (e) {
      const err = e as ApiError;
      setMessage(err.message);
      if (Array.isArray(err.data?.errors)) setErrors(err.data.errors as { row: number; error: string }[]);
    } finally { setBusy(false); }
  };

  const revisedWithScans = (preview || []).filter(p => p.status === 'REVISI' && p.scanned_boxes > 0).length;

  return (
    <Modal wide title="Upload dokumen inbound" onClose={onClose}>
      <p className="mb-3 text-note text-mute">
        Satu file boleh berisi banyak dokumen. Baris dikelompokkan per <strong>Container + DN</strong>; kolom wajib: <em>Tanggal, Container No, DN No, Rit, SKU, Qty (BOX)</em>.
        Container + DN yang sudah ada = <strong>revisi</strong> (SKU diganti, scan SN tetap aman).
      </p>

      <div className="flex flex-wrap items-end gap-2 mb-3">
        <div className="flex-1 min-w-40">
          <label htmlFor="up-wh" className={LABEL}>WHID default</label>
          <input id="up-wh" list="inboundWhUpload" value={wh} onChange={e => setWh(e.target.value.toUpperCase())} placeholder="mis. HMS" className={INPUT} />
          <datalist id="inboundWhUpload">{whOptions.map(w => <option key={w} value={w} />)}</datalist>
        </div>
        <button onClick={() => writeWorkbook([{ name: 'Inbound', rows: DOC_TEMPLATE }], 'Template_Inbound_Container_DN.xlsx')} className={`${BTN_GHOST} min-h-12`}><Download size={18} aria-hidden />Template</button>
      </div>

      <div onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
        className="cursor-pointer border-2 border-dashed border-ink p-5 text-center hover:bg-soft">
        {/* Tombol: bisa dipilih dari keyboard; klik diteruskan ke area ini */}
        <button type="button" className="inline-flex min-h-tap max-w-full items-center gap-2 text-body font-bold [overflow-wrap:anywhere]">
          <FileSpreadsheet size={22} aria-hidden className="shrink-0" />{fileName ? `${fileName} · ganti file` : 'Pilih file Excel, atau tarik ke sini'}
        </button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      </div>

      {parsed && !parsed.hasDocColumns && parsed.docs.length > 0 && !parsed.rowErrors.length && (
        <div className="mt-4 border-t-[3px] border-ink pt-3">
          <p className="mb-3 text-note">File tidak punya kolom Container/DN (format export WMS lama). Semua baris ({parsed.docs[0].items.length} SKU) dianggap satu dokumen: isi referensinya di bawah.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2"><label htmlFor="up-nocontainer" className={LABEL}>No. Container *</label><input id="up-nocontainer" value={single.container_no} onChange={e => editSingle(s => ({ ...s, container_no: e.target.value.toUpperCase() }))} className={`${INPUT} font-mono`} /></div>
            <div className="col-span-2"><label htmlFor="up-nodn" className={LABEL}>No. DN *</label><input id="up-nodn" value={single.dn_no} onChange={e => editSingle(s => ({ ...s, dn_no: e.target.value.toUpperCase() }))} className={`${INPUT} font-mono`} /></div>
            <div><label htmlFor="up-rit" className={LABEL}>Rit</label><input id="up-rit" value={single.trip_no} inputMode="numeric" placeholder="Kosong = belum tahu" onChange={e => editSingle(s => ({ ...s, trip_no: e.target.value.replace(/\D/g, '') }))} className={INPUT} /></div>
            <div><label htmlFor="up-tanggal" className={LABEL}>Tanggal *</label><input id="up-tanggal" type="date" value={single.doc_date} onChange={e => editSingle(s => ({ ...s, doc_date: e.target.value }))} className={INPUT} /></div>
            <div className="col-span-2 flex items-end"><button onClick={() => check(parsed)} disabled={busy} className={`${BTN_PRIMARY} w-full min-h-12`}>{busy ? 'Memeriksa...' : 'Cek dokumen'}</button></div>
          </div>
        </div>
      )}

      {message && (
        <div role="alert">
          <Note tone="error" className="mt-4">
            <p className="font-bold">{message}</p>
            {errors.length > 0 && (
              <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-auto pl-5">
                {errors.map((e, i) => <li key={i}><strong>Baris {e.row}:</strong> {e.error}</li>)}
              </ul>
            )}
          </Note>
        </div>
      )}

      {busy && !preview && <p role="status" className="mt-4 text-center text-body font-semibold">Memeriksa dokumen...</p>}

      {preview && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-body tabular-nums">
            <span><strong>{preview.length}</strong> dokumen</span>
            <span><strong>{preview.filter(p => p.status === 'BARU').length}</strong> baru</span>
            <span><strong>{preview.filter(p => p.status === 'REVISI').length}</strong> revisi</span>
          </div>
          {revisedWithScans > 0 && (
            <Note tone="warning" className="mb-3">{revisedWithScans} dokumen revisi sudah punya scan SN. SKU-nya akan diganti sesuai file; scan tetap tersimpan.</Note>
          )}
          <div className="max-h-72 overflow-auto">
            <table className="w-full whitespace-nowrap text-note tabular-nums">
              <thead className={THEAD}>
                <tr><th className="p-2 font-semibold">Container</th><th className="p-2 font-semibold">DN</th><th className="p-2 font-semibold">Rit</th><th className="p-2 font-semibold">Tanggal</th><th className="p-2 font-semibold">WH</th><th className="p-2 text-right font-semibold">SKU</th><th className="p-2 text-right font-semibold">BOX</th><th className="p-2 font-semibold">Status</th></tr>
              </thead>
              <tbody>
                {preview.map(p => (
                  <tr key={`${p.wh_id}|${p.container_no}|${p.dn_no}`} className="border-b border-line">
                    <td className="p-2 font-mono font-bold">{p.container_no}</td><td className="p-2 font-mono">{p.dn_no}</td><td className="p-2">{p.trip_no ?? '-'}</td>
                    <td className="p-2">{p.doc_date}</td><td className="p-2">{p.wh_id}</td><td className="p-2 text-right">{p.skus}</td><td className="p-2 text-right font-bold">{p.boxes}</td>
                    <td className="p-2">
                      <LotStatus tone={p.status === 'BARU' ? 'done' : 'part'}>{p.status === 'BARU' ? 'Baru' : 'Revisi'}</LotStatus>
                      {(p.scanned_boxes > 0 || p.closed) && <span className="ml-2 text-mute">{[p.scanned_boxes > 0 && `${p.scanned_boxes} SN`, p.closed && 'ditutup'].filter(Boolean).join(' · ')}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 grid grid-cols-[1fr_2fr] gap-2.5 border-t border-line bg-page p-3">
        <button type="button" onClick={onClose} className={ACT_SECONDARY}>Batal</button>
        <button type="button" onClick={doImport} disabled={busy || !preview || preview.length === 0} className={ACT_PRIMARY}>
          {busy && preview ? 'Menyimpan...' : `Import ${preview?.length || ''} dokumen`}
        </button>
      </div>
    </Modal>
  );
}
