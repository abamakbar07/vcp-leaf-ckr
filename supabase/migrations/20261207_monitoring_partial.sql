-- Monitoring staging bisa diisi bertahap (serrico dulu, kain mori menyusul).
-- Kolom nomor & foto harus boleh NULL sampai tahap berikutnya diisi. Aman dijalankan ulang.
alter table "vcp-op-staging_monitoring_logs" alter column nomor_kain_mori drop not null;
alter table "vcp-op-staging_monitoring_logs" alter column photo_mori_url drop not null;
alter table "vcp-op-staging_monitoring_logs" alter column photo_serrico_out_url drop not null;
alter table "vcp-op-staging_monitoring_logs" alter column photo_serrico_in_url drop not null;
