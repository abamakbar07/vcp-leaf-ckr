'use client';
// Panel detail lokasi di dashboard DCC: status, angka hitungan terakhir, riwayat (hitung ulang/batal), daftar selisih.
import { useEffect, useState } from 'react';
import { api } from '@/lib/apiClient';
import { DCC_STATUS_LABEL, type DccCountDetail, type DccLocRow } from '@/lib/dcc';
import { VoidCountDialog } from './VoidCountDialog';
import { ACT_PRIMARY, BTN, BTN_SECONDARY } from '@/components/ui/styles';
import { LotStatus } from '@/components/scanner/ScanStage';
import { ResultBadge, StatusWord, fmtDate, fmtDateTime, fmtNum, fmtPct, type Notify } from './ui';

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

  if (!loc) return <p className="border-t-[3px] border-ink py-3 text-body text-mute">Pilih lokasi di denah untuk melihat detail.</p>;

  const row = (a: string, b: React.ReactNode) => (
    <div className="flex justify-between gap-3 border-b border-line py-1.5 text-note"><span className="text-mute">{a}</span><span className="text-right font-bold">{b}</span></div>
  );
  const status = !loc.active ? 'Tidak aktif' : !loc.included ? 'Tidak ikut DCC' : !loc.in_cycle ? 'Tidak di siklus ini' : DCC_STATUS_LABEL[loc.status ?? 'BELUM'];

  return (
    <section>
      <h3 className="text-lead font-extrabold [overflow-wrap:anywhere]">{loc.location_id}</h3>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <LotStatus tone={loc.status === 'SELESAI' ? 'done' : loc.status === 'SEDANG' ? 'part' : 'open'}>{status}</LotStatus>
        {loc.planned_date && <StatusWord>Rencana {fmtDate(loc.planned_date)}</StatusWord>}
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
        <button type="button" onClick={() => onCount(loc.location_id)} className={`${ACT_PRIMARY} mt-3`}>
          {loc.status === 'SEDANG' ? 'Lanjutkan hitung' : loc.status === 'SELESAI' ? 'Hitung ulang' : 'Mulai hitung'}
        </button>
      )}

      {canScan && loc.status === 'SEDANG' && loc.count_id && (
        <button type="button" onClick={() => setVoiding(true)} className={`${BTN} mt-2 w-full border border-bad-ink text-bad-ink hover:bg-soft`}>Batalkan hitungan</button>
      )}
      <VoidCountDialog target={voiding && loc.count_id ? { countId: loc.count_id, locationId: loc.location_id } : null} notify={notify}
        onClose={() => setVoiding(false)} onDone={() => { setVoiding(false); onChanged(); }} />

      {loc.status === 'SELESAI' && loc.count_id && !showItems && (
        <button type="button" onClick={loadItems} className={`${BTN_SECONDARY} mt-2 w-full`}>Lihat daftar selisih</button>
      )}
      {showItems && (
        <div className="mt-3 max-h-80 overflow-y-auto border-t border-ink">
          {!detail ? <p className="py-3 text-note text-mute">Memuat...</p> : detail.items.length === 0 ? <StatusWord tone="success" className="py-3">Tidak ada selisih.</StatusWord> : (
            <ul>
              {detail.items.map(it => (
                <li key={it.serial_no} className="border-b border-line py-1.5 text-note">
                  <p className="font-mono font-bold [overflow-wrap:anywhere]">{it.serial_no}</p>
                  <p className="flex flex-wrap gap-x-3"><ResultBadge result={it.result} /><span className="text-mute">{it.sku || ''}{it.ib_location_id && it.ib_location_id !== loc.location_id ? ` · IB: ${it.ib_location_id}` : ''}</span></p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {hist && hist.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 text-note font-bold">Riwayat hitung</div>
          {hist.map(h => (
            <div key={h.id} className="flex justify-between gap-2 border-b border-line py-1.5 text-note">
              <span>#{h.attempt_no} · {fmtDate(h.work_date)} · {h.closed_by || h.started_by || '-'}</span>
              <span className="text-right font-bold">{h.status === 'VOID' ? `Batal${h.void_reason ? ` (${h.void_reason})` : ''}` : h.status === 'OPEN' ? 'Sedang' : `${fmtPct(h.accuracy === null ? null : Number(h.accuracy))} · ${h.scanned_boxes}/${h.baseline_boxes}`}</span>
            </div>
          ))}
        </div>
      )}
      {loc.done_at && <p className="mt-2 text-note text-mute">Selesai {fmtDateTime(loc.done_at)}</p>}
    </section>
  );
}
