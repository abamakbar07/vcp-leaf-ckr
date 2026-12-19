// lib/dock/types.ts - tipe data Timeslot Loading Dock (dipakai client & server)
import type { Chamber, Direction, DockStatus, Material, PhotoSource } from '@/config/dockTimeslot';

export interface DockPlan {
  id: number;
  plan_date: string;
  slot_time: string | null;
  vendor_name: string;
  direction: Direction;
  material: Material;
  container_no: string;
  dn_no: string;
  /** null = urutan rit belum diketahui (mis. bongkar) */
  trip_no: number | null;
  chamber: Chamber | null;
  dock_no: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DockArrival {
  id: number;
  queue_no: string;
  arrival_date: string;
  registered_at: string;
  vendor_name: string;
  direction: Direction;
  material: Material;
  vehicle_no: string;
  driver_name: string;
  driver_phone: string;
  container_no: string | null;
  seal_no: string | null;
  dn_no: string | null;
  trip_no: number | null;
  plan_id: number | null;
  chamber: Chamber | null;
  dock_no: string | null;
  status: DockStatus;
  gate_checked_at: string | null;
  gate_checked_by: string | null;
  docked_at: string | null;
  process_started_at: string | null;
  process_done_at: string | null;
  departed_at: string | null;
  cancelled_at: string | null;
  driver_token?: string | null;
  driver_token_created_at?: string | null;
  /** Total koli bongkar/muat (null = belum diisi). Opsional: kolom dari migration 20261217_dock_total_koli.sql */
  total_koli?: number | null;
  total_koli_at?: string | null;
  total_koli_by?: string | null;
  updated_at: string;
}

export interface DockPhoto {
  id: number;
  arrival_id: number;
  category: string;
  url: string;
  taken_at: string;
  uploaded_by_name: string | null;
  source: PhotoSource;
}

export interface PlanSuggestion {
  plan: DockPlan;
  score: number;
  /** arrival_date - plan_date (hari). + = terlambat, - = lebih awal */
  dayDiff: number;
  reasons: string[];
}

export interface ArrivalItem extends DockArrival {
  plan: DockPlan | null;
  /** arrival_date - plan.plan_date */
  planDayDiff: number | null;
  photoCount: number;
  photoCategories: string[];
  gateMissing: string[];
  suggestions: PlanSuggestion[];
}

export interface ArrivalDetail extends ArrivalItem {
  photos: DockPhoto[];
}

export type PlanMatchStatus = 'ARRIVED' | 'PENDING' | 'NO_SHOW';

export interface PlanItem extends DockPlan {
  matchStatus: PlanMatchStatus;
  arrival: Pick<DockArrival, 'id' | 'queue_no' | 'arrival_date' | 'vehicle_no' | 'status'> | null;
  arrivalDayDiff: number | null;
}

/** Data yang boleh dilihat driver lewat link evidence publik (tanpa no. HP / token) */
export interface DriverArrivalView {
  queue_no: string;
  arrival_date: string;
  vendor_name: string;
  direction: Direction;
  material: Material;
  vehicle_no: string;
  driver_name: string;
  container_no: string | null;
  chamber: Chamber | null;
  dock_no: string | null;
  status: DockStatus;
  total_koli: number | null;
  /** false = link sudah tidak menerima foto (armada keluar / batal) */
  open: boolean;
  photos: Pick<DockPhoto, 'id' | 'category' | 'url' | 'taken_at' | 'source'>[];
}
