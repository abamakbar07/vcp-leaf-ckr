-- 20261218_sfp_weighing.sql
-- Penimbangan box gudang SFP saat preparation (tab Monitoring scanner). Satu baris per box (SN) per PO + RIT.
-- Input: SN (barcode 31 karakter -> item, gross, net) + berat aktual timbangan, DN, foto timbang + foto bottom (wajib).
-- Kolom turunan (carton, actual net, GAP, top/bottom) dihitung ulang dari input + tolerance_pct (lib/sfpWeighing.ts);
-- status disimpan supaya bisa difilter. tolerance_pct disimpan per baris: ganti konstanta tidak mengubah record lama.
-- Timbang ulang SN yang sama di PO + RIT yang sama meng-update baris (bukan baris baru).
-- Akses hanya lewat API server (/api/scanner/sfp-weighing, service role). Aman dijalankan ulang.

create table if not exists "vcp-op-sfp_weighing_logs" (
  id bigserial primary key,
  po_number text not null,
  arrival_time text not null,              -- RIT / ETA
  arrival_date date,
  wh_id text not null,
  dn_number text not null,
  serial_number text not null,
  item text not null,                      -- LOT = SN[0:6]
  gross_weight_kg numeric(10,3) not null,
  net_weight_kg numeric(10,3) not null check (net_weight_kg > 0),
  actual_weight_kg numeric(10,3) not null check (actual_weight_kg > 0),
  tolerance_pct numeric(6,3) not null,
  status text not null check (status in ('OK', 'NOT OK')),
  photo_weighing_url text not null,
  photo_bottom_url text not null,
  weighed_by text,
  weighed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (po_number, arrival_time, serial_number)
);

create index if not exists sfp_weighing_weighed_at on "vcp-op-sfp_weighing_logs" (weighed_at desc);
create index if not exists sfp_weighing_po on "vcp-op-sfp_weighing_logs" (po_number);

alter table "vcp-op-sfp_weighing_logs" enable row level security;
revoke all on "vcp-op-sfp_weighing_logs" from anon, authenticated;
