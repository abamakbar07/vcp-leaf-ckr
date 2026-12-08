-- 20261208_preload_monitoring.sql
-- Monitoring kain mori SEBELUM LOADING, per PO + RIT (ETA). Alurnya sama dengan monitoring staging
-- (serrico trap luar/dalam dulu, kain mori menyusul) tapi dicatat terpisah karena dilakukan tepat sebelum muat.
-- Ada input jumlah temuan beetle (default 0) yang ikut tampil di report evidence.
-- Satu baris per PO + RIT, diisi bertahap (kolom nomor/foto boleh NULL). Aman dijalankan ulang.
-- Akses hanya lewat API server (/api/scanner/preload-monitoring, service role); anon/authenticated tidak punya akses.

create table if not exists "vcp-op-preload_monitoring_logs" (
  id bigserial primary key,
  po_number text not null,
  arrival_time text not null,
  wh_id text not null default 'WH01',
  total_box integer,
  serrico_trap_qty integer check (serrico_trap_qty is null or serrico_trap_qty >= 0),
  nomor_kain_mori text,
  beetle_found integer not null default 0 check (beetle_found >= 0), -- jumlah temuan beetle saat cek (normalnya 0)
  photo_serrico_out_url text,
  photo_serrico_in_url text,
  photo_mori_url text,
  inspected_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (po_number, arrival_time)
);

alter table "vcp-op-preload_monitoring_logs" enable row level security;
revoke all on "vcp-op-preload_monitoring_logs" from anon, authenticated;

