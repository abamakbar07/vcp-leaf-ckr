'use client';
import './surat-jalan.css';
import { fmtKg, fmtLongDateId, sjTotals, type SjLine } from '@/lib/suratJalan';
import { fmtQty } from '@/lib/sku';

export interface SjHeader {
  city: string;
  date: string;        // YYYY-MM-DD
  toName: string;      // "Kepada Yth" baris 1 (nama penerima)
  toAddress: string;   // baris tambahan (opsional)
  poRef: string;       // PO yang dicetak (default nomor PO, bisa diberi prefix/suffix manual)
  eta: string;         // jam kedatangan order (arrival_time), HH:mm
  soNo: string;
  vehicle: string;
  sealNo: string;
  note: string;
  driverName: string;
  receiverName: string;
  senderName: string;
}

export interface SjOptions {
  showType: boolean;
  showQty: boolean;
  showTotals: boolean;
}

interface Props {
  header: SjHeader;
  options: SjOptions;
  lines: SjLine[];
  /** nomor DN (dari email order) yang dicetak di header */
  dnNumbers?: string[];
}

export default function SuratJalanSheet({ header: h, options: o, lines, dnNumbers = [] }: Props) {
  const totals = sjTotals(lines);
  const leadCols = o.showType ? 3 : 2; // NO, SKU, (TYPE)
  const colSpanLabel = leadCols + 2;   // sampai kolom PM RUN
  return (
    <div className="sj-sheet" id="sj-sheet">
      <div className="sj-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assa-logo.jpg" alt="ASSA" className="sj-logo" />
        <div className="sj-city">{h.city ? `${h.city}, ` : ''}{fmtLongDateId(h.date)}</div>
      </div>

      <div className="sj-to">
        <div><b>Kepada Yth</b></div>
        {h.toName && <div>{h.toName}</div>}
        {h.toAddress && <div style={{ whiteSpace: 'pre-wrap' }}>{h.toAddress}</div>}
        <div>PO : {h.poRef}</div>
        {h.eta && <div>ETA : {h.eta}</div>}
        {dnNumbers.length > 0 && <div>DN : {dnNumbers.join(', ')}</div>}
      </div>

      <div className="sj-title">
        <h1>SURAT JALAN</h1>
        {h.soNo && <div>SO : {h.soNo}</div>}
      </div>

      <div className="sj-meta">
        <div>No Kendaraan : {h.vehicle || '-'}</div>
        <div>Seal No : <span className="sj-line">{h.sealNo}</span></div>
      </div>

      <table className="sj-table">
        <thead>
          <tr>
            <th style={{ width: '7%' }}>NO</th>
            <th>SKU</th>
            {o.showType && <th>TYPE MATERIAL</th>}
            <th>CASE NO</th>
            <th>PM RUN</th>
            <th>QTY KG</th>
            {o.showQty && <th>QTY (CT)</th>}
            <th>QTY CASE</th>
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 && (
            <tr><td colSpan={leadCols + 4 + (o.showQty ? 1 : 0)}>Belum ada data scan untuk PO / RIT ini.</td></tr>
          )}
          {lines.map((l, i) => (
            <tr key={l.id}>
              <td>{i + 1}</td>
              <td>{l.sku}</td>
              {o.showType && <td>{l.type || '-'}</td>}
              <td>{l.caseNo}</td>
              <td>{l.pmRun}</td>
              <td>{fmtKg(l.netKg)}</td>
              {o.showQty && <td>{fmtQty(l.qty)}</td>}
              <td>1 BOX</td>
            </tr>
          ))}
        </tbody>
        {o.showTotals && lines.length > 0 && (
          <tfoot>
            <tr>
              <td colSpan={colSpanLabel} className="sj-left">TOTAL</td>
              <td>{fmtKg(totals.kg)}</td>
              {o.showQty && <td>{fmtQty(totals.qty)}</td>}
              <td>{totals.boxes} BOX</td>
            </tr>
          </tfoot>
        )}
      </table>

      <div className="sj-note">Note : {h.note}</div>

      <div className="sj-sign">
        {[
          { title: 'Driver', name: h.driverName },
          { title: 'Penerima', name: h.receiverName },
          { title: 'Hormat Kami', name: h.senderName },
        ].map(s => (
          <div key={s.title}>
            <div>{s.title}</div>
            <div className="sj-space" />
            <div className="sj-who"><i>(</i><span>{s.name}</span><i>)</i></div>
          </div>
        ))}
      </div>
    </div>
  );
}
