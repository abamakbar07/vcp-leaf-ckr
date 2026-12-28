'use client';
// Daftar dokumen inbound (Container + DN + Rit): cari, filter status, buka workspace
import { ChevronRight, FileSpreadsheet, Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/ui/Page';
import { docPct, r2, type AsnSummary, type DocStatus } from '@/lib/inbound';
import { BTN_GHOST, BTN_PRIMARY, Choice, ExceptionNote, INPUT, ProgressBar, StatusBadge, fmtDate, sourceText } from './shared';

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

const FILTERS: [StatusFilter, string][] = [['OPEN', 'Terbuka'], ['CLOSED', 'Ditutup'], ['ALL', 'Semua']];

export default function DocList({ docs, loading, q, status, isAdmin, onQ, onStatus, onOpen, onNew, onUpload, onRefresh }: Props) {
  return (
    <div>
      <PageHeader title="Inbound" description="Pilih dokumen bongkaran untuk scan SN dan receive WMS."
        actions={<>
          {isAdmin && <button type="button" onClick={onUpload} className={`${BTN_GHOST} max-sm:flex-1`}><FileSpreadsheet size={18} aria-hidden />Upload Excel</button>}
          <button type="button" onClick={onNew} className={`${BTN_PRIMARY} max-sm:flex-1`}><Plus size={18} aria-hidden />Input Manual</button>
        </>} />

      <div className="mb-3 flex flex-wrap gap-2">
        <input type="search" value={q} onChange={e => onQ(e.target.value)} placeholder="Cari no. container / DN" aria-label="Cari no. container / DN"
          className={`${INPUT} min-w-0 flex-1 basis-56 placeholder:font-normal placeholder:text-mute`} />
        <div className="flex gap-2 max-sm:w-full">
          <Choice label="Status dokumen" items={FILTERS} value={status} onChange={onStatus} className="flex-1" />
          <button type="button" onClick={onRefresh} disabled={loading} className={`${BTN_GHOST} min-w-12`} aria-label="Muat ulang"><RefreshCw size={20} aria-hidden className={loading ? 'motion-safe:animate-spin' : ''} /></button>
        </div>
      </div>

      {docs.length === 0 ? (
        <div className="border-t-[3px] border-ink bg-soft px-4 py-10 text-center" role="status">
          {loading ? <p className="text-body font-semibold">Memuat dokumen...</p> : (
            <>
              <p className="text-lead font-extrabold">{q ? 'Tidak ada dokumen yang cocok.' : status === 'OPEN' ? 'Belum ada dokumen yang sedang dibongkar.' : 'Belum ada dokumen.'}</p>
              <p className="mt-1 text-note text-mute">Truk datang? Input dari surat jalan yang dibawa driver, lalu langsung scan SN.</p>
            </>
          )}
        </div>
      ) : (
        <ul className="border-t-[3px] border-ink">
          {docs.map(d => {
            const pct = docPct(d);
            return (
              <li key={d.asn_id} className="border-b border-line">
                <button type="button" onClick={() => onOpen(d.asn_id)} className="flex w-full items-center gap-2 py-3 text-left hover:bg-soft">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className={`truncate text-lead font-extrabold ${d.container_no ? 'font-mono' : ''}`}>{d.container_no || `ASN ${d.asn_no}`}</span>
                      <StatusBadge status={d.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-note font-bold">
                      {d.container_no && <>DN {d.dn_no}</>}{d.trip_no ? <>{d.container_no ? ' · ' : ''}Rit {d.trip_no}</> : null}
                    </span>
                    <span className="block truncate text-note text-mute">{fmtDate(d.asn_date)} · {d.wh_id} · {d.lines} SKU · {sourceText(d.input_source, !d.container_no)}</span>
                    <span className="mt-2 flex items-center gap-3">
                      <ProgressBar pct={pct} className="flex-1" />
                      <span className={`w-12 text-right text-note font-extrabold tabular-nums ${pct > 100 ? 'text-bad-ink' : pct >= 100 ? 'text-ok-ink' : ''}`}>{pct}%</span>
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-note tabular-nums">
                      <span><strong>{r2(d.scanned_ct)}</strong> / {r2(d.expected_qty)} CT</span>
                      <span>WMS {d.received_boxes}/{d.scanned_boxes} SN</span>
                      {d.exception_boxes > 0 && <ExceptionNote>{d.exception_boxes} exception</ExceptionNote>}
                    </span>
                  </span>
                  <ChevronRight size={22} aria-hidden className="flex-none text-mute" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
