'use client';
// Report moving: kesimpulan sesuai / tidak sesuai plan, progres per wave, rekap per baris, box bertanda, export Excel.
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { writeWorkbook } from '@/lib/excel';
import { BTN_PRIMARY } from '@/components/ui/styles';
import { StatusIcon } from '@/components/ui/status';
import { LotStatus, ProgressBar } from '@/components/scanner/ScanStage';
import { CELL_HEAD, DccCard, Kpi, StatusWord, fmtDateTime, fmtNum, type Notify } from '@/components/dcc/ui';
import { FLAG_LABEL, lineKey, lineStatus, remainingQty, scanMark, verdict, type MovingDetail, type MovingExport } from '@/lib/moving';
import { MarkBadge } from './MarkBadge';

export function ReportTab({ detail, notify }: { detail: MovingDetail; notify: Notify }) {
  const { job, lines, flagged } = detail;
  const isPlan = job.mode === 'PLAN';
  const [busy, setBusy] = useState(false);
  const v = verdict(job, lines);
  const waves = useMemo(() => {
    const m = new Map<number, { qty: number; done: number }>();
    lines.filter(l => !l.removed).forEach(l => {
      const w = m.get(l.wave) ?? { qty: 0, done: 0 };
      w.qty += l.qty; w.done += Math.min(l.done, l.qty);
      m.set(l.wave, w);
    });
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [lines]);

  const run = async () => {
    setBusy(true);
    try {
      const d = await api<MovingExport>(`/api/moving/jobs/${job.id}/export`);
      await exportExcel(d);
    } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };

  const tone = !v.ok ? 'error' : job.scanned === 0 ? undefined : 'success';

  return (
    <div className="space-y-4">
      <div className={`flex flex-wrap items-center justify-between gap-3 border-l-8 bg-soft p-3 ${tone === 'error' ? 'border-bad' : tone ? 'border-ok' : 'border-mute'}`}>
        <p className={`flex min-w-0 items-center gap-3 text-title font-extrabold ${tone === 'error' ? 'text-bad-ink' : tone ? 'text-ok-ink' : ''}`}>{tone && <StatusIcon tone={tone} size={32} />}{v.text}</p>
        <button type="button" disabled={busy || (!isPlan && job.scanned === 0)} onClick={() => void run()} className={`${BTN_PRIMARY} min-h-12 max-sm:w-full`}><Download size={18} aria-hidden /> {busy ? 'Menyiapkan...' : 'Download Excel'}</button>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        <Kpi label="Box di-scan" value={fmtNum(job.scanned)} sub={isPlan ? `dari ${fmtNum(job.plan_qty)} box plan` : undefined} />
        {isPlan && <Kpi label="Belum dipindah" value={fmtNum(remainingQty(lines))} sub="sisa qty plan" />}
        {isPlan && <Kpi label="Tidak sesuai plan" value={fmtNum(job.off_plan)} sub="box" />}
        <Kpi label="Perlu cek" value={fmtNum(job.to_check)} sub="box" />
      </div>

      {waves.length > 0 && (
        <DccCard title="Progres per wave">
          {waves.map(([w, p]) => (
            <div key={w} className="flex items-center gap-3 py-1.5 text-body">
              <span className="w-18 shrink-0 font-bold">Wave {w}</span>
              <ProgressBar pct={p.qty ? (p.done / p.qty) * 100 : 0} className="min-w-0 flex-1" />
              <span className="w-24 shrink-0 text-right tabular-nums">{fmtNum(p.done)} / {fmtNum(p.qty)}</span>
            </div>
          ))}
        </DccCard>
      )}

      <DccCard title={`Box yang bertanda (${fmtNum(job.off_plan + job.to_check)})`}>
        {flagged.length === 0 ? <p className="text-note text-mute">Tidak ada box yang bertanda.</p> : (
          <ul className="max-h-[32rem] overflow-y-auto">
            {flagged.map(s => (
              <li key={s.id} className="grid gap-x-6 border-b border-line py-2 text-note sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="min-w-0">
                  <p className="font-mono font-bold [overflow-wrap:anywhere]">{s.serial_no}</p>
                  <p>{s.sku ?? '-'} · ke <b>{s.dest_location}</b>{s.plan_dest_location && s.plan_dest_location !== s.dest_location ? `, plan ${s.plan_dest_location}` : ''}</p>
                </div>
                <div className="min-w-0">
                  <MarkBadge mode={job.mode} flags={s.flags} />
                  <p>{s.flags.map(f => FLAG_LABEL[f]).join(', ')}{s.note ? ` · ${s.note}` : ''}</p>
                  <p className="text-mute">{s.scanned_by ?? '-'}, {fmtDateTime(s.scanned_at)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {job.off_plan + job.to_check > flagged.length && <p className="mt-2 text-note text-mute">Menampilkan {fmtNum(flagged.length)} terbaru. Semua box ada di Excel.</p>}
      </DccCard>

      {isPlan && (
        <DccCard title="Rekap plan">
          <div className="max-h-[60vh] overflow-auto" tabIndex={0} role="region" aria-label="Rekap plan">
            <table className="w-full min-w-[44rem] text-note tabular-nums">
              <thead className="sticky top-0 bg-page"><tr className={CELL_HEAD}><th className="py-1.5 pr-3">Tujuan</th><th className="pr-3">SKU</th><th className="pr-3 text-right">Aktual</th><th className="pr-3 text-right">Plan</th><th className="pr-3 text-right">Selisih</th><th className="pr-3">Status</th><th className="pr-3">Asal</th><th>Wave</th></tr></thead>
              <tbody>
                {lines.map(l => (
                  <tr key={lineKey(l)} className="border-b border-line">
                    <td className="py-2 pr-3 font-bold">{l.dest_location}</td>
                    <td className="pr-3">{l.sku}</td>
                    <td className="pr-3 text-right font-bold">{l.done}</td>
                    <td className="pr-3 text-right">{l.qty}</td>
                    <td className="pr-3 text-right">{l.done - l.qty}</td>
                    <td className="pr-3">{l.done > l.qty ? <StatusWord tone="error">{lineStatus(l)}</StatusWord> : <LotStatus tone={l.done === l.qty ? 'done' : l.done > 0 ? 'part' : 'open'}>{lineStatus(l)}</LotStatus>}</td>
                    <td className="pr-3">{l.source_location ?? 'mana saja'}</td>
                    <td>{l.wave}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DccCard>
      )}
    </div>
  );
}

async function exportExcel({ job, lines, scans, remaining }: MovingExport) {
  const isPlan = job.mode === 'PLAN';
  const scanRow = (s: MovingExport['scans'][number]) => ({
    'Serial No': s.serial_no, 'SKU': s.sku ?? '', 'Deskripsi': s.sku_desc ?? '', 'LOT': s.lotnum ?? '',
    'Lokasi Asal': s.source_location ?? '',
    ...(isPlan ? { 'Tujuan Plan': s.plan_dest_location ?? '' } : {}),
    'Tujuan Aktual': s.dest_location,
    'Tanda': scanMark(job.mode, s.flags), 'Keterangan': s.flags.map(f => FLAG_LABEL[f]).join(', '), 'Catatan': s.note ?? '',
    'Tujuan Sebelumnya': s.previous_dest ?? '', ...(isPlan ? { 'Versi Plan': s.plan_version ?? '' } : {}),
    'Operator': s.scanned_by ?? '', 'Waktu Scan': fmtDateTime(s.scanned_at),
  });
  const orEmpty = (rows: Record<string, unknown>[], text: string) => (rows.length ? rows : [{ Keterangan: text }]);
  const sheets = [
    ...(isPlan ? [{
      name: 'Rekap plan',
      rows: [
        ...lines.map(l => ({
          'Wave': l.wave, 'Source Location': l.source_location ?? '', 'New Location': l.dest_location, 'SKU': l.sku,
          'Qty (box)': l.qty, 'Qty aktual': l.done, 'Selisih': l.done - l.qty, 'Status': lineStatus(l),
        })),
        {},
        { 'Wave': 'Hasil', 'Source Location': verdict(job, lines).text },
      ],
    }] : []),
    { name: 'Detail SN', rows: orEmpty(scans.map(scanRow), 'Belum ada scan') },
    { name: 'Tidak sesuai', rows: orEmpty(scans.filter(s => s.flags.length).map(scanRow), 'Tidak ada box yang bertanda') },
    ...(isPlan ? [{
      name: 'Belum dipindah',
      rows: orEmpty(remaining.map(r => ({ 'Serial No': r.serial_no, 'SKU': r.sku, 'Deskripsi': r.sku_desc ?? '', 'Lokasi Asal': r.source_location ?? '', ...(job.plan_level === 'SN' ? { 'Tujuan Plan': r.dest_location ?? '' } : {}) })), 'Tidak ada'),
    }] : []),
  ];
  await writeWorkbook(sheets, `Moving_${job.name.replace(/[^\w-]+/g, '_').slice(0, 60)}_${new Date().toLocaleDateString('sv-SE')}.xlsx`);
}
