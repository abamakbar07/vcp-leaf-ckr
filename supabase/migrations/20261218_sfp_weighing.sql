-- 20261218_sfp_weighing.sql
-- Penimbangan box gudang SFP saat preparation (tab Monitoring scanner).
--   1) "vcp-op-sfp_weighing_logs": satu baris per box (SN) per PO + RIT. Input: SN (barcode 31 karakter -> item,
--      gross, net) + berat aktual timbangan.
--      Kolom turunan (carton, actual net, GAP, top/bottom) dihitung ulang dari input + tolerance_pct (lib/sfpWeighing.ts);
--      status disimpan supaya bisa difilter. tolerance_pct per baris: ganti konstanta tidak mengubah record lama.
--      Timbang ulang SN yang sama di PO + RIT yang sama meng-update baris.
--   2) "vcp-op-sfp_weighing_photos": foto evidence (angka timbangan / kondisi bottom) per TANGGAL + PO + RIT,
--      tidak terikat ke box tertentu (alur lapangan: 2 box ditimbang di timbangan kiri & kanan, foto angka timbangan
--      menyusul, bottom difoto saat box diangkat FD). Jumlah foto bebas; tracing per SKU lewat SN -> PO.
-- Akses hanya lewat API server (/api/scanner/sfp-weighing*, service role). Aman dijalankan ulang.

create table if not exists "vcp-op-sfp_weighing_logs" (
  id bigserial primary key,
  po_number text not null,
  arrival_time text not null,              -- RIT / ETA
  arrival_date date,
  wh_id text not null,
  serial_number text not null,
  item text not null,                      -- LOT = SN[0:6]
  gross_weight_kg numeric(10,3) not null,
  net_weight_kg numeric(10,3) not null check (net_weight_kg > 0),
  actual_weight_kg numeric(10,3) not null check (actual_weight_kg > 0),
  tolerance_pct numeric(6,3) not null,
  status text not null check (status in ('OK', 'NOT OK')),
  weighed_by text,
  weighed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (po_number, arrival_time, serial_number)
);

create index if not exists sfp_weighing_weighed_at on "vcp-op-sfp_weighing_logs" (weighed_at desc);
create index if not exists sfp_weighing_po on "vcp-op-sfp_weighing_logs" (po_number);

create table if not exists "vcp-op-sfp_weighing_photos" (
  id bigserial primary key,
  arrival_date date,
  po_number text not null,
  arrival_time text not null,
  wh_id text not null,
  category text not null check (category in ('WEIGHT', 'BOTTOM')),
  photo_url text not null,
  taken_by text,
  created_at timestamptz not null default now()
);

create index if not exists sfp_weighing_photos_order on "vcp-op-sfp_weighing_photos" (po_number, arrival_time);

alter table "vcp-op-sfp_weighing_logs" enable row level security;
alter table "vcp-op-sfp_weighing_photos" enable row level security;
revoke all on "vcp-op-sfp_weighing_logs" from anon, authenticated;
revoke all on "vcp-op-sfp_weighing_photos" from anon, authenticated;
