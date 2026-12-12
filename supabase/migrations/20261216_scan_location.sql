-- 20261216_scan_location.sql
-- Lokasi IB per box di scan outbound, untuk sheet "Outbound Report" (format report HMS) di Export Rekap Pengiriman.
-- Diisi server saat scan dari Inventory Balance aktif (inventory_balance_current) berdasarkan serial number.
-- Box yang tidak ditemukan di IB saat scan dibiarkan NULL; saat export dicari lagi di IB aktif / snapshot IB lama,
-- dan kalau tetap tidak ketemu diisi lokasi default (STAGING-OUT).
-- Aman dijalankan ulang. Scanner tetap jalan walau migration ini belum dijalankan (kolom lokasi dilewati).

alter table "vcp-op-scan_logs" add column if not exists location_id text;
alter table "vcp-op-scan_logs" add column if not exists zone_id text;
alter table "vcp-op-scan_logs" add column if not exists zone_group text;

-- Pencarian lokasi per serial number (saat scan dan saat export)
create index if not exists idx_inventory_balance_serial_no on inventory_balance (serial_no);
