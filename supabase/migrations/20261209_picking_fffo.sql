-- 20261209_picking_fffo.sql
-- FFFO (First Fumigation First Out) per box picking. Dihitung di scanner saat scan, terhadap Inventory Balance (IB) aktif:
-- box harus berasal dari tanggal fumigasi tertua yang masih tersedia (qty availed > 0) dan masih valid (umur ≤ batas)
-- untuk LOT yang sama, di luar SN yang sudah di-picking setelah IB di-upload.
--   fffo_status   : OK | NOT_FFFO | UNKNOWN (box tanpa tanggal fumigasi / tidak ada di IB). NULL = IB belum ada saat scan.
--   fffo_ref_date : tanggal fumigasi tertua yang masih tersedia saat scan (acuan)
--   fffo_gap_days : selisih hari tanggal fumigasi box vs acuan (> 0 berarti ada stok lebih lama yang terlewat)
-- Picking manual (tanpa SN) tidak punya data per box, jadi FFFO-nya "tidak diketahui" di report.
-- Aman dijalankan ulang. Scanner tetap jalan walau migration ini belum dijalankan (kolom FFFO dilewati).

alter table "vcp-op-picking_logs" add column if not exists fffo_status text;
alter table "vcp-op-picking_logs" add column if not exists fffo_ref_date date;
alter table "vcp-op-picking_logs" add column if not exists fffo_gap_days integer;
