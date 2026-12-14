-- Total koli per kedatangan loading dock: diisi bersama foto proses bongkar/muat
-- (Security / Checker di panel kedatangan, atau driver / kerani lewat link evidence /dock/e/<token>).
-- Ditampilkan di report publik, pesan WA, rekap harian, export Excel, dan dashboard.
alter table "vcp-op-dock_arrivals" add column if not exists total_koli integer;
alter table "vcp-op-dock_arrivals" add column if not exists total_koli_at timestamptz;
alter table "vcp-op-dock_arrivals" add column if not exists total_koli_by text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'dock_arrivals_total_koli_check') then
    alter table "vcp-op-dock_arrivals" add constraint dock_arrivals_total_koli_check
      check (total_koli is null or (total_koli >= 0 and total_koli <= 100000));
  end if;
end $$;
