// lib/stage.ts - satu definisi status/tahapan PO+RIT, dipakai dashboard, report publik, dan export Excel
export type Stage = 'OPEN' | 'GROUPING' | 'QC' | 'MONITORING' | 'READY' | 'LOADED';

export const STAGE_ORDER: Stage[] = ['OPEN', 'GROUPING', 'QC', 'MONITORING', 'READY', 'LOADED'];

export const STAGE_LABEL: Record<Stage, string> = {
  OPEN: 'OPEN', GROUPING: 'GROUPING', QC: 'QC DONE', MONITORING: 'MONITORING', READY: 'READY TO LOAD', LOADED: 'LOADED',
};

// Toleransi 0.05 CT karena CT dihitung dari berat bersih / berat standar
export function deriveStage(p: { target: number; scanned: number; loaded: number; qcDone: boolean; groupingDone: boolean }): Stage {
  if (p.target > 0 && p.loaded >= p.target - 0.05) return 'LOADED';
  if (p.target > 0 && p.scanned >= p.target - 0.05) return 'READY';
  if (p.scanned > 0) return 'MONITORING';
  if (p.qcDone) return 'QC';
  if (p.groupingDone) return 'GROUPING';
  return 'OPEN';
}

export const STAGE_BADGE_CLS: Record<Stage, string> = {
  OPEN: 'bg-gray-200 text-gray-700',
  GROUPING: 'bg-sky-100 text-sky-900',
  QC: 'bg-indigo-100 text-indigo-900',
  MONITORING: 'bg-amber-100 text-amber-900',
  READY: 'bg-orange-200 text-orange-900',
  LOADED: 'bg-green-200 text-green-900',
};
