'use client';
// View detail (Admin): tabel lengkap semua kedatangan dalam rentang tanggal, untuk mencari & menelusuri data.
// Tombol "Lihat" membuka panel detail yang sama dengan tampilan kartu.
import { DIRECTION_SHORT, MATERIAL_LABEL, fmtKoli, requiredGatePhotos } from '@/config/dockTimeslot';
import { fmtDate } from '@/config/reportShare';
import type { ArrivalItem } from '@/lib/dock/types';
import { CELL_HEAD, StatusWord } from '@/components/dcc/ui';
import { BTN_SECONDARY } from '@/components/ui/styles';
import { StatusBadge, timeWib } from './ui';

/** Selisih menit a -> b, "1j 05m" */
function dur(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b) return '';
  const m = Math.round((Date.parse(b) - Date.parse(a)) / 60000);
  if (!Number.isFinite(m) || m < 0) return '';
  return m >= 60 ? `${Math.floor(m / 60)}j ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}

/** Jam WIB, plus tanggal kalau beda hari dengan tanggal kedatangan */
function at(iso: string | null | undefined, arrivalDate: string) {
  if (!iso) return '';
  const d = new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  return d === arrivalDate ? timeWib(iso) : `${fmtDate(d)} ${timeWib(iso)}`;
}

const TH = 'p-2 whitespace-nowrap';
const TD = 'p-2 whitespace-nowrap';

export default function ArrivalsDetailTable({ rows, onOpen }: { rows: ArrivalItem[]; onOpen: (id: number) => void }) {
  return (
    <div className="max-h-[70vh] overflow-auto" tabIndex={0} role="region" aria-label="Tabel kedatangan">
      <table className="min-w-full text-note">
        <thead className="sticky top-0 z-10 bg-page">
          <tr className={CELL_HEAD}>
            <th className={`${TH} sticky left-0 bg-page`}>Aksi</th>
            <th className={TH}>Tanggal</th><th className={TH}>Antrian</th><th className={TH}>Status</th>
            <th className={TH}>No. Kendaraan</th><th className={TH}>Vendor</th><th className={TH}>Driver</th><th className={TH}>No. HP</th>
            <th className={TH}>Kegiatan</th><th className={TH}>Kontainer</th><th className={TH}>Seal</th><th className={TH}>DN</th>
            <th className={TH}>Rit</th><th className={TH}>Chamber / Dock</th><th className={TH}>Plan</th>
            <th className={TH}>Registrasi</th><th className={TH}>Gate OK</th><th className={TH}>Masuk dock</th><th className={TH}>Mulai</th>
            <th className={TH}>Selesai</th><th className={TH}>Keluar</th><th className={TH}>Lama proses</th><th className={TH}>Total di area</th>
            <th className={TH}>Total koli</th><th className={TH}>Foto</th><th className={TH}>Gate oleh</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const gateReq = requiredGatePhotos(!!r.container_no).length;
            const end = r.departed_at || r.cancelled_at;
            return (
              <tr key={r.id} className="border-b border-line hover:bg-soft">
                <td className={`${TD} sticky left-0 bg-page`}>
                  <button type="button" onClick={() => onOpen(r.id)} className={BTN_SECONDARY}>Lihat</button>
                </td>
                <td className={TD}>{fmtDate(r.arrival_date)}</td>
                <td className={`${TD} font-bold tabular-nums`}>{r.queue_no}</td>
                <td className={TD}><StatusBadge status={r.status} /></td>
                <td className={`${TD} font-extrabold`}>{r.vehicle_no}</td>
                <td className={`${TD} max-w-[180px] truncate`} title={r.vendor_name}>{r.vendor_name}</td>
                <td className={TD}>{r.driver_name}</td>
                <td className={TD}><a href={`tel:${r.driver_phone}`} className="inline-flex min-h-tap items-center underline underline-offset-4">{r.driver_phone}</a></td>
                <td className={TD}>{DIRECTION_SHORT[r.direction]} · {MATERIAL_LABEL[r.material]}</td>
                <td className={`${TD} font-mono`}>{r.container_no || '-'}</td>
                <td className={`${TD} font-mono`}>{r.seal_no || '-'}</td>
                <td className={`${TD} font-mono`}>{r.dn_no || '-'}</td>
                <td className={TD}>{r.trip_no ?? '-'}</td>
                <td className={TD}>{r.chamber ? `${r.chamber}${r.dock_no ? ` · ${r.dock_no}` : ''}` : '-'}</td>
                <td className={TD}>{r.plan ? `${fmtDate(r.plan.plan_date)}${r.planDayDiff ? ` (${r.planDayDiff > 0 ? '+' : ''}${r.planDayDiff}h)` : ''}` : <span className="text-mute">-</span>}</td>
                <td className={`${TD} tabular-nums`}>{timeWib(r.registered_at)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.gate_checked_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.docked_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.process_started_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.process_done_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(end, r.arrival_date)}{r.cancelled_at && ' (batal)'}</td>
                <td className={`${TD} tabular-nums`}>{dur(r.process_started_at, r.process_done_at)}</td>
                <td className={`${TD} tabular-nums`}>{dur(r.registered_at, end)}</td>
                <td className={`${TD} tabular-nums text-right`}>{r.total_koli != null ? fmtKoli(r.total_koli) : '-'}</td>
                <td className={TD}>
                  <StatusWord tone={r.gateMissing.length ? 'error' : 'success'}>Gate {gateReq - r.gateMissing.length}/{gateReq}</StatusWord>
                  <span className="text-mute"> · {r.photoCount} foto</span>
                </td>
                <td className={TD}>{r.gate_checked_by || '-'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
