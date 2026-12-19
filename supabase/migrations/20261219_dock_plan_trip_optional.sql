-- Trip / rit pada planning loading dock boleh kosong: untuk bongkar urutan kedatangan armada belum diketahui.
-- Kunci unik plan tetap (tanggal, kontainer, DN, trip), dengan NULLS NOT DISTINCT supaya import ulang
-- plan tanpa trip tetap meng-update baris yang sama (butuh PostgreSQL 15+, standar Supabase).
alter table "vcp-op-dock_plans" alter column trip_no drop not null;
alter table "vcp-op-dock_plans" alter column trip_no drop default;

alter table "vcp-op-dock_plans" drop constraint if exists dock_plans_unique_key;
alter table "vcp-op-dock_plans"
  add constraint dock_plans_unique_key unique nulls not distinct (plan_date, container_no, dn_no, trip_no);
