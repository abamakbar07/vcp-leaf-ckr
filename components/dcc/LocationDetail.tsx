'use client';
// Panel detail lokasi di dashboard DCC: status, angka hitungan terakhir, riwayat (hitung ulang/batal), daftar selisih.
import { useEffect, useState } from 'react';
import { api } from '@/lib/apiClient';
import { DCC_STATUS_LABEL, type DccCountDetail, type DccLocRow } from '@/lib/dcc';
import { VoidCountDialog } from './VoidCountDialog';
import { DccCard, ResultBadge, fmtDate, fmtDateTime, fmtNum, fmtPct, type Notify } from './ui';

interface HistRow { id: number; attempt_no: number; status: string; work_date: string; closed_by: string | null; started_by: string | null; accuracy: number | null; scanned_boxes: number; baseline_boxes: number; ib_as_of_date: string | null; void_reason: string | null }

export function LocationDetail({ loc, cycleId, canScan, onCount, notify, onChanged }: {
  loc: DccLocRow | null; cycleId: number | null; canScan: boolean; onCount: (locationId: string) => void;
  notify: Notify; onChanged: () => void;
}) {
  const [voiding, setVoiding] = useState(false);
  const [hist, setHist] = useState<HistRow[] | null>(null);
  const [detail, setDetail] = useState<DccCountDetail | null>(null);
  const [showItems, setShowItems] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHist(null); setDetail(null); setShowItems(false);
    if (!loc || !cycleId || !loc.in_cycle) return;
    let alive = true;
    api<{ rows: HistRow[] }>(`/api/dcc/history?cycle=${cycleId}&location=${encodeURIComponent(loc.location_id)}`)
      .then(d => { if (alive) setHist(d.rows); }).catch(() => { if (alive) setHist([]); });
    return () => { alive = false; };
  }, [loc, cycleId]);

  const loadItems = async () => {
    if (!loc?.count_id) return;
    setShowItems(true);
    try { setDetail((await api<{ count: DccCountDetail }>(`/api/dcc/counts/${loc.count_id}`)).count); } catch { setDetail(null); }
  };

  if (!loc) return <DccCard><p className="text-xs text-gray-500">Klik lokasi di heatmap untuk melihat detail.</p></DccCard>;

  const row = (a: string, b: React.ReactNode) => (
    <div className="flex justify-between gap-3 border-b border-gray-100 py-1 text-xs"><span className="text-gray-500">{a}</span><span className="text-right font-semibold text-gray-900">{b}</span></div>
  );
  const status = !loc.active ? 'Tidak aktif' : !loc.included ? 'Tidak ikut DCC' : !loc.in_cycle ? 'Tidak di siklus ini' : DCC_STATUS_LABEL[loc.status ?? 'BELUM'];

  return (
    <DccCard>
      <h3 className="break-all text-base font-extrabold text-gray-900">{loc.location_id}</h3>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${loc.status === 'SELESAI' ? 'bg-green-600 text-white' : loc.status === 'SEDANG' ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700'}`}>{status}</span>
        {loc.planned_date && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">Rencana {fmtDate(loc.planned_date)}</span>}
      </div>
      <div className="mt-2">
        {row('Denah / zone group', `${loc.layout} / ${loc.zone_group}`)}
        {row('Box di IB aktif', fmtNum(loc.ib_boxes))}
        {loc.status === 'SELESAI' && <>
          {row('Tanggal hitung', fmtDate(loc.work_date))}
          {row('Checker', loc.done_by || '-')}
          {row('Baseline', `${fmtNum(loc.baseline)} box (IB ${fmtDate(loc.ib_as_of_date)})`)}
          {row('Ter-scan', fmtNum(loc.scanned))}
          {row('Match', fmtNum(loc.n_match))}
          {row('Tidak ditemukan', fmtNum(loc.n_tidak_ditemukan))}
          {row('Beda lokasi', fmtNum(loc.n_beda_lokasi))}
          {row('Beda warehouse', fmtNum(loc.n_beda_wh))}
          {row('Tak dikenal', fmtNum(loc.n_tak_dikenal))}
          {row('Akurasi', fmtPct(loc.accuracy))}
        </>}
        {loc.status === 'SEDANG' && row('Ter-scan / baseline', `${fmtNum(loc.scanned)} / ${fmtNum(loc.baseline)}`)}
      </div>

      {canScan && loc.in_cycle && loc.active && (
        <button type="button" onClick={() => onCount(loc.location_id)} className="mt-3 min-h-10 w-full rounded-lg bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700">
          {loc.status === 'SEDANG' ? 'Lanjutkan hitung' : loc.status === 'SELESAI' ? 'Hitung ulang' : 'Mulai hitung'}
        </button>
      )}

      {canScan && loc.status === 'SEDANG' && loc.count_id && (
        <button type="button" onClick={() => setVoiding(true)} className="mt-2 min-h-10 w-full rounded-lg border border-red-300 bg-white px-3 text-xs font-bold text-red-700 hover:bg-red-50">Batalkan hitungan</button>
      )}
      <VoidCountDialog target={voiding && loc.count_id ? { countId: loc.count_id, locationId: loc.location_id } : null} notify={notify}
        onClose={() => setVoiding(false)} onDone={() => { setVoiding(false); onChanged(); }} />

      {loc.status === 'SELESAI' && loc.count_id && !showItems && (
        <button type="button" onClick={loadItems} className="mt-2 min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs font-bold text-gray-800 hover:bg-gray-100">Lihat daftar selisih</button>
      )}
      {showItems && (
        <div className="mt-2 max-h-72 overflow-y-auto">
          {!detail ? <p className="text-xs text-gray-400">Memuat...</p> : detail.items.length === 0 ? <p className="text-xs text-green-700">Tidak ada selisih.</p> : (
            <table className="w-full text-[11px]">
              <tbody>
                {detail.items.map(it => (
                  <tr key={it.serial_no} className="border-b border-gray-100 align-top">
                    <td className="py-1 pr-1 font-mono break-all">{it.serial_no}<div className="font-sans text-gray-500">{it.sku || ''}{it.ib_location_id && it.ib_location_id !== loc.location_id ? ` · IB: ${it.ib_location_id}` : ''}</div></td>
                    <td className="py-1 text-right"><ResultBadge result={it.result} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {hist && hist.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-[11px] font-bold text-gray-500">Riwayat hitung</div>
          {hist.map(h => (
            <div key={h.id} className="flex justify-between gap-2 border-b border-gray-100 py-1 text-[11px]">
              <span>#{h.attempt_no} · {fmtDate(h.work_date)} · {h.closed_by || h.started_by || '-'}</span>
              <span className="font-semibold">{h.status === 'VOID' ? `Batal${h.void_reason ? ` (${h.void_reason})` : ''}` : h.status === 'OPEN' ? 'Sedang' : `${fmtPct(h.accuracy === null ? null : Number(h.accuracy))} · ${h.scanned_boxes}/${h.baseline_boxes}`}</span>
            </div>
          ))}
        </div>
      )}
      {loc.done_at && <p className="mt-2 text-[10px] text-gray-400">Selesai {fmtDateTime(loc.done_at)}</p>}
    </DccCard>
  );
}
