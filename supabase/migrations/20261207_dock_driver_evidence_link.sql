-- Link evidence untuk driver / kerani (publik, tanpa login) per kedatangan.
-- Security membuat link + QR dari panel detail kedatangan; driver melengkapi foto evidence lewat link itu.
-- Security tetap validator: memeriksa foto, Gate OK, dan generate report WA.

-- 1) Token link driver di data kedatangan (1 token aktif per kedatangan; buat ulang = token lama mati)
alter table "vcp-op-dock_arrivals" add column if not exists driver_token text;
alter table "vcp-op-dock_arrivals" add column if not exists driver_token_created_at timestamptz;
create unique index if not exists dock_arrivals_driver_token
  on "vcp-op-dock_arrivals" (driver_token) where driver_token is not null;

-- 2) Sumber foto: STAFF (security / checker, login) atau DRIVER (lewat link publik)
alter table "vcp-op-dock_photos" add column if not exists source text not null default 'STAFF';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'dock_photos_source_check') then
    alter table "vcp-op-dock_photos" add constraint dock_photos_source_check check (source in ('STAFF', 'DRIVER'));
  end if;
end $$;
