'use client';
// Daftar dokumen inbound (Container + DN + Rit): cari, filter status, buka workspace
import { docPct, r2, type AsnSummary, type DocStatus } from '@/lib/inbound';
import { BTN_GHOST, BTN_PRIMARY, ProgressBar, SourceBadge, StatusBadge, TripBadge, fmtDate } from './shared';

type StatusFilter = DocStatus | 'ALL';

interface Props {
  docs: AsnSummary[];
  loading: boolean;
  q: string;
  status: StatusFilter;
  isAdmin: boolean;
  onQ: (v: string) => void;
  onStatus: (v: StatusFilter) => void;
  onOpen: (id: number) => void;
  onNew: () => void;
  onUpload: () => void;
  onRefresh: () => void;
}

const FILTERS: [StatusFilter, string][] = [['OPEN', 'Open'], ['CLOSED', 'Closed'], ['ALL', 'Semua']];

export default function DocList({ docs, loading, q, status, isAdmin, onQ, onStatus, onOpen, onNew, onUpload, onRefresh }: Props) {
  const chip = (active: boolean) => `px-3 min-h-9 rounded-full text-xs font-bold border ${active ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300'}`;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
        <div>
          <h1 className="text-lg font-extrabold text-gray-900">Inbound</h1>
          <p className="text-xs text-gray-500">Dokumen bongkaran per Container + DN. Pilih dokumen untuk scan SN &amp; receive WMS.</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && <button onClick={onUpload} className={BTN_GHOST}>⬆ Upload Excel</button>}
          <button onClick={onNew} className={BTN_PRIMARY}>＋ Input Manual</button>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-3 mb-3 space-y-2">
        <div className="flex gap-2">
          <input type="search" value={q} onChange={e => onQ(e.target.value)} placeholder="🔍 Cari no. container / DN..."
            className="flex-1 min-h-11 border-2 border-gray-300 rounded-lg px-3 font-semibold focus:outline-none focus:border-blue-600" />
          <button onClick={onRefresh} disabled={loading} className={BTN_GHOST} aria-label="Muat ulang">{loading ? '⏳' : '🔄'}</button>
        </div>
        <div className="flex gap-2">
          {FILTERS.map(([v, l]) => <button key={v} onClick={() => onStatus(v)} className={chip(status === v)}>{l}</button>)}
        </div>
      </div>

      {docs.length === 0 ? (
        <div className="bg-white rounded-lg border border-dashed border-gray-300 p-8 text-center">
          {loading ? <span className="text-gray-500">Memuat...</span> : (
            <>
              <div className="text-3xl mb-2">📄</div>
              <p className="font-bold text-gray-800">{q ? 'Tidak ada dokumen yang cocok.' : status === 'OPEN' ? 'Belum ada dokumen yang sedang dibongkar.' : 'Belum ada dokumen.'}</p>
              <p className="text-xs text-gray-500 mb-3">Truk datang? Input dari surat jalan yang dibawa driver lalu langsung scan SN.</p>
              <button onClick={onNew} className={BTN_PRIMARY}>＋ Input Manual</button>
            </>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {docs.map(d => {
            const pct = docPct(d);
            return (
              <li key={d.asn_id}>
                <button onClick={() => onOpen(d.asn_id)}
                  className="w-full text-left bg-white rounded-lg border border-gray-200 shadow-sm p-3 hover:border-blue-400 active:bg-blue-50 transition">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {d.container_no ? (
                        <>
                          <div className="font-mono font-extrabold text-base text-gray-900 truncate">{d.container_no}</div>
                          <div className="text-xs font-bold text-gray-700 truncate">DN {d.dn_no}</div>
                        </>
                      ) : (
                        <div className="font-extrabold text-base text-gray-900 truncate">ASN {d.asn_no}</div>
                      )}
                      <div className="text-[11px] text-gray-500 mt-0.5">{fmtDate(d.asn_date)} · {d.wh_id} · {d.lines} SKU</div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1 shrink-0">
                      <TripBadge trip={d.trip_no} />
                      <StatusBadge status={d.status} />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <ProgressBar pct={pct} className="h-2 flex-1" />
                    <span className={`text-xs font-extrabold tabular-nums ${pct >= 100 ? 'text-green-700' : 'text-gray-800'}`}>{pct}%</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">
                    <span className="tabular-nums"><strong>{r2(d.scanned_ct)}</strong> / {r2(d.expected_qty)} CT</span>
                    <span className="tabular-nums">WMS {d.received_boxes}/{d.scanned_boxes} SN</span>
                    {d.exception_boxes > 0 && <span className="text-orange-700 font-bold">⚠ {d.exception_boxes} exception</span>}
                    <span className="ml-auto"><SourceBadge source={d.input_source} legacy={!d.container_no} /></span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
