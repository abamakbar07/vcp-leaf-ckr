// Nada chip status untuk dashboard & laporan publik. Label dan urutannya tetap dari lib/stage.ts dan config/dockTimeslot.ts.
import type { ChipTone } from '@/components/ui/status';
import type { DockStatus } from '@/config/dockTimeslot';
import type { Stage } from '@/lib/stage';

export const STAGE_TONE: Record<Stage, ChipTone> = {
  OPEN: 'neutral', GROUPING: 'progress', QC: 'progress', MONITORING: 'progress', READY: 'progress', LOADED: 'success',
};

export const DOCK_TONE: Record<DockStatus, ChipTone> = {
  REGISTERED: 'neutral', GATE_CHECKED: 'progress', AT_DOCK: 'progress', IN_PROCESS: 'progress', DONE: 'success', DEPARTED: 'success', CANCELLED: 'error',
};

/** Selisih hari datang vs rencana: terlambat perlu dilihat, lebih awal hanya informasi */
export const planDiffTone = (diff: number | null | undefined): ChipTone =>
  diff === null || diff === undefined ? 'neutral' : diff === 0 ? 'success' : diff > 0 ? 'warning' : 'progress';
