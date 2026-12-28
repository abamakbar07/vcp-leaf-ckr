'use client';
// Komponen dasar modul DCC (kartu, KPI, dialog konfirmasi, badge) + helper format & warna heatmap.
// Gaya: bagian dipisah garis tebal, bukan kartu; warna dari token (globals.css) sehingga tema gelap ikut.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ACT, ACT_SECONDARY } from '@/components/ui/styles';
import { StatusIcon, type StatusTone } from '@/components/ui/status';
import type { ToastType } from '@/components/ui/Toast';
import { useDialogScanGuard } from '@/components/scan/scanKeys';
import { DCC_RESULT_LABEL, type DccScanResult } from '@/lib/dcc';

export type Notify = (msg: string, type?: ToastType) => void;

export const fmtNum = (n: number | null | undefined) => (n === null || n === undefined ? '-' : n.toLocaleString('id-ID'));
export const fmtPct = (n: number | null | undefined) => (n === null || n === undefined ? '-' : `${n.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`);
export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00+07:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '-';
export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '-';

export function DccCard({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`border-t-[3px] border-ink bg-page pt-2 pb-4 ${className}`}>
      {(title || actions) && (
        <div className="mb-2 flex min-h-tap flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lead font-extrabold text-ink">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, sub, pct, tone = 'var(--ink)' }: { label: string; value: ReactNode; sub?: ReactNode; pct?: number; tone?: string }) {
  return (
    <div className="border-t border-mute bg-page py-2">
      <div className="text-note font-semibold text-mute">{label}</div>
      <div className="mt-0.5 text-head font-extrabold tabular-nums text-ink">{value}</div>
      {pct !== undefined && (
        <div className="my-1.5 h-2 overflow-hidden bg-track">
          <div className="h-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: tone }} />
        </div>
      )}
      {sub && <div className="text-note text-mute">{sub}</div>}
    </div>
  );
}

const TONE_INK: Record<StatusTone, string> = { success: 'text-ok-ink', error: 'text-bad-ink', warning: 'text-warn-ink' };

/** Status di dalam daftar: ikon + kata. Tanpa tone = netral (belum / tidak ada masalah). */
export function StatusWord({ tone, icon, children, className = '' }: { tone?: StatusTone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-start gap-1 text-note font-bold ${tone ? TONE_INK[tone] : 'text-mute'} ${className}`}>
      {(icon || tone) && <span className="flex h-[1lh] shrink-0 items-center">{icon ?? <StatusIcon tone={tone!} size={16} />}</span>}<span className="min-w-0">{children}</span>
    </span>
  );
}

/** Kotak setengah terisi = sedang berjalan */
export const HalfIcon = () => <span aria-hidden className="h-3 w-3 shrink-0 border-2 border-current bg-[linear-gradient(0deg,currentColor_50%,transparent_50%)]" />;
export const EmptyIcon = () => <span aria-hidden className="h-3 w-3 shrink-0 border-2 border-current" />;

/** Box yang tercatat sebagai selisih tetap tersimpan, jadi kuning; merah hanya untuk SN yang hilang */
export const RESULT_TONE: Record<DccScanResult, StatusTone | undefined> = {
  PENDING: undefined, MATCH: 'success', BEDA_LOKASI: 'warning', BEDA_WH: 'warning', TAK_DIKENAL: 'warning', TIDAK_DITEMUKAN: 'error', DUPLIKAT: 'warning',
};

export function ResultBadge({ result, className = '' }: { result: DccScanResult; className?: string }) {
  return <StatusWord tone={RESULT_TONE[result]} className={className}>{DCC_RESULT_LABEL[result]}</StatusWord>;
}

/** Tombol ikon di ujung baris daftar */
export const ICON_BTN = 'inline-flex h-11 w-11 shrink-0 items-center justify-center text-mute hover:bg-soft hover:text-bad-ink disabled:opacity-50';
export const CELL_HEAD = 'border-b-[3px] border-ink text-left text-note text-mute [&_th]:font-semibold';

/**
 * Kerangka layar scan: panel hasil + kolom scan di atas, daftar di bawahnya. Di layar lebar daftar pindah ke kanan dan panggung
 * scan menempel di kiri. Di HP pembungkus panggung harus "contents" supaya kolom scan (sticky) menempel sepanjang halaman.
 */
export function ScanLayout({ stage, children }: { stage: ReactNode; children?: ReactNode }) {
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)] lg:items-start lg:gap-8">
      <div className="contents lg:sticky lg:top-[var(--app-header-h)] lg:block">{stage}</div>
      <div className="min-w-0 space-y-4 px-3 pt-4 sm:px-4 lg:pl-0">{children}</div>
    </div>
  );
}

/** Baris atas layar kerja: kembali + nama pekerjaan, satu baris supaya kolom scan tetap terlihat di layar kecil */
export function BackBar({ label, onBack, children }: { label: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-1 border-b border-line pr-3">
      <button type="button" onClick={onBack} className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 px-3 text-note font-bold -outline-offset-4 hover:bg-soft"><ArrowLeft size={22} aria-hidden /><span className="max-sm:sr-only">{label}</span></button>
      {children}
    </div>
  );
}

/** Box di-scan saat dialog terbuka: tidak diproses, jadi operator harus tahu */
export function ScanIgnoredNote() {
  return <p role="alert" className="mt-3 flex items-center gap-3 bg-bad px-3 py-2 text-body font-bold text-on-status"><StatusIcon tone="error" size={28} />Box yang baru di-scan TIDAK diproses. Tutup pesan ini dulu, lalu scan ulang box itu.</p>;
}

interface ConfirmDialogProps {
  open: boolean; title: string; body?: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean;
  /** Isian wajib belum lengkap: tombol mati tanpa tulisan "Memproses..." */
  blocked?: boolean;
  onConfirm: () => void; onClose: () => void; children?: ReactNode;
  /** Box ter-scan ke kolom isian di children: buang teksnya dari isian (lihat dropScan) */
  onScanInField?: (scan: string) => void;
}

/** Buang barcode yang baru ter-scan di akhir isian */
export const dropScan = (scan: string) => (v: string) => (v.endsWith(scan) ? v.slice(0, -scan.length) : v);

/** Dialog konfirmasi (pengganti window.confirm, supaya jelas di HP & RF) */
export function ConfirmDialog({ open, ...p }: ConfirmDialogProps) {
  return open ? <ConfirmBox {...p} /> : null;
}

function ConfirmBox({ title, body, confirmLabel, danger, busy, blocked, onConfirm, onClose, children, onScanInField }: Omit<ConfirmDialogProps, 'open'>) {
  // Fokus di kotak dialog, bukan di tombol: scanner mengirim Enter di akhir barcode. Hanya saat dibuka, supaya
  // kursor tidak lompat dari kolom isian di setiap ketikan.
  const ref = useRef<HTMLDivElement>(null);
  const [ignored, setIgnored] = useState(false);
  useDialogScanGuard(true, {
    onCancel: onClose, onScanIgnored: () => setIgnored(true),
    onScanInField: onScanInField && (scan => { onScanInField(scan); setIgnored(true); }),
  });
  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
  }, []);
  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" data-dialog role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div ref={ref} tabIndex={-1} className="max-h-[92vh] w-full max-w-md overflow-y-auto border-t-4 border-ink bg-page p-4 text-ink outline-none" onClick={e => e.stopPropagation()}>
        <h3 className="text-title font-extrabold">{title}</h3>
        {body && <div className="mt-2 text-body">{body}</div>}
        {children}
        {ignored && <ScanIgnoredNote />}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button type="button" onClick={onClose} className={ACT_SECONDARY}>Kembali</button>
          <button type="button" disabled={busy || blocked} onClick={onConfirm}
            className={`${ACT} ${danger ? 'bg-bad text-on-status' : 'bg-ink text-page'}`}>
            {busy ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Warna heatmap
// ---------------------------------------------------------------------------------------------

export type HeatMode = 'status' | 'akurasi' | 'selisih' | 'isi';

export const HEAT_MODE_LABEL: Record<HeatMode, string> = { status: 'Status', akurasi: 'Akurasi', selisih: 'Selisih', isi: 'Isi lokasi' };

export const HEAT = {
  gray: '#e5e7eb',
  green: '#4caf50',
  yellow: '#f5d76e',
  orange: '#f6a05a',
  red: '#e8453c',
  white: '#ffffff',
};

/** Sel yang sedang dihitung: setengah terisi, terbaca tanpa membedakan warna */
export const HEAT_HALF = `linear-gradient(0deg, #ffc233 50%, ${HEAT.white} 50%)`;

/** Gradasi hijau -> kuning -> merah seperti heatmap manual (t = 0..1) */
export function heatGradient(t: number): string {
  const s = [[76, 175, 80], [165, 207, 106], [245, 215, 110], [246, 160, 90], [232, 69, 60]];
  const x = Math.max(0, Math.min(1, t)) * 4;
  const i = Math.min(3, Math.floor(x));
  const f = x - i;
  return `rgb(${s[i].map((v, k) => Math.round(v + (s[i + 1][k] - v) * f)).join(',')})`;
}

export function accuracyColor(acc: number | null): string {
  if (acc === null) return HEAT.gray;
  if (acc >= 98) return HEAT.green;
  if (acc >= 90) return HEAT.yellow;
  if (acc >= 80) return HEAT.orange;
  return HEAT.red;
}

/** Kapasitas default per lokasi untuk mode Isi lokasi (box) */
export const DEFAULT_CAPACITY = 100;

/** [isi kotak (CSS background), keterangan] */
export const HEAT_LEGEND: Record<HeatMode, [string, string][]> = {
  status: [[HEAT.gray, 'Belum (kosong)'], [HEAT_HALF, 'Sedang (setengah terisi)'], [HEAT.green, 'Selesai (penuh), angka = box ter-scan']],
  akurasi: [[HEAT.green, '≥ 98%'], [HEAT.yellow, '90–98%'], [HEAT.orange, '80–90%'], [HEAT.red, '< 80%'], [HEAT.gray, 'Belum dihitung']],
  selisih: [[HEAT.white, '0 selisih'], [heatGradient(0.45), 'sedikit'], [HEAT.red, 'banyak SN selisih'], [HEAT.gray, 'Belum dihitung']],
  isi: [[heatGradient(0), 'kosong'], [heatGradient(0.5), `± ${DEFAULT_CAPACITY / 2} box`], [heatGradient(1), `≥ ${DEFAULT_CAPACITY} box`]],
};
