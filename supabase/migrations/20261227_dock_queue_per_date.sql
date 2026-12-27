-- Nomor antrian dock (mis. D1228-001) tidak memuat tahun, jadi harus unik per tanggal kedatangan, bukan selamanya.
-- Tanpa ini, tanggal yang sama tahun depan bentrok dengan nomor tahun lalu dan registrasi driver gagal.
-- Kode baru tetap jalan sebelum migration ini dijalankan. Aman dijalankan ulang.

begin;

create unique index if not exists dock_arrivals_date_queue_no
  on public."vcp-op-dock_arrivals" (arrival_date, queue_no);

alter table public."vcp-op-dock_arrivals" drop constraint if exists "vcp-op-dock_arrivals_queue_no_key";

commit;
