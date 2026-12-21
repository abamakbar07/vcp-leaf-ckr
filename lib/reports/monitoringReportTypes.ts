// lib/reports/monitoringReportTypes.ts - tipe data Report Monitoring Terpadu (dipakai server + browser).
// Layout mengikuti template "EVIDENCE MONITORING MATERIAL" (Template_Monitoring_Terpadu_SERRICO.xlsx).

export interface MonitoringPhoto {
  url: string;
  label: string;
  takenAt: string | null; // ISO
}

/** Slot foto sesuai kolom template (urutan = urutan kolom di Excel & nomor file di ZIP) */
export const MONITORING_PHOTO_SLOTS = [
  { key: 'prepMori', group: 'MONITORING Preparation', label: 'Kain Mori', file: 'Preparation_Kain_Mori' },
  { key: 'prepOut', group: 'MONITORING Preparation', label: 'Serrico Luar', file: 'Preparation_Serrico_Luar' },
  { key: 'prepIn', group: 'MONITORING Preparation', label: 'Serrico Dalam', file: 'Preparation_Serrico_Dalam' },
  { key: 'preMori', group: 'MONITORING sebelum loading', label: 'Kain Mori', file: 'SebelumLoading_Kain_Mori' },
  { key: 'preOut', group: 'MONITORING sebelum loading', label: 'Serrico Luar', file: 'SebelumLoading_Serrico_Luar' },
  { key: 'preIn', group: 'MONITORING sebelum loading', label: 'Serrico Dalam', file: 'SebelumLoading_Serrico_Dalam' },
  { key: 'beforeOut', group: 'sebelum loading', label: 'Serrico Luar', file: 'Armada_Sebelum_Serrico_Luar' },
  { key: 'beforeIn', group: 'sebelum loading', label: 'Serrico Dalam', file: 'Armada_Sebelum_Serrico_Dalam' },
  { key: 'beforeOther', group: 'sebelum loading', label: 'Foto lainnya', file: 'Armada_Sebelum_Lainnya' },
  { key: 'afterOut', group: 'setelah loading', label: 'Serrico Luar', file: 'Armada_Setelah_Serrico_Luar' },
  { key: 'afterIn', group: 'setelah loading', label: 'Serrico Dalam', file: 'Armada_Setelah_Serrico_Dalam' },
  { key: 'afterOther', group: 'setelah loading', label: 'Foto lainnya', file: 'Armada_Setelah_Lainnya' },
] as const;

export type MonitoringPhotoSlot = (typeof MONITORING_PHOTO_SLOTS)[number]['key'];

export interface MonitoringReportRow {
  date: string;       // tanggal order (YYYY-MM-DD)
  wh: string;
  po: string;
  eta: string;        // arrival_time (HH:MM:SS)
  blend: string;
  qtyBox: number | null;
  skus: string[];
  kainMori: string;
  totalKainMori: number;
  serricoQty: number | null;
  beetle: number | null; // null = monitoring sebelum loading belum diisi
  vehicle: string;
  container: string;
  ritArmada: string;
  status: string;
  notes: string;
  photos: Record<MonitoringPhotoSlot, MonitoringPhoto[]>;
}

export interface MonitoringReport {
  from: string;       // rentang tanggal order (harian: from = to)
  to: string;
  wh: string;
  rit: string;
  generatedAt: string;
  rows: MonitoringReportRow[];
}
