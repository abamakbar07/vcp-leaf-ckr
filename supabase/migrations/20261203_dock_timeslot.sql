-- Timeslot Loading Dock: planning admin, registrasi kedatangan driver, foto evidence gate & proses bongkar/muat.
-- Semua tabel hanya diakses server (service role) lewat /api/dock/*; anon/authenticated tidak punya akses.
-- Tanggal plan (plan_date) dan tanggal aktual (arrival_date) disimpan terpisah; selisihnya dihitung saat ditampilkan.

-- 1) Role baru: Security --------------------------------------------------------------------------
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'app_users'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table app_users drop constraint %I', c);
  end loop;
end $$;

alter table app_users add constraint app_users_role_check
  check (role in ('Administrator', 'Admin', 'Management', 'Checker', 'FD', 'Security'));

-- 2) Planning kedatangan (diisi Admin: import Excel / manual) -------------------------------------
create table if not exists "vcp-op-dock_plans" (
  id bigint generated always as identity primary key,
  plan_date date not null,
  slot_time time,
  vendor_name text not null default '',
  direction text not null check (direction in ('LOADING', 'UNLOADING')),
  material text not null check (material in ('LEAF_CLOVE', 'SUNDRIES')),
  container_no text not null default '',
  dn_no text not null default '',
  trip_no integer not null default 1 check (trip_no > 0),
  chamber text check (chamber in ('SFP', 'PMID-2027', 'PMID-A', 'PMID-B', 'HMS', 'CLOVE')),
  dock_no text,
  notes text,
  created_by uuid references app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dock_plans_unique_key unique (plan_date, container_no, dn_no, trip_no)
);

create index if not exists dock_plans_date on "vcp-op-dock_plans" (plan_date);
create index if not exists dock_plans_container on "vcp-op-dock_plans" (container_no) where container_no <> '';
create index if not exists dock_plans_dn on "vcp-op-dock_plans" (dn_no) where dn_no <> '';

-- 3) Kedatangan armada (registrasi driver via form publik) ----------------------------------------
create table if not exists "vcp-op-dock_arrivals" (
  id bigint generated always as identity primary key,
  queue_no text not null unique,
  arrival_date date not null,
  registered_at timestamptz not null default now(),
  vendor_name text not null,
  direction text not null check (direction in ('LOADING', 'UNLOADING')),
  material text not null check (material in ('LEAF_CLOVE', 'SUNDRIES')),
  vehicle_no text not null,
  driver_name text not null,
  driver_phone text not null,
  -- dilengkapi Security / Admin
  container_no text,
  seal_no text,
  dn_no text,
  trip_no integer check (trip_no is null or trip_no > 0),
  plan_id bigint references "vcp-op-dock_plans"(id) on delete set null,
  chamber text check (chamber in ('SFP', 'PMID-2027', 'PMID-A', 'PMID-B', 'HMS', 'CLOVE')),
  dock_no text,
  status text not null default 'REGISTERED'
    check (status in ('REGISTERED', 'GATE_CHECKED', 'AT_DOCK', 'IN_PROCESS', 'DONE', 'DEPARTED', 'CANCELLED')),
  gate_checked_at timestamptz,
  gate_checked_by text,
  docked_at timestamptz,
  process_started_at timestamptz,
  process_done_at timestamptz,
  departed_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists dock_arrivals_date on "vcp-op-dock_arrivals" (arrival_date);
create index if not exists dock_arrivals_plan on "vcp-op-dock_arrivals" (plan_id);
create index if not exists dock_arrivals_open on "vcp-op-dock_arrivals" (status) where status not in ('DEPARTED', 'CANCELLED');
create index if not exists dock_arrivals_vehicle on "vcp-op-dock_arrivals" (arrival_date, vehicle_no);

-- Satu plan hanya boleh terhubung ke satu kedatangan aktif
create unique index if not exists dock_arrivals_plan_active
  on "vcp-op-dock_arrivals" (plan_id)
  where plan_id is not null and status <> 'CANCELLED';

-- 4) Foto evidence (gate + proses), satu kategori boleh banyak foto -------------------------------
create table if not exists "vcp-op-dock_photos" (
  id bigint generated always as identity primary key,
  arrival_id bigint not null references "vcp-op-dock_arrivals"(id) on delete cascade,
  category text not null,
  url text not null,
  taken_at timestamptz not null default now(),
  uploaded_by uuid references app_users(id) on delete set null,
  uploaded_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists dock_photos_arrival on "vcp-op-dock_photos" (arrival_id, category);

alter table "vcp-op-dock_plans" enable row level security;
alter table "vcp-op-dock_arrivals" enable row level security;
alter table "vcp-op-dock_photos" enable row level security;
revoke all on "vcp-op-dock_plans" from anon, authenticated;
revoke all on "vcp-op-dock_arrivals" from anon, authenticated;
revoke all on "vcp-op-dock_photos" from anon, authenticated;

-- 5) Link report publik: scope baru 'dock' (1 kedatangan) -----------------------------------------
alter table "vcp-op-report_share_links" add column if not exists dock_arrival_id bigint
  references "vcp-op-dock_arrivals"(id) on delete cascade;

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = '"vcp-op-report_share_links"'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%scope%'
  loop
    execute format('alter table "vcp-op-report_share_links" drop constraint %I', c);
  end loop;
end $$;

alter table "vcp-op-report_share_links" add constraint report_share_links_scope_check
  check (scope in ('order', 'dispatch', 'dock'));

alter table "vcp-op-report_share_links" add constraint report_share_links_scope_key check (
  (scope = 'order' and po_number is not null and arrival_time is not null and dispatch_id is null and dock_arrival_id is null)
  or (scope = 'dispatch' and dispatch_id is not null and po_number is null and arrival_time is null and dock_arrival_id is null)
  or (scope = 'dock' and dock_arrival_id is not null and po_number is null and arrival_time is null and dispatch_id is null)
);

create unique index if not exists report_share_links_active_dock
  on "vcp-op-report_share_links" (dock_arrival_id)
  where scope = 'dock' and revoked_at is null;
