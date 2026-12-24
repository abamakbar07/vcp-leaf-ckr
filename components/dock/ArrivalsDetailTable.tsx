'use client';
// View detail (Admin): tabel lengkap semua kedatangan dalam rentang tanggal, untuk mencari & menelusuri data.
// Tombol "Lihat" membuka panel detail yang sama dengan tampilan kartu.
import { DIRECTION_SHORT, MATERIAL_LABEL, fmtKoli, requiredGatePhotos } from '@/config/dockTimeslot';
import { fmtDate } from '@/config/reportShare';
import type { ArrivalItem } from '@/lib/dock/types';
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

const TH = 'p-2 text-left font-bold whitespace-nowrap';
const TD = 'p-2 align-top whitespace-nowrap';

export default function ArrivalsDetailTable({ rows, onOpen }: { rows: ArrivalItem[]; onOpen: (id: number) => void }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-auto max-h-[70vh]">
      <table className="min-w-full text-xs">
        <thead className="sticky top-0 z-10 bg-gray-100 text-gray-700 shadow-sm">
          <tr>
            <th className={`${TH} sticky left-0 bg-gray-100`}>Aksi</th>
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
              <tr key={r.id} className="border-t border-gray-100 hover:bg-indigo-50/50">
                <td className={`${TD} sticky left-0 bg-white`}>
                  <button type="button" onClick={() => onOpen(r.id)} className="min-h-8 px-2 rounded-md bg-indigo-700 text-white font-bold">👁 Lihat</button>
                </td>
                <td className={TD}>{fmtDate(r.arrival_date)}</td>
                <td className={`${TD} font-bold tabular-nums`}>{r.queue_no}</td>
                <td className={TD}><StatusBadge status={r.status} /></td>
                <td className={`${TD} font-extrabold`}>{r.vehicle_no}</td>
                <td className={`${TD} max-w-[180px] truncate`} title={r.vendor_name}>{r.vendor_name}</td>
                <td className={TD}>{r.driver_name}</td>
                <td className={TD}><a href={`tel:${r.driver_phone}`} className="underline">{r.driver_phone}</a></td>
                <td className={TD}>{DIRECTION_SHORT[r.direction]} · {MATERIAL_LABEL[r.material]}</td>
                <td className={`${TD} font-mono`}>{r.container_no || '-'}</td>
                <td className={`${TD} font-mono`}>{r.seal_no || '-'}</td>
                <td className={`${TD} font-mono`}>{r.dn_no || '-'}</td>
                <td className={TD}>{r.trip_no ?? '-'}</td>
                <td className={TD}>{r.chamber ? `${r.chamber}${r.dock_no ? ` · ${r.dock_no}` : ''}` : '-'}</td>
                <td className={TD}>{r.plan ? `${fmtDate(r.plan.plan_date)}${r.planDayDiff ? ` (${r.planDayDiff > 0 ? '+' : ''}${r.planDayDiff}h)` : ''}` : <span className="text-gray-400">-</span>}</td>
                <td className={`${TD} tabular-nums`}>{timeWib(r.registered_at)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.gate_checked_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.docked_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.process_started_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(r.process_done_at, r.arrival_date)}</td>
                <td className={`${TD} tabular-nums`}>{at(end, r.arrival_date)}{r.cancelled_at && <span className="text-red-700"> (batal)</span>}</td>
                <td className={`${TD} tabular-nums`}>{dur(r.process_started_at, r.process_done_at)}</td>
                <td className={`${TD} tabular-nums`}>{dur(r.registered_at, end)}</td>
                <td className={`${TD} tabular-nums text-right`}>{r.total_koli != null ? fmtKoli(r.total_koli) : '-'}</td>
                <td className={TD}>
                  <span className={r.gateMissing.length ? 'text-red-700 font-bold' : 'text-green-700 font-bold'}>Gate {gateReq - r.gateMissing.length}/{gateReq}</span>
                  <span className="text-gray-500"> · 📷 {r.photoCount}</span>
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
