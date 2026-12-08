-- 20261208_dispatch_photos_container.sql
-- Proses loading (armada / dispatch session):
--   1) No. container opsional di samping No. RIT dan plat kendaraan.
--   2) Foto evidence tambahan selain trap serrico before/after: kondisi container sebelum/sesudah muat,
--      surat jalan, dan foto lain sesuai kebutuhan (dengan keterangan). Banyak foto per kategori.
-- Tabel foto hanya diakses lewat API server (/api/scanner/dispatch-photos, service role). Aman dijalankan ulang.

alter table "vcp-op-outbound_dispatch_sessions" add column if not exists container_number text;

create table if not exists "vcp-op-dispatch_photos" (
  id bigserial primary key,
  dispatch_id bigint not null references "vcp-op-outbound_dispatch_sessions"(id) on delete cascade,
  category text not null check (category in ('CONTAINER_BEFORE', 'CONTAINER_AFTER', 'SURAT_JALAN', 'OTHER')),
  note text,
  url text not null,
  uploaded_by text,
  created_at timestamptz not null default now()
);

create index if not exists dispatch_photos_dispatch on "vcp-op-dispatch_photos" (dispatch_id, category);

alter table "vcp-op-dispatch_photos" enable row level security;
revoke all on "vcp-op-dispatch_photos" from anon, authenticated;
