-- 20261218_dcc_cycle_count.sql
-- Modul DCC (daily cycle count), independen dari order:
--   * master lokasi ("vcp-op-locations") dengan status Aktif / Tidak aktif dan flag ikut DCC
--   * siklus DCC -> status per lokasi -> hitungan (hitung ulang = baris baru) -> item per SN
--   * baseline per lokasi disalin dari IB aktif saat lokasi mulai dihitung (snapshot IB lama dihapus otomatis,
--     jadi baseline tidak boleh hanya menunjuk ke inventory_balance)
--   * RPC supaya mulai / scan / selesai cukup satu round trip
-- Deployment awal: IB yang aktif saat migration dijalankan TIDAK boleh dipakai DCC (app_settings dcc_min_snapshot_id);
-- Admin harus upload IB baru dulu.
-- Akses hanya lewat API server (service role). Aman dijalankan ulang.

-- ---------------------------------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------------------------------

create table if not exists "vcp-op-locations" (
  location_id text primary key,
  warehouse_id text,
  zone_group text not null,
  zone_id text,
  layout text,                                   -- denah heatmap (HMS, PM03, PM001, SFP01, SFP02, FJKT, FSUB, KR02, STAGE, ...)
  active boolean not null default true,          -- Tidak aktif = lokasi tidak dipakai lagi (riwayat tetap)
  dcc_included boolean not null default true,    -- false = lokasi dipakai tapi tidak ikut DCC (mis. STAGE)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists "vcp-op-dcc_cycles" (
  id bigserial primary key,
  name text not null,
  zone_groups text[] not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
  total_locations integer not null default 0,
  note text,
  started_at timestamptz not null default now(),
  started_by text,
  closed_at timestamptz,
  closed_by text
);

create table if not exists "vcp-op-dcc_counts" (
  id bigserial primary key,
  cycle_id bigint not null references "vcp-op-dcc_cycles"(id) on delete cascade,
  location_id text not null,
  attempt_no integer not null default 1,
  status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED', 'VOID')),
  ib_snapshot_id bigint,
  ib_as_of_date date,
  work_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  started_at timestamptz not null default now(),
  started_by text,
  closed_at timestamptz,
  closed_by text,
  void_reason text,
  baseline_boxes integer not null default 0,
  scanned_boxes integer not null default 0,
  n_match integer not null default 0,
  n_beda_lokasi integer not null default 0,
  n_beda_wh integer not null default 0,
  n_tak_dikenal integer not null default 0,
  n_tidak_ditemukan integer not null default 0,
  accuracy numeric(5, 2)
);

create table if not exists "vcp-op-dcc_cycle_locations" (
  cycle_id bigint not null references "vcp-op-dcc_cycles"(id) on delete cascade,
  location_id text not null,
  status text not null default 'BELUM' check (status in ('BELUM', 'SEDANG', 'SELESAI')),
  latest_count_id bigint references "vcp-op-dcc_counts"(id) on delete set null,
  planned_date date,
  done_at timestamptz,
  done_by text,
  accuracy numeric(5, 2),
  primary key (cycle_id, location_id)
);

create table if not exists "vcp-op-dcc_count_items" (
  id bigserial primary key,
  count_id bigint not null references "vcp-op-dcc_counts"(id) on delete cascade,
  serial_no text not null,
  in_baseline boolean not null default false,
  result text not null default 'PENDING'
    check (result in ('PENDING', 'MATCH', 'BEDA_LOKASI', 'BEDA_WH', 'TAK_DIKENAL', 'TIDAK_DITEMUKAN')),
  sku text,
  lotnum text,
  qty numeric,
  ib_location_id text,
  ib_zone_id text,
  ib_zone_group text,
  dup_location_id text,
  scanned_at timestamptz,
  scanned_by text,
  unique (count_id, serial_no)
);

create unique index if not exists uq_dcc_counts_open on "vcp-op-dcc_counts" (cycle_id, location_id) where status = 'OPEN';
create index if not exists idx_dcc_counts_cycle on "vcp-op-dcc_counts" (cycle_id, location_id);
create index if not exists idx_dcc_items_serial on "vcp-op-dcc_count_items" (serial_no);
create index if not exists idx_dcc_cycle_locations_loc on "vcp-op-dcc_cycle_locations" (location_id);
-- baseline per lokasi diambil dari snapshot aktif
create index if not exists idx_inventory_balance_snapshot_location on inventory_balance (snapshot_id, location_id);

do $$
declare t text;
begin
  foreach t in array array['vcp-op-locations', 'vcp-op-dcc_cycles', 'vcp-op-dcc_counts', 'vcp-op-dcc_cycle_locations', 'vcp-op-dcc_count_items']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- Batas IB: snapshot yang aktif saat deployment tidak boleh dipakai DCC
insert into app_settings (key, value, updated_by, updated_at)
select 'dcc_min_snapshot_id', coalesce((select id from inventory_snapshots where is_current), 0)::text, 'migration', now()
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Fungsi
-- ---------------------------------------------------------------------------------------------

-- Jumlah box per lokasi di IB aktif (dashboard: mode Isi lokasi + total box siklus)
create or replace function dcc_ib_location_boxes()
returns table (location_id text, boxes bigint)
language sql stable
set search_path = public
as $$
  select b.location_id, count(*)::bigint
  from inventory_balance b
  join inventory_snapshots s on s.id = b.snapshot_id and s.is_current
  where b.location_id is not null
  group by b.location_id;
$$;

-- Mulai (atau lanjutkan) hitungan satu lokasi. Baseline = IB aktif saat ini.
create or replace function dcc_start_count(p_cycle_id bigint, p_location_id text, p_user text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_cycle "vcp-op-dcc_cycles"%rowtype;
  v_cl "vcp-op-dcc_cycle_locations"%rowtype;
  v_loc "vcp-op-locations"%rowtype;
  v_open "vcp-op-dcc_counts"%rowtype;
  v_snap record;
  v_min bigint;
  v_attempt integer;
  v_id bigint;
  v_base integer;
begin
  select * into v_cycle from "vcp-op-dcc_cycles" where id = p_cycle_id;
  if not found then raise exception 'DCC: Siklus tidak ditemukan.'; end if;
  if v_cycle.status <> 'OPEN' then raise exception 'DCC: Siklus sudah ditutup.'; end if;

  select * into v_cl from "vcp-op-dcc_cycle_locations"
   where cycle_id = p_cycle_id and location_id = p_location_id for update;
  if not found then raise exception 'DCC: Lokasi % tidak termasuk siklus ini.', p_location_id; end if;

  select * into v_loc from "vcp-op-locations" where location_id = p_location_id;
  if found and not v_loc.active then raise exception 'DCC: Lokasi % tidak aktif.', p_location_id; end if;

  -- hitungan terbuka: lanjutkan
  select * into v_open from "vcp-op-dcc_counts"
   where cycle_id = p_cycle_id and location_id = p_location_id and status = 'OPEN';
  if found then
    return json_build_object('count_id', v_open.id, 'resumed', true);
  end if;

  select id, as_of_date into v_snap from inventory_snapshots where is_current;
  if v_snap.id is null then raise exception 'DCC: Belum ada Inventory Balance aktif. Upload IB dulu.'; end if;
  select coalesce(nullif(value, '')::bigint, 0) into v_min from app_settings where key = 'dcc_min_snapshot_id';
  if v_snap.id <= coalesce(v_min, 0) then
    raise exception 'DCC: Upload Inventory Balance terbaru dulu sebelum mulai DCC.';
  end if;

  select coalesce(max(attempt_no), 0) + 1 into v_attempt from "vcp-op-dcc_counts"
   where cycle_id = p_cycle_id and location_id = p_location_id;

  insert into "vcp-op-dcc_counts" (cycle_id, location_id, attempt_no, ib_snapshot_id, ib_as_of_date, started_by)
  values (p_cycle_id, p_location_id, v_attempt, v_snap.id, v_snap.as_of_date, p_user)
  returning id into v_id;

  insert into "vcp-op-dcc_count_items" (count_id, serial_no, in_baseline, sku, lotnum, qty, ib_location_id, ib_zone_id, ib_zone_group)
  select distinct on (b.serial_no) v_id, b.serial_no, true, b.sku, b.lotnum_fm, b.qty_fm, b.location_id, b.zone_id, b.zone_group
  from inventory_balance b
  where b.snapshot_id = v_snap.id and b.location_id = p_location_id and b.serial_no is not null and b.serial_no <> ''
  order by b.serial_no, b.id;
  get diagnostics v_base = row_count;

  update "vcp-op-dcc_counts" set baseline_boxes = v_base where id = v_id;
  update "vcp-op-dcc_cycle_locations" set status = 'SEDANG'
   where cycle_id = p_cycle_id and location_id = p_location_id;

  return json_build_object('count_id', v_id, 'resumed', false);
end;
$$;

-- Scan satu SN pada hitungan terbuka
create or replace function dcc_scan(p_count_id bigint, p_serial text, p_user text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_count "vcp-op-dcc_counts"%rowtype;
  v_item "vcp-op-dcc_count_items"%rowtype;
  v_zone_group text;
  v_ib record;
  v_result text;
  v_dup text;
  v_sn text := upper(btrim(p_serial));
  v_scanned integer;
begin
  if v_sn = '' or length(v_sn) > 80 then raise exception 'DCC: Serial number tidak valid.'; end if;
  select * into v_count from "vcp-op-dcc_counts" where id = p_count_id for update;
  if not found then raise exception 'DCC: Hitungan tidak ditemukan.'; end if;
  if v_count.status <> 'OPEN' then raise exception 'DCC: Hitungan sudah ditutup.'; end if;

  -- SN ini sudah di-scan di lokasi lain dalam siklus yang sama (indikasi label ganda)
  select c.location_id into v_dup
  from "vcp-op-dcc_count_items" i
  join "vcp-op-dcc_counts" c on c.id = i.count_id
  where i.serial_no = v_sn and i.scanned_at is not null and c.cycle_id = v_count.cycle_id
    and c.status <> 'VOID' and c.location_id <> v_count.location_id
  limit 1;

  select * into v_item from "vcp-op-dcc_count_items" where count_id = p_count_id and serial_no = v_sn;
  if found then
    if v_item.scanned_at is not null then
      v_result := 'DUPLIKAT';
    else
      update "vcp-op-dcc_count_items"
         set result = 'MATCH', scanned_at = now(), scanned_by = p_user, dup_location_id = v_dup
       where id = v_item.id;
      v_result := 'MATCH';
    end if;
  else
    select l.zone_group into v_zone_group from "vcp-op-locations" l where l.location_id = v_count.location_id;
    select b.location_id, b.zone_id, b.zone_group, b.sku, b.lotnum_fm, b.qty_fm into v_ib
    from inventory_balance b
    join inventory_snapshots s on s.id = b.snapshot_id and s.is_current
    where b.serial_no = v_sn
    order by b.id
    limit 1;
    if not found then
      v_result := 'TAK_DIKENAL';
      select null::text as location_id, null::text as zone_id, null::text as zone_group, null::text as sku,
             null::text as lotnum_fm, null::numeric as qty_fm into v_ib;
    elsif v_ib.location_id = v_count.location_id then
      v_result := 'MATCH'; -- masuk ke lokasi ini setelah baseline diambil
    elsif v_zone_group is not null and v_ib.zone_group is not distinct from v_zone_group then
      v_result := 'BEDA_LOKASI';
    else
      v_result := 'BEDA_WH';
    end if;
    insert into "vcp-op-dcc_count_items"
      (count_id, serial_no, in_baseline, result, sku, lotnum, qty, ib_location_id, ib_zone_id, ib_zone_group, dup_location_id, scanned_at, scanned_by)
    values
      (p_count_id, v_sn, false, v_result, v_ib.sku, v_ib.lotnum_fm, v_ib.qty_fm, v_ib.location_id, v_ib.zone_id, v_ib.zone_group, v_dup, now(), p_user);
  end if;

  select count(*) into v_scanned from "vcp-op-dcc_count_items" where count_id = p_count_id and scanned_at is not null;
  update "vcp-op-dcc_counts" set scanned_boxes = v_scanned where id = p_count_id;

  select * into v_item from "vcp-op-dcc_count_items" where count_id = p_count_id and serial_no = v_sn;
  return json_build_object(
    'serial_no', v_sn, 'result', v_result, 'in_baseline', v_item.in_baseline,
    'ib_location_id', v_item.ib_location_id, 'ib_zone_group', v_item.ib_zone_group, 'sku', v_item.sku,
    'dup_location_id', v_dup, 'scanned', v_scanned, 'baseline', v_count.baseline_boxes
  );
end;
$$;

-- Hapus salah scan (selama hitungan terbuka)
create or replace function dcc_unscan(p_count_id bigint, p_serial text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_sn text := upper(btrim(p_serial));
  v_scanned integer;
begin
  select status into v_status from "vcp-op-dcc_counts" where id = p_count_id for update;
  if v_status is null then raise exception 'DCC: Hitungan tidak ditemukan.'; end if;
  if v_status <> 'OPEN' then raise exception 'DCC: Hitungan sudah ditutup.'; end if;
  update "vcp-op-dcc_count_items"
     set result = 'PENDING', scanned_at = null, scanned_by = null, dup_location_id = null
   where count_id = p_count_id and serial_no = v_sn and in_baseline;
  delete from "vcp-op-dcc_count_items" where count_id = p_count_id and serial_no = v_sn and not in_baseline;
  select count(*) into v_scanned from "vcp-op-dcc_count_items" where count_id = p_count_id and scanned_at is not null;
  update "vcp-op-dcc_counts" set scanned_boxes = v_scanned where id = p_count_id;
  return json_build_object('scanned', v_scanned);
end;
$$;

-- Selesai: sisa baseline -> Tidak ditemukan, hitung angka ringkas, kunci hasil lokasi
create or replace function dcc_close_count(p_count_id bigint, p_user text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_count "vcp-op-dcc_counts"%rowtype;
  r record;
  v_acc numeric(5, 2);
  v_den integer;
begin
  select * into v_count from "vcp-op-dcc_counts" where id = p_count_id for update;
  if not found then raise exception 'DCC: Hitungan tidak ditemukan.'; end if;
  if v_count.status <> 'OPEN' then raise exception 'DCC: Hitungan sudah ditutup.'; end if;

  update "vcp-op-dcc_count_items" set result = 'TIDAK_DITEMUKAN' where count_id = p_count_id and result = 'PENDING';

  select
    count(*) filter (where scanned_at is not null) as scanned,
    count(*) filter (where result = 'MATCH') as n_match,
    count(*) filter (where result = 'BEDA_LOKASI') as n_bl,
    count(*) filter (where result = 'BEDA_WH') as n_bw,
    count(*) filter (where result = 'TAK_DIKENAL') as n_tk,
    count(*) filter (where result = 'TIDAK_DITEMUKAN') as n_tdk
  into r
  from "vcp-op-dcc_count_items" where count_id = p_count_id;

  v_den := r.n_match + r.n_bl + r.n_bw + r.n_tk + r.n_tdk;
  v_acc := case when v_den = 0 then 100 else round(r.n_match * 100.0 / v_den, 2) end;

  update "vcp-op-dcc_counts"
     set status = 'CLOSED', closed_at = now(), closed_by = p_user, scanned_boxes = r.scanned,
         n_match = r.n_match, n_beda_lokasi = r.n_bl, n_beda_wh = r.n_bw, n_tak_dikenal = r.n_tk,
         n_tidak_ditemukan = r.n_tdk, accuracy = v_acc,
         work_date = (now() at time zone 'Asia/Jakarta')::date
   where id = p_count_id;

  update "vcp-op-dcc_cycle_locations"
     set status = 'SELESAI', latest_count_id = p_count_id, done_at = now(), done_by = p_user, accuracy = v_acc
   where cycle_id = v_count.cycle_id and location_id = v_count.location_id;

  return json_build_object('count_id', p_count_id, 'accuracy', v_acc, 'tidak_ditemukan', r.n_tdk);
end;
$$;

-- Batal: hitungan ditandai VOID (tetap tersimpan), status lokasi kembali seperti sebelumnya
create or replace function dcc_void_count(p_count_id bigint, p_user text, p_reason text)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_count "vcp-op-dcc_counts"%rowtype;
begin
  select * into v_count from "vcp-op-dcc_counts" where id = p_count_id for update;
  if not found then raise exception 'DCC: Hitungan tidak ditemukan.'; end if;
  if v_count.status <> 'OPEN' then raise exception 'DCC: Hanya hitungan yang masih terbuka yang bisa dibatalkan.'; end if;
  update "vcp-op-dcc_counts"
     set status = 'VOID', closed_at = now(), closed_by = p_user, void_reason = left(p_reason, 200)
   where id = p_count_id;
  update "vcp-op-dcc_cycle_locations"
     set status = case when latest_count_id is null then 'BELUM' else 'SELESAI' end
   where cycle_id = v_count.cycle_id and location_id = v_count.location_id;
end;
$$;

-- Detail item hasil hitungan terakhir per lokasi dalam siklus + rekonsiliasi lintas lokasi (export Admin)
create or replace view "vcp-op-dcc_items_latest" as
select
  c.cycle_id,
  c.id as count_id,
  c.location_id as count_location_id,
  l.zone_group as count_zone_group,
  c.work_date,
  c.ib_snapshot_id,
  c.ib_as_of_date,
  c.closed_by,
  i.serial_no,
  i.in_baseline,
  i.result,
  i.sku,
  i.lotnum,
  i.qty,
  i.ib_location_id,
  i.ib_zone_id,
  i.ib_zone_group,
  i.dup_location_id,
  i.scanned_at,
  i.scanned_by,
  case
    when i.result = 'TIDAK_DITEMUKAN' then coalesce(
      (select 'KETEMU_DI_LOKASI_LAIN:' || c2.location_id
         from "vcp-op-dcc_count_items" i2
         join "vcp-op-dcc_cycle_locations" cl2 on cl2.latest_count_id = i2.count_id
         join "vcp-op-dcc_counts" c2 on c2.id = i2.count_id
        where i2.serial_no = i.serial_no and i2.scanned_at is not null and cl2.cycle_id = c.cycle_id
          and c2.location_id <> c.location_id
        limit 1),
      case when not exists (
        select 1 from inventory_balance b join inventory_snapshots s on s.id = b.snapshot_id and s.is_current
         where b.serial_no = i.serial_no) then 'SUDAH_KELUAR' else 'SELISIH_BERSIH' end)
    when i.result in ('BEDA_LOKASI', 'BEDA_WH') then 'KOREKSI_LOKASI'
    when i.result = 'TAK_DIKENAL' then 'CEK_DATA'
    else null
  end as reconcile
from "vcp-op-dcc_cycle_locations" cl
join "vcp-op-dcc_counts" c on c.id = cl.latest_count_id
join "vcp-op-dcc_count_items" i on i.count_id = c.id
left join "vcp-op-locations" l on l.location_id = c.location_id;

revoke all on "vcp-op-dcc_items_latest" from anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'dcc_ib_location_boxes()',
    'dcc_start_count(bigint, text, text)',
    'dcc_scan(bigint, text, text)',
    'dcc_unscan(bigint, text)',
    'dcc_close_count(bigint, text)',
    'dcc_void_count(bigint, text, text)'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
