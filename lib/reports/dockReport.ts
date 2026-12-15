// lib/reports/dockReport.ts - SERVER ONLY. DTO report evidence publik untuk 1 kedatangan di loading dock.
// Aman untuk publik: no. HP driver di-mask, tanpa nama user internal (security/checker).
import { MIN_EVIDENCE_PHOTOS } from '@/config/reportShare';
import {
  DIRECTION_SHORT, DOCK_STATUS_LABEL, fmtKoli, GATE_PHOTOS, MATERIAL_LABEL, PHOTO_LABEL, PROCESS_PHOTOS, isGateCategory, maskPhone,
  missingGatePhotos, planDiffLabel, requiredGatePhotos, type DockStatus,
} from '@/config/dockTimeslot';
import { getArrivalDetail } from '@/lib/dock/data';
import type { TimelineItem } from './evidenceData';

export interface DockReportPhoto { url: string; category: string; label: string; takenAt: string | null; group: 'GATE' | 'PROCESS' }

export interface DockReport {
  kind: 'dock';
  arrivalId: number;
  queueNo: string;
  date: string;
  planDate: string | null;
  planDayDiff: number | null;
  planDiffLabel: string;
  activity: string;
  direction: string;
  material: string;
  vendor: string;
  vehicle: string;
  driver: string;
  driverPhone: string;
  containerNo: string;
  sealNo: string;
  dnNo: string;
  trip: string;
  /** total koli bongkar/muat, null = belum diisi */
  totalKoli: number | null;
  chamber: string;
  dock: string;
  status: DockStatus;
  stageLabel: string;
  timeline: TimelineItem[];
  photos: DockReportPhoto[];
  photoCount: number;
  gateDone: number;
  gateRequired: number;
  lastUpdated: string | null;
  eligible: boolean;
}

const latest = (v: (string | null | undefined)[]) => v.filter(Boolean).sort().reverse()[0] || null;

const ORDER = [...GATE_PHOTOS, ...PROCESS_PHOTOS].map(c => c.key);

export async function loadDockReport(arrivalId: number): Promise<DockReport | null> {
  const a = await getArrivalDetail(arrivalId);
  if (!a) return null;

  const photos: DockReportPhoto[] = a.photos
    .map(p => ({
      url: p.url, category: p.category, label: PHOTO_LABEL[p.category] || p.category,
      takenAt: p.taken_at, group: (isGateCategory(p.category) ? 'GATE' : 'PROCESS') as DockReportPhoto['group'],
    }))
    .sort((x, y) => ORDER.indexOf(x.category) - ORDER.indexOf(y.category) || String(x.takenAt).localeCompare(String(y.takenAt)));

  const processPhotos = photos.filter(p => p.group === 'PROCESS');
  const missing = missingGatePhotos(!!a.container_no, a.photos.map(p => p.category));
  const required = requiredGatePhotos(!!a.container_no).length;
  const verb = a.direction === 'UNLOADING' ? 'bongkar' : 'muat';
  const first = (k: string) => processPhotos.find(p => p.category === k)?.takenAt || null;

  const timeline: TimelineItem[] = [
    { key: 'register', label: 'Registrasi kedatangan', done: true, at: a.registered_at, detail: `Antrian ${a.queue_no}` },
    {
      key: 'gate', label: 'Pemeriksaan gate (security)', done: !!a.gate_checked_at, at: a.gate_checked_at,
      detail: `${required - missing.length}/${required} foto wajib${missing.length ? ` · kurang: ${missing.map(m => m.label).join(', ')}` : ''}`,
    },
    { key: 'dock', label: `Merapat ke ${a.chamber || 'chamber'}${a.dock_no ? ` dock ${a.dock_no}` : ''}`, done: !!a.docked_at, at: a.docked_at },
    { key: 'before', label: 'Foto kontainer sebelum', done: !!first('CONTAINER_BEFORE'), at: first('CONTAINER_BEFORE') },
    { key: 'start', label: `Mulai ${verb}`, done: !!a.process_started_at, at: a.process_started_at },
    {
      key: 'progress', label: 'Progres muatan (1/4 · 1/2 · penuh)',
      done: ['LOAD_QUARTER', 'LOAD_HALF', 'LOAD_FULL'].every(k => first(k)),
      at: latest(['LOAD_QUARTER', 'LOAD_HALF', 'LOAD_FULL'].map(first)),
      detail: ['LOAD_QUARTER', 'LOAD_HALF', 'LOAD_FULL'].map(k => `${PHOTO_LABEL[k].replace('Muatan ', '')} ${first(k) ? '✓' : '–'}`).join(' · '),
    },
    {
      key: 'finish', label: `Selesai ${verb}`, done: !!a.process_done_at, at: a.process_done_at,
      detail: a.total_koli !== null && a.total_koli !== undefined ? `Total ${fmtKoli(a.total_koli)}` : a.process_done_at ? 'Total koli belum diisi' : undefined,
    },
    { key: 'after', label: 'Foto kontainer sesudah', done: !!first('CONTAINER_AFTER'), at: first('CONTAINER_AFTER') },
    { key: 'depart', label: 'Armada keluar', done: !!a.departed_at, at: a.departed_at },
  ];
  if (a.status === 'CANCELLED') timeline.push({ key: 'cancel', label: 'Dibatalkan', done: true, at: a.cancelled_at });

  return {
    kind: 'dock',
    arrivalId: a.id,
    queueNo: a.queue_no,
    date: a.arrival_date,
    planDate: a.plan?.plan_date || null,
    planDayDiff: a.planDayDiff,
    planDiffLabel: planDiffLabel(a.planDayDiff),
    activity: DIRECTION_SHORT[a.direction],
    direction: a.direction,
    material: MATERIAL_LABEL[a.material],
    vendor: a.vendor_name,
    vehicle: a.vehicle_no,
    driver: a.driver_name,
    driverPhone: maskPhone(a.driver_phone),
    containerNo: a.container_no || '',
    sealNo: a.seal_no || '',
    dnNo: a.dn_no || '',
    trip: a.trip_no ? String(a.trip_no) : '',
    totalKoli: a.total_koli ?? null,
    chamber: a.chamber || '',
    dock: a.dock_no || '',
    status: a.status,
    stageLabel: DOCK_STATUS_LABEL[a.status],
    timeline,
    photos,
    photoCount: photos.length,
    gateDone: required - missing.length,
    gateRequired: required,
    lastUpdated: latest([a.updated_at, a.total_koli_at, a.registered_at, ...photos.map(p => p.takenAt)]),
    eligible: photos.length >= MIN_EVIDENCE_PHOTOS,
  };
}
