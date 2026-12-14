-- 20261217_order_dn_files.sql
-- File PDF DN dari lampiran email order (tool /tools/order-email) disimpan di server, supaya saat cetak Surat Jalan
-- untuk PO + ETA tertentu nomor DN terkait langsung disarankan dan PDF-nya bisa ikut dicetak.
--   1) Bucket privat "order-dn": PDF DN (download hanya lewat signed URL dari server).
--   2) "vcp-op-order_dn_files": satu baris per nomor DN (nama file PDF tanpa .pdf = nomor DN).
--   3) "vcp-op-order_dn_links": DN mana untuk order mana (tanggal kirim + kategori + PO + ETA), diambil dari
--      versi email terbaru per tanggal kirim. Disinkron ulang (replace) per tanggal kirim + kategori.
-- Semua tabel hanya diakses lewat API server (service role). Aman dijalankan ulang.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-dn', 'order-dn', false, 20971520, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists "vcp-op-order_dn_files" (
  id bigserial primary key,
  dn_number text not null unique,
  file_name text not null,
  storage_path text not null,
  size_bytes bigint not null default 0,
  email_sent_at timestamptz,
  email_subject text,
  uploaded_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists "vcp-op-order_dn_links" (
  id bigserial primary key,
  arrival_date date not null,          -- tanggal kirim di email = arrival_date order
  category text not null,              -- HMS / PMID
  po_number text not null,             -- persis seperti kolom NO PO di email (= po_number di Import Order)
  eta text not null,                   -- HH:mm (ETA kosong di email = 06:00, sama seperti Import Order)
  dn_number text not null,
  email_sent_at timestamptz,
  synced_by text,
  updated_at timestamptz not null default now(),
  unique (arrival_date, category, po_number, eta, dn_number)
);

create index if not exists order_dn_links_order on "vcp-op-order_dn_links" (arrival_date, po_number);

alter table "vcp-op-order_dn_files" enable row level security;
alter table "vcp-op-order_dn_links" enable row level security;
revoke all on "vcp-op-order_dn_files" from anon, authenticated;
revoke all on "vcp-op-order_dn_links" from anon, authenticated;
