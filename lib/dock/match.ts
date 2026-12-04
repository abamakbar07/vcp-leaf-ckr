// lib/dock/match.ts - pencocokan kedatangan aktual dengan planning (dipakai server; murni tanpa I/O)
// Plan dan kedatangan bisa beda tanggal (H-1 / H+1): kandidat diambil dalam jendela arrival_date ± DOCK_MATCH_WINDOW_DAYS,
// dengan penalti per hari selisih. Tanggal masing-masing tidak pernah diubah.
import { DOCK_MATCH_WINDOW_DAYS, dayDiff } from '@/config/dockTimeslot';
import { refKey } from './validate';
import type { DockArrival, DockPlan, PlanSuggestion } from './types';

const vendorKey = (s: string | null | undefined) => (s || '').toUpperCase().replace(/\b(PT|CV|TBK|UD)\b/g, '').replace(/[^A-Z0-9]/g, '');

function vendorSimilar(a: string, b: string): boolean {
  const x = vendorKey(a), y = vendorKey(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)));
}

/** Menit sejak 00:00 WIB */
function minutesWib(iso: string): number {
  const t = new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour12: false, hour: '2-digit', minute: '2-digit' });
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function scorePlan(a: DockArrival, p: DockPlan): PlanSuggestion | null {
  const diff = dayDiff(a.arrival_date, p.plan_date);
  if (Math.abs(diff) > DOCK_MATCH_WINDOW_DAYS) return null;

  let score = 0;
  const reasons: string[] = [];
  const ac = refKey(a.container_no), pc = refKey(p.container_no);
  const ad = refKey(a.dn_no), pd = refKey(p.dn_no);

  if (ac && pc && ac === pc) { score += 100; reasons.push('No. kontainer sama'); }
  if (ad && pd && ad === pd) { score += 80; reasons.push('No. DN sama'); }
  if (vendorSimilar(a.vendor_name, p.vendor_name)) { score += 15; reasons.push('Vendor sama'); }
  if (a.direction === p.direction) { score += 10; } else { score -= 60; reasons.push('Kegiatan beda'); }
  if (a.material === p.material) { score += 5; } else { score -= 10; }
  // Kontainer/DN sudah diisi tapi beda dengan plan -> hampir pasti bukan plan ini
  if (ac && pc && ac !== pc) score -= 40;
  if (ad && pd && ad !== pd) score -= 30;

  score -= Math.abs(diff) * 15;
  if (diff !== 0) reasons.push(diff > 0 ? `Plan H-${diff}` : `Plan H+${-diff}`);

  // Tie-breaker: kedekatan jam slot ke jam registrasi (maks -3)
  if (p.slot_time && diff === 0) {
    const [h, m] = p.slot_time.split(':').map(Number);
    score -= Math.min(3, Math.abs(minutesWib(a.registered_at) - (h * 60 + m)) / 120);
  }

  return { plan: p, score: Math.round(score * 10) / 10, dayDiff: diff, reasons };
}

/**
 * Saran plan untuk kedatangan ini, urut skor tertinggi.
 * takenPlanIds = plan yang sudah terhubung ke kedatangan aktif lain (dikecualikan).
 */
export function suggestPlans(a: DockArrival, plans: DockPlan[], takenPlanIds: Set<number>, limit = 5): PlanSuggestion[] {
  return plans
    .filter(p => p.id === a.plan_id || !takenPlanIds.has(p.id))
    .map(p => scorePlan(a, p))
    .filter((s): s is PlanSuggestion => !!s && s.score >= 10 && s.plan.id !== a.plan_id)
    .sort((x, y) => y.score - x.score || Math.abs(x.dayDiff) - Math.abs(y.dayDiff))
    .slice(0, limit);
}

/**
 * Plan yang aman di-link otomatis: no. kontainer ATAU DN sama persis, kegiatan sama,
 * dan hanya ada satu kandidat dengan kecocokan referensi tersebut.
 */
export function autoMatch(a: DockArrival, plans: DockPlan[], takenPlanIds: Set<number>): DockPlan | null {
  const strong = suggestPlans(a, plans, takenPlanIds, 10)
    .filter(s => s.plan.direction === a.direction && s.reasons.some(r => r.startsWith('No. ')));
  if (strong.length === 0) return null;
  if (strong.length > 1 && strong[0].score - strong[1].score < 50) return null;
  return strong[0].plan;
}
