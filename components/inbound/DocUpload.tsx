'use client';
// Upload Excel dokumen inbound (Admin): satu file boleh berisi banyak Container + DN
import { useRef, useState } from 'react';
import Modal from '@/components/scanner/Modal';
import { readFirstSheet, writeWorkbook } from '@/lib/excel';
import { DOC_TEMPLATE, parseDocRows, type ParsedUpload } from '@/lib/inbound';
import { ApiError, BTN_GHOST, BTN_PRIMARY, INPUT, LABEL, WH_KEY, inboundApi, todayWib, type Notify } from './shared';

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
    <Modal wide title="⬆ Upload Dokumen Inbound" onClose={onClose} accent="border-amber-500">
      <p className="text-xs text-gray-500 mb-3">
        Satu file boleh berisi banyak dokumen. Baris dikelompokkan per <strong>Container + DN</strong>; kolom wajib: <em>Tanggal, Container No, DN No, Rit, SKU, Qty (BOX)</em>.
        Container + DN yang sudah ada = <strong>revisi</strong> (SKU diganti, scan SN tetap aman).
      </p>

      <div className="flex flex-wrap items-end gap-2 mb-3">
        <div className="flex-1 min-w-40">
          <label className={LABEL}>WHID default</label>
          <input list="inboundWhUpload" value={wh} onChange={e => setWh(e.target.value.toUpperCase())} placeholder="mis. HMS" className={INPUT} />
          <datalist id="inboundWhUpload">{whOptions.map(w => <option key={w} value={w} />)}</datalist>
        </div>
        <button onClick={() => writeWorkbook([{ name: 'Inbound', rows: DOC_TEMPLATE }], 'Template_Inbound_Container_DN.xlsx')} className={`${BTN_GHOST} min-h-11`}>📥 Template</button>
      </div>

      <div onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
        className="border-2 border-dashed border-amber-500 bg-amber-50 rounded-lg p-5 text-center cursor-pointer font-bold text-gray-800 hover:bg-amber-100">
        📁 {fileName ? `${fileName} · klik untuk ganti file` : 'Drag & drop / klik untuk pilih file Excel'}
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
      </div>

      {parsed && !parsed.hasDocColumns && parsed.docs.length > 0 && !parsed.rowErrors.length && (
        <div className="mt-3 p-3 rounded-lg border border-blue-200 bg-blue-50">
          <p className="text-xs font-semibold text-blue-900 mb-2">File tidak punya kolom Container/DN (format export WMS lama). Semua baris ({parsed.docs[0].items.length} SKU) dianggap satu dokumen: isi referensinya di bawah.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="col-span-2"><label className={LABEL}>No. Container *</label><input value={single.container_no} onChange={e => editSingle(s => ({ ...s, container_no: e.target.value.toUpperCase() }))} className={`${INPUT} font-mono`} /></div>
            <div className="col-span-2"><label className={LABEL}>No. DN *</label><input value={single.dn_no} onChange={e => editSingle(s => ({ ...s, dn_no: e.target.value.toUpperCase() }))} className={`${INPUT} font-mono`} /></div>
            <div><label className={LABEL}>Rit</label><input value={single.trip_no} inputMode="numeric" placeholder="Kosong = belum tahu" onChange={e => editSingle(s => ({ ...s, trip_no: e.target.value.replace(/\D/g, '') }))} className={INPUT} /></div>
            <div><label className={LABEL}>Tanggal *</label><input type="date" value={single.doc_date} onChange={e => editSingle(s => ({ ...s, doc_date: e.target.value }))} className={INPUT} /></div>
            <div className="col-span-2 flex items-end"><button onClick={() => check(parsed)} disabled={busy} className={`${BTN_PRIMARY} w-full min-h-11`}>{busy ? '⏳' : 'Cek dokumen'}</button></div>
          </div>
        </div>
      )}

      {message && (
        <div className="mt-3 p-2 rounded-md bg-red-50 border border-red-200 text-red-800 text-xs">
          <div className="font-bold">❌ {message}</div>
          {errors.length > 0 && (
            <ul className="mt-1 max-h-40 overflow-auto list-disc pl-5 space-y-0.5">
              {errors.map((e, i) => <li key={i}><strong>Baris {e.row}:</strong> {e.error}</li>)}
            </ul>
          )}
        </div>
      )}

      {busy && !preview && <p className="mt-3 text-center text-xs text-gray-500">⏳ Memeriksa dokumen...</p>}

      {preview && (
        <div className="mt-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mb-2">
            <span><strong>{preview.length}</strong> dokumen</span>
            <span className="text-green-700"><strong>{preview.filter(p => p.status === 'BARU').length}</strong> baru</span>
            <span className="text-orange-700"><strong>{preview.filter(p => p.status === 'REVISI').length}</strong> revisi</span>
          </div>
          {revisedWithScans > 0 && (
            <div className="mb-2 p-2 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">⚠️ {revisedWithScans} dokumen revisi sudah punya scan SN. SKU-nya akan diganti sesuai file; scan tetap tersimpan.</div>
          )}
          <div className="max-h-72 overflow-auto border border-gray-200 rounded-md">
            <table className="w-full text-xs whitespace-nowrap">
              <thead className="bg-gray-900 text-white sticky top-0">
                <tr><th className="p-2 text-left">Container</th><th className="p-2 text-left">DN</th><th className="p-2 text-left">Rit</th><th className="p-2 text-left">Tanggal</th><th className="p-2 text-left">WH</th><th className="p-2 text-right">SKU</th><th className="p-2 text-right">BOX</th><th className="p-2 text-left">Status</th></tr>
              </thead>
              <tbody>
                {preview.map(p => (
                  <tr key={`${p.wh_id}|${p.container_no}|${p.dn_no}`} className="border-b">
                    <td className="p-2 font-mono font-bold">{p.container_no}</td><td className="p-2 font-mono">{p.dn_no}</td><td className="p-2">{p.trip_no ?? '-'}</td>
                    <td className="p-2">{p.doc_date}</td><td className="p-2">{p.wh_id}</td><td className="p-2 text-right">{p.skus}</td><td className="p-2 text-right font-bold">{p.boxes}</td>
                    <td className="p-2">
                      <span className={`px-2 py-0.5 rounded font-bold ${p.status === 'BARU' ? 'bg-green-100 text-green-900' : 'bg-orange-100 text-orange-900'}`}>{p.status}</span>
                      {p.scanned_boxes > 0 && <span className="ml-1 text-[10px] text-gray-500">{p.scanned_boxes} SN</span>}
                      {p.closed && <span className="ml-1 text-[10px] text-gray-500">closed</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="sticky bottom-0 -mx-4 -mb-4 mt-4 p-3 bg-white border-t border-gray-200 flex gap-2">
        <button onClick={onClose} className={`${BTN_GHOST} min-h-12`}>Batal</button>
        <button onClick={doImport} disabled={busy || !preview || preview.length === 0} className={`${BTN_PRIMARY} min-h-12 flex-1 text-sm`}>
          {busy && preview ? '⏳ Menyimpan...' : `💾 Import ${preview?.length || ''} dokumen`}
        </button>
      </div>
    </Modal>
  );
}
