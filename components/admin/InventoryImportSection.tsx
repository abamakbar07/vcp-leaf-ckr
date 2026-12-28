/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/apiClient';
import { readFirstSheet } from '@/lib/excel';
import {
  asOfFromFilename, daysBetween, fmtDate, ibStaleness, loadFumigationLimit, parseInventoryRows, saveFumigationLimit,
  type IbImportResult, type SnapshotMeta,
} from '@/lib/inventory';
import { ACT_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '@/components/ui/styles';
import type { ToastType } from '@/components/ui/Toast';
import { Bar, DropZone, Figures, Flag, Notice, ROW, Section, TABLE, TABLE_BOX, THEAD } from './ui';

interface Props {
  notify: (msg: string, type?: ToastType) => void;
}

const CHUNK = 1000;
const nf = (n: number) => n.toLocaleString('id-ID');

export default function InventoryImportSection({ notify }: Props) {
  const [limit, setLimit] = useState(45);
  const [limitInput, setLimitInput] = useState('45');
  const [snaps, setSnaps] = useState<SnapshotMeta[]>([]);
  const [fileName, setFileName] = useState('');
  const [raw, setRaw] = useState<Record<string, any>[] | null>(null);
  const [asOf, setAsOf] = useState('');
  const [parsing, setParsing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; phase: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadSnaps = useCallback(async () => {
    try {
      const { snapshots } = await api<{ snapshots: SnapshotMeta[] }>('/api/admin/inventory/snapshots');
      setSnaps(snapshots);
    } catch (err: any) { notify(`⚠️ Gagal memuat riwayat IB: ${err.message}`, 'warning'); }
  }, [notify]);

  useEffect(() => {
    loadSnaps();
    loadFumigationLimit().then(n => { setLimit(n); setLimitInput(String(n)); });
  }, [loadSnaps]);

  const current = snaps.find(s => s.is_current) || null;
  const stale = ibStaleness(current?.as_of_date ?? null);

  const saveLimit = async () => {
    const n = parseInt(limitInput, 10);
    if (!(n > 0 && n <= 365)) return notify('⚠️ Batas hari harus 1 sampai 365.', 'warning');
    try { await saveFumigationLimit(n); setLimit(n); notify(`✅ Batas fumigasi diubah menjadi ${n} hari.`, 'success'); }
    catch (err: any) { notify(`❌ Gagal simpan: ${err.message}`, 'error'); }
  };

  const onFile = async (file: File) => {
    setParsing(true); setRaw(null);
    await new Promise(r => setTimeout(r, 30)); // beri kesempatan UI menampilkan "membaca file"
    try {
      const rows = await readFirstSheet(file);
      const test = parseInventoryRows(rows.slice(0, 1), todayFallback(), limit);
      if (test.missingHeaders.length > 0) {
        notify(`❌ Kolom wajib tidak ditemukan: ${test.missingHeaders.join(', ')}. Pakai export Inventory Balance dari WMS.`, 'error');
      } else {
        setRaw(rows); setFileName(file.name); setAsOf(asOfFromFilename(file.name));
      }
    } catch (err: any) { notify(`❌ Gagal membaca file: ${err.message}`, 'error'); }
    finally { setParsing(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const result: IbImportResult | null = useMemo(() => (raw && asOf ? parseInventoryRows(raw, asOf, limit) : null), [raw, asOf, limit]);

  const olderThanCurrent = !!(current && asOf && asOf < current.as_of_date);
  const canUpload = !!result && result.rows.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(asOf) && !uploading;

  const upload = async () => {
    if (!result || !canUpload) return;
    if (olderThanCurrent && !confirm(`File ini per ${fmtDate(asOf)}, LEBIH LAMA dari IB aktif (${fmtDate(current!.as_of_date)}). Tetap jadikan IB aktif?`)) return;
    setUploading(true);
    let snapId: number | null = null;
    try {
      setProgress({ done: 0, total: result.rows.length, phase: 'Membuat snapshot' });
      // uploaded_by dicatat server dari user yang login
      ({ id: snapId } = await api<{ id: number }>('/api/admin/inventory/snapshots', {
        method: 'POST', json: { as_of_date: asOf, source_file: fileName, row_count: result.rows.length },
      }));

      for (let i = 0; i < result.rows.length; i += CHUNK) {
        await api(`/api/admin/inventory/snapshots/${snapId}/rows`, { method: 'POST', json: { rows: result.rows.slice(i, i + CHUNK) } });
        setProgress({ done: Math.min(i + CHUNK, result.rows.length), total: result.rows.length, phase: 'Mengunggah baris IB' });
      }

      setProgress({ done: result.rows.length, total: result.rows.length, phase: 'Mengaktifkan snapshot' });
      await api(`/api/admin/inventory/snapshots/${snapId}/finalize`, { method: 'POST' });

      notify(`🎉 IB per ${fmtDate(asOf)} aktif (${nf(result.rows.length)} baris).`, 'success');
      setRaw(null); setFileName('');
      await loadSnaps();
    } catch (err: any) {
      // buang upload setengah jadi; IB aktif tidak berubah
      if (snapId) await api(`/api/admin/inventory/snapshots/${snapId}`, { method: 'DELETE' }).catch(() => undefined);
      notify(`❌ Upload IB gagal, IB aktif tidak berubah: ${err.message}`, 'error');
    } finally { setUploading(false); setProgress(null); }
  };

  return (
    <Section title="Inventory Balance" note="Stok, lokasi, dan tanggal fumigasi dari WMS. Scanner memakainya untuk cek fumigasi, jadi pakai file terbaru.">
      <Suspense fallback={<div className="py-4 text-mute">Memuat data IB...</div>}>
        {/* STATUS IB AKTIF */}
        {current ? (
          <div className="mb-4">
            <p className="text-body text-ink"><strong className="font-extrabold">IB aktif: per {fmtDate(current.as_of_date)}</strong> · {nf(current.row_count)} baris</p>
            <p className="break-words text-note text-mute">Diunggah {current.finalized_at ? new Date(current.finalized_at).toLocaleString('id-ID') : '-'} oleh {current.uploaded_by} · {current.source_file}</p>
            {stale.stale && <Notice tone="error" className="mt-2"><strong>IB sudah {stale.days} hari tidak di-update.</strong> Pengecekan fumigasi memakai data lama.</Notice>}
          </div>
        ) : <Notice tone="warning" className="mb-4"><strong>Belum ada IB aktif.</strong> Upload file IB di bawah.</Notice>}

        {/* IMPORT */}
        <DropZone inputRef={fileRef} onFiles={f => onFile(f[0])} disabled={parsing || uploading}
          label={parsing ? 'Membaca file...' : 'Pilih file Inventory Balance'}
          hint={parsing ? '±5-15 detik untuk 20 ribu baris' : 'Export Inventory Balance IB dari WMS (.xlsx, .xls, .csv), atau seret filenya ke sini'} />
        <p className="mt-2 text-note text-mute">Upload baru menggantikan IB aktif; 3 snapshot terakhir disimpan. Baris kosong di akhir file dilewati.</p>

        {result && (
          <div className="mt-4">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <p className="min-w-0 text-note text-mute">File: <strong className="break-all text-ink">{fileName}</strong></p>
              <div className="w-full sm:w-48">
                <label className={FIELD_LABEL} htmlFor="ib-asof">Data IB per tanggal</label>
                <input id="ib-asof" type="date" value={asOf} onChange={e => setAsOf(e.target.value)} className={FIELD} />
              </div>
            </div>

            <Figures className="mb-3" items={[
              { label: 'Baris', value: nf(result.rows.length) }, { label: 'SKU / LOT', value: nf(result.stats.skus) },
              { label: 'Stok tersedia (BOX)', value: nf(result.stats.availedTotal) }, { label: 'Tanpa tgl fumigasi', value: nf(result.stats.noDate) },
            ]} />

            <Notice tone="warning" className="mb-3">
              Pada tanggal {fmtDate(asOf)}, <strong>{nf(result.stats.overLimitAvailed)} BOX</strong> stok tersedia sudah berumur &gt; {limit} hari sejak fumigasi.
              {result.skipped > 0 && <span className="block text-mute">{result.skipped} baris tanpa SKU dilewati.</span>}
              {result.invalidDates > 0 && <span className="block font-bold text-bad-ink">{result.invalidDates} tanggal fumigasi tidak terbaca (dianggap kosong).</span>}
              {olderThanCurrent && <span className="block font-bold text-bad-ink">File ini lebih lama dari IB aktif ({fmtDate(current!.as_of_date)}).</span>}
            </Notice>

            <div className={`${TABLE_BOX} mb-3`}>
              <table className={TABLE}>
                <thead className={THEAD}><tr><th>Customer ID</th><th className="!text-right">Baris</th><th className="!text-right">Stok tersedia</th><th className="!text-right">Tanpa tgl fumigasi</th></tr></thead>
                <tbody className="tabular-nums">
                  {result.stats.byCustomer.map(c => (
                    <tr key={c.customer} className={ROW}><td className="font-bold">{c.customer}</td><td className="text-right">{nf(c.rows)}</td><td className="text-right">{nf(c.availed)}</td><td className="text-right">{nf(c.noDate)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            {progress && (
              <div className="mb-3" role="status">
                <p className="mb-1 text-note font-bold text-ink">{progress.phase}: {nf(progress.done)} / {nf(progress.total)}</p>
                <Bar pct={Math.round((progress.done / Math.max(1, progress.total)) * 100)} className="h-3" />
              </div>
            )}

            <button type="button" onClick={upload} disabled={!canUpload} className={ACT_PRIMARY}>
              {uploading ? 'Mengunggah...' : `Jadikan IB Aktif (${nf(result.rows.length)} baris)`}
            </button>
          </div>
        )}

        {/* BATAS FUMIGASI */}
        <div className="mt-6">
          <label className={FIELD_LABEL} htmlFor="ib-limit">Batas umur fumigasi sampai tanggal pengiriman (hari)</label>
          <div className="flex gap-2">
            <input id="ib-limit" type="number" min={1} max={365} value={limitInput} onChange={e => setLimitInput(e.target.value)} className={`${FIELD} !w-28`} />
            <button type="button" onClick={saveLimit} disabled={String(limit) === limitInput} className={BTN_SECONDARY}>Simpan batas</button>
          </div>
          <p className="mt-1 text-note text-mute">Boleh dipakai bila (tanggal pengiriman − tanggal fumigasi) ≤ batas. Sekarang: <strong className="text-ink">{limit} hari</strong>.</p>
        </div>

        {/* RIWAYAT */}
        {snaps.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-1 text-note font-extrabold text-ink">Riwayat snapshot</h3>
            <div className={TABLE_BOX}>
              <table className={TABLE}>
                <tbody>
                  {snaps.map(s => (
                    <tr key={s.id} className={ROW}>
                      <td className="font-bold">per {fmtDate(s.as_of_date)}</td><td>{nf(s.row_count)} baris</td>
                      <td>{s.is_current ? <Flag tone="success">Aktif</Flag> : <span className="text-mute">arsip ({daysBetween(s.as_of_date, current?.as_of_date ?? s.as_of_date)} hr lebih lama)</span>}</td>
                      <td className="text-mute">{s.finalized_at ? new Date(s.finalized_at).toLocaleString('id-ID') : '-'} · {s.uploaded_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Suspense>
    </Section>
  );
}

const todayFallback = () => new Date().toLocaleDateString('sv-SE');
