'use client';
// Report moving: kesimpulan sesuai / tidak sesuai plan, progres per wave, rekap per baris, box bertanda, export Excel.
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '@/lib/apiClient';
import { writeWorkbook } from '@/lib/excel';
import { BTN_PRIMARY } from '@/components/ui/styles';
import { DccCard, Kpi, fmtDateTime, fmtNum, type Notify } from '@/components/dcc/ui';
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

  const tone = !v.ok ? 'border-red-200 bg-red-50 text-red-800' : job.scanned === 0 ? 'border-gray-200 bg-white text-gray-700' : 'border-green-200 bg-green-50 text-green-800';

  return (
    <div className="space-y-3">
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 sm:p-4 ${tone}`}>
        <div className="text-lg font-extrabold">{v.text}</div>
        <button type="button" disabled={busy || (!isPlan && job.scanned === 0)} onClick={() => void run()} className={BTN_PRIMARY}><Download size={14} aria-hidden /> {busy ? 'Menyiapkan...' : 'Download Excel'}</button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="Box di-scan" value={fmtNum(job.scanned)} sub={isPlan ? `dari ${fmtNum(job.plan_qty)} box plan` : undefined} />
        {isPlan && <Kpi label="Belum dipindah" value={fmtNum(remainingQty(lines))} sub="sisa qty plan" />}
        {isPlan && <Kpi label="Tidak sesuai plan" value={fmtNum(job.off_plan)} sub="box" />}
        <Kpi label="Perlu cek" value={fmtNum(job.to_check)} sub="box" />
      </div>

      {waves.length > 0 && (
        <DccCard title="Progres per wave">
          <div className="space-y-2">
            {waves.map(([w, p]) => (
              <div key={w} className="flex items-center gap-3 text-xs">
                <span className="w-16 shrink-0 font-bold">Wave {w}</span>
                <div className="h-2 min-w-0 flex-1 overflow-hidden rounded bg-gray-200"><div className="h-full bg-blue-600" style={{ width: `${p.qty ? (p.done / p.qty) * 100 : 0}%` }} /></div>
                <span className="w-24 shrink-0 text-right tabular-nums">{fmtNum(p.done)} / {fmtNum(p.qty)}</span>
              </div>
            ))}
          </div>
        </DccCard>
      )}

      <DccCard title={`Box yang bertanda (${fmtNum(job.off_plan + job.to_check)})`}>
        {flagged.length === 0 ? <p className="text-xs text-gray-500">Tidak ada box yang bertanda.</p> : (
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-[720px] text-xs">
              <thead className="sticky top-0 bg-white"><tr className="text-left text-gray-500"><th className="py-1 pr-2">SN</th><th className="pr-2">SKU</th><th className="pr-2">Tujuan plan</th><th className="pr-2">Tujuan aktual</th><th className="pr-2">Tanda</th><th>Operator</th></tr></thead>
              <tbody>
                {flagged.map(s => (
                  <tr key={s.id} className="border-t border-gray-100 align-top">
                    <td className="break-all py-1.5 pr-2 font-mono">{s.serial_no}</td>
                    <td className="pr-2">{s.sku ?? '-'}</td>
                    <td className="pr-2 font-mono">{s.plan_dest_location ?? '-'}</td>
                    <td className="pr-2 font-mono">{s.dest_location}</td>
                    <td className="py-1 pr-2"><MarkBadge mode={job.mode} flags={s.flags} /><div className="mt-0.5 text-[11px] text-gray-500">{s.flags.map(f => FLAG_LABEL[f]).join(', ')}{s.note ? ` · ${s.note}` : ''}</div></td>
                    <td className="py-1.5 text-gray-500">{s.scanned_by ?? '-'}<br />{fmtDateTime(s.scanned_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {job.off_plan + job.to_check > flagged.length && <p className="mt-1 text-[11px] text-gray-500">Menampilkan {fmtNum(flagged.length)} terbaru. Semua box ada di Excel.</p>}
      </DccCard>

      {isPlan && (
        <DccCard title="Rekap plan">
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full min-w-[720px] text-xs">
              <thead className="sticky top-0 bg-white"><tr className="text-left text-gray-500"><th className="py-1 pr-2">Wave</th><th className="pr-2">Asal</th><th className="pr-2">Tujuan</th><th className="pr-2">SKU</th><th className="pr-2 text-right">Plan</th><th className="pr-2 text-right">Aktual</th><th className="pr-2 text-right">Selisih</th><th>Status</th></tr></thead>
              <tbody>
                {lines.map(l => (
                  <tr key={lineKey(l)} className="border-t border-gray-100">
                    <td className="py-1.5 pr-2">{l.wave}</td>
                    <td className="pr-2 font-mono">{l.source_location ?? 'mana saja'}</td>
                    <td className="pr-2 font-mono">{l.dest_location}</td>
                    <td className="pr-2 font-bold">{l.sku}</td>
                    <td className="pr-2 text-right tabular-nums">{l.qty}</td>
                    <td className="pr-2 text-right tabular-nums">{l.done}</td>
                    <td className="pr-2 text-right tabular-nums">{l.done - l.qty}</td>
                    <td className={l.done === l.qty ? 'font-bold text-green-700' : l.done > l.qty ? 'font-bold text-red-700' : 'text-gray-600'}>{lineStatus(l)}</td>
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
