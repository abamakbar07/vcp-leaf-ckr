-- 20261222_moving.sql
-- Modul Moving: catat pemindahan box antar lokasi dengan scan per serial number.
--   * mode PLAN: baris plan (SKU + qty + lokasi) dari admin, bisa direvisi (versi baru, scan lama tetap)
--   * mode MANUAL: sesi operator tanpa plan
--   * scan yang beda dari plan TIDAK ditolak: fungsi mengembalikan peringatan, disimpan setelah operator konfirmasi
--   * identitas box (SN, SKU, lokasi asal) disalin dari IB saat plan diterbitkan (snapshot IB lama dihapus otomatis);
--     isi lokasi (batas 99 box) selalu dihitung dari IB terbaru + scan yang belum tercatat di IB
-- Aplikasi tidak mengubah stok WMS. Akses hanya lewat API server (service role). Aman dijalankan ulang.
-- Butuh tabel "vcp-op-locations" (20261218_dcc_cycle_count.sql) dan inventory_snapshots / inventory_balance.

-- ---------------------------------------------------------------------------------------------
-- Tabel
-- ---------------------------------------------------------------------------------------------

create table if not exists "vcp-op-moving_jobs" (
  id bigserial primary key,
  mode text not null check (mode in ('PLAN', 'MANUAL')),
  name text not null,                              -- MANUAL: alasan moving
  status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
  version integer not null default 1,              -- versi baris plan yang berlaku
  ib_snapshot_id bigint,
  ib_as_of_date date,
  created_at timestamptz not null default now(),
  created_by text,
  revised_at timestamptz,
  revised_by text,
  closed_at timestamptz,
  closed_by text
);

create table if not exists "vcp-op-moving_lines" (
  id bigserial primary key,
  job_id bigint not null references "vcp-op-moving_jobs"(id) on delete cascade,
  version integer not null,
  line_no integer not null,
  line_key text not null,                          -- asal|sku|tujuan, sama antar versi supaya progres ikut terbawa
  wave integer not null default 1,
  source_location text,                            -- kosong = box boleh dari lokasi mana saja
  dest_location text not null,
  sku text not null,
  sku_desc text,
  family text,
  qty integer not null check (qty > 0),
  unique (job_id, version, line_key)
);

create table if not exists "vcp-op-moving_items" (
  job_id bigint not null references "vcp-op-moving_jobs"(id) on delete cascade,
  serial_no text not null,
  sku text not null,
  sku_desc text,
  lotnum text,
  source_location text,
  primary key (job_id, serial_no)
);

create table if not exists "vcp-op-moving_scans" (
  id bigserial primary key,
  job_id bigint not null references "vcp-op-moving_jobs"(id) on delete cascade,
  plan_version integer,
  serial_no text not null,
  sku text,
  sku_desc text,
  lotnum text,
  source_location text,
  dest_location text not null,
  plan_dest_location text,
  line_key text,                                   -- baris plan yang terpenuhi oleh box ini
  flags text[] not null default '{}',
  note text,
  previous_dest text,                              -- terisi kalau box dipindah lagi di sesi yang sama
  scanned_at timestamptz not null default now(),
  scanned_by text,
  voided_at timestamptz,
  voided_by text
);

create unique index if not exists uq_moving_scans_active on "vcp-op-moving_scans" (job_id, serial_no) where voided_at is null;
create index if not exists idx_moving_scans_line on "vcp-op-moving_scans" (job_id, line_key) where voided_at is null;
create index if not exists idx_moving_scans_dest on "vcp-op-moving_scans" (dest_location, scanned_at) where voided_at is null;
create index if not exists idx_moving_scans_serial on "vcp-op-moving_scans" (serial_no, scanned_at) where voided_at is null;

do $$
declare t text;
begin
  foreach t in array array['vcp-op-moving_jobs', 'vcp-op-moving_lines', 'vcp-op-moving_items', 'vcp-op-moving_scans']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Isi lokasi
-- ---------------------------------------------------------------------------------------------

-- Isi lokasi = box di IB terbaru + box di-scan masuk yang belum tercatat di IB - box di-scan keluar yang masih tercatat di IB.
-- Tiap SN dihitung satu kali memakai scan terakhirnya (30 hari terakhir, lintas sesi).
-- NULL = tidak bisa dicek (lokasi tidak ada di master, atau IB terbaru tidak memuat gudangnya, mis. IB hanya satu gudang).
create or replace function moving_location_fill(p_location text)
returns integer
language plpgsql stable
set search_path = public
as $$
declare
  v_snap record;
  v_zone text;
  v_ib integer;
  v_in integer;
begin
  select zone_group into v_zone from "vcp-op-locations" where location_id = p_location;
  if v_zone is null then return null; end if;
  select id, finalized_at into v_snap from inventory_snapshots where is_current;
  if v_snap.id is null then return null; end if;
  if not exists (select 1 from inventory_balance where snapshot_id = v_snap.id and zone_group = v_zone) then return null; end if;

  select count(*) into v_ib
  from inventory_balance b
  left join lateral (
    select s.dest_location, s.source_location, s.scanned_at
    from "vcp-op-moving_scans" s
    where s.serial_no = b.serial_no and s.voided_at is null and s.scanned_at > now() - interval '30 days'
    order by s.scanned_at desc, s.id desc limit 1
  ) m on true
  where b.snapshot_id = v_snap.id and b.location_id = p_location
    and not coalesce(m.dest_location <> p_location and (m.source_location = p_location or m.scanned_at > v_snap.finalized_at), false);

  select count(*) into v_in
  from "vcp-op-moving_scans" s
  left join lateral (
    select b.location_id from inventory_balance b
    where b.snapshot_id = v_snap.id and b.serial_no = s.serial_no order by b.id limit 1
  ) ib on true
  where s.dest_location = p_location and s.voided_at is null and s.scanned_at > now() - interval '30 days'
    and not exists (
      select 1 from "vcp-op-moving_scans" n
      where n.serial_no = s.serial_no and n.voided_at is null and (n.scanned_at, n.id) > (s.scanned_at, s.id))
    and case
      when ib.location_id is not null then
        ib.location_id <> p_location and (ib.location_id = s.source_location or s.scanned_at > v_snap.finalized_at)
      when s.scanned_at > v_snap.finalized_at then true
      -- SN tanpa identitas tidak pernah ada di IB: dihitung selama sesinya masih berjalan
      when s.source_location is null then exists (select 1 from "vcp-op-moving_jobs" j where j.id = s.job_id and j.status = 'OPEN')
      -- hilang dari IB: sudah keluar gudang, kecuali IB terbaru memang tidak memuat gudang asalnya
      else not exists (
        select 1 from "vcp-op-locations" l
        join inventory_balance b on b.snapshot_id = v_snap.id and b.zone_group = l.zone_group
        where l.location_id = s.source_location)
    end;
  return v_ib + v_in;
end;
$$;

-- Bahan pratinjau plan: box IB per (lokasi, SKU), status + isi lokasi
create or replace function moving_plan_check(p_skus text[], p_locations text[])
returns json
language sql stable
set search_path = public
as $$
  select json_build_object(
    'snapshot', (select json_build_object('id', id, 'as_of_date', as_of_date) from inventory_snapshots where is_current),
    'boxes', (select coalesce(json_agg(x), '[]'::json) from (
      select b.location_id, b.sku, count(*)::int as boxes
      from inventory_balance b join inventory_snapshots s on s.id = b.snapshot_id and s.is_current
      where b.sku = any(p_skus) and b.serial_no <> '' group by 1, 2) x),
    'locations', (select coalesce(json_agg(x), '[]'::json) from (
      select q.id as location_id, l.location_id is not null as known, coalesce(l.active, false) as active,
             moving_location_fill(q.id) as fill
      from (select distinct unnest(p_locations) as id) q
      left join "vcp-op-locations" l on l.location_id = q.id) x)
  );
$$;

-- ---------------------------------------------------------------------------------------------
-- Plan: terbitkan / revisi
-- ---------------------------------------------------------------------------------------------

-- p_job_id null = plan baru. Revisi = versi baru; p_expected_version mencegah dua admin saling menimpa.
create or replace function moving_save_plan(p_job_id bigint, p_expected_version integer, p_name text, p_lines jsonb, p_user text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_job "vcp-op-moving_jobs"%rowtype;
  v_snap record;
begin
  select id, as_of_date into v_snap from inventory_snapshots where is_current;
  if p_job_id is null then
    insert into "vcp-op-moving_jobs" (mode, name, ib_snapshot_id, ib_as_of_date, created_by)
    values ('PLAN', p_name, v_snap.id, v_snap.as_of_date, p_user) returning * into v_job;
  else
    select * into v_job from "vcp-op-moving_jobs" where id = p_job_id for update;
    if not found or v_job.mode <> 'PLAN' then raise exception 'MOVING: Plan tidak ditemukan.'; end if;
    if v_job.status <> 'OPEN' then raise exception 'MOVING: Plan sudah ditutup.'; end if;
    if v_job.version <> p_expected_version then
      raise exception 'MOVING: Plan sudah diubah oleh %. Muat ulang dulu.', coalesce(v_job.revised_by, 'admin lain');
    end if;
    update "vcp-op-moving_jobs" set version = version + 1, name = p_name, revised_at = now(), revised_by = p_user
     where id = p_job_id returning * into v_job;
  end if;

  insert into "vcp-op-moving_lines" (job_id, version, line_no, line_key, wave, source_location, dest_location, sku, sku_desc, family, qty)
  select v_job.id, v_job.version, r.line_no, coalesce(r.source_location, '') || '|' || r.sku || '|' || r.dest_location,
         r.wave, r.source_location, r.dest_location, r.sku, r.sku_desc, r.family, r.qty
  from jsonb_to_recordset(p_lines) as r(line_no integer, wave integer, source_location text, dest_location text, sku text, sku_desc text, family text, qty integer);

  -- identitas box dikunci sekali: SN yang sudah tersalin di versi sebelumnya tidak diubah
  insert into "vcp-op-moving_items" (job_id, serial_no, sku, sku_desc, lotnum, source_location)
  select distinct on (b.serial_no) v_job.id, b.serial_no, b.sku, b.sku_desc, b.lotnum_fm, b.location_id
  from inventory_balance b
  join "vcp-op-moving_lines" l on l.job_id = v_job.id and l.version = v_job.version and l.sku = b.sku
   and (l.source_location is null or l.source_location = b.location_id)
  where b.snapshot_id = v_snap.id and b.serial_no <> ''
  order by b.serial_no, b.id
  on conflict (job_id, serial_no) do nothing;

  return json_build_object('id', v_job.id, 'version', v_job.version);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Scan
-- ---------------------------------------------------------------------------------------------

-- Nilai satu box: identitas, tujuan menurut plan, dan (kalau p_dest diisi) peringatan untuk lokasi tujuan itu.
-- p_exclude = scan yang sedang dipindah, tidak ikut dihitung di progres baris.
create or replace function moving_evaluate(p_job_id bigint, p_serial text, p_dest text, p_exclude bigint)
returns json
language plpgsql stable
set search_path = public
as $$
declare
  v_job "vcp-op-moving_jobs"%rowtype;
  v_box record;
  v_loc record;
  v_line record;
  v_known boolean := true;
  v_flags text[] := '{}';
  v_dests json := '[]'::json;
  v_key text;
  v_plan_dest text;
  v_line_qty integer;
  v_line_done integer;
  v_fill integer;
begin
  select * into v_job from "vcp-op-moving_jobs" where id = p_job_id;

  select sku, sku_desc, lotnum, source_location into v_box
  from "vcp-op-moving_items" where job_id = p_job_id and serial_no = p_serial;
  if not found then
    select b.sku, b.sku_desc, b.lotnum_fm as lotnum, b.location_id as source_location into v_box
    from inventory_balance b join inventory_snapshots s on s.id = b.snapshot_id and s.is_current
    where b.serial_no = p_serial order by b.id limit 1;
    v_known := found;
  end if;
  if not v_known then v_flags := array_append(v_flags, 'TAK_DIKENAL'); end if;

  if v_job.mode = 'PLAN' and v_known then
    -- tujuan box: baris SKU ini yang lokasi asalnya cocok; kalau tidak ada yang cocok, semua baris SKU ini
    with lines as (
      select l.*, (l.source_location is null or l.source_location = v_box.source_location) as src_ok,
        (select count(*)::int from "vcp-op-moving_scans" s
          where s.job_id = p_job_id and s.line_key = l.line_key and s.voided_at is null and s.id is distinct from p_exclude) as done
      from "vcp-op-moving_lines" l
      where l.job_id = p_job_id and l.version = v_job.version and l.sku = v_box.sku
    ), pick as (
      select * from lines where src_ok or not exists (select 1 from lines where src_ok)
    )
    select coalesce(json_agg(json_build_object('dest', dest_location, 'source', source_location, 'wave', wave, 'qty', qty, 'done', done)
             order by wave, line_no), '[]'::json),
           (array_agg(dest_location order by (done >= qty), wave, line_no))[1]
      into v_dests, v_plan_dest from pick;

    if v_plan_dest is null then
      v_flags := array_append(v_flags, 'LUAR_PLAN');
    elsif p_dest is not null then
      -- baris dengan tujuan ini: utamakan asal cocok, masih ada sisa, asal tertulis jelas
      select l.*, (l.source_location is null or l.source_location = v_box.source_location) as src_ok, d.done into v_line
      from "vcp-op-moving_lines" l
      cross join lateral (
        select count(*)::int as done from "vcp-op-moving_scans" s
        where s.job_id = p_job_id and s.line_key = l.line_key and s.voided_at is null and s.id is distinct from p_exclude) d
      where l.job_id = p_job_id and l.version = v_job.version and l.sku = v_box.sku and l.dest_location = p_dest
      order by (l.source_location is null or l.source_location = v_box.source_location) desc,
               (d.done >= l.qty), (l.source_location is null), l.wave, l.line_no
      limit 1;
      if found then
        v_key := v_line.line_key; v_plan_dest := p_dest; v_line_qty := v_line.qty; v_line_done := v_line.done;
        if not v_line.src_ok then v_flags := array_append(v_flags, 'ASAL_BEDA'); end if;
        if v_line.done >= v_line.qty then v_flags := array_append(v_flags, 'LEBIH_QTY'); end if;
      else
        v_flags := array_append(v_flags, 'TUJUAN_BEDA');
        if not exists (
          select 1 from "vcp-op-moving_lines" l where l.job_id = p_job_id and l.version = v_job.version and l.sku = v_box.sku
            and (l.source_location is null or l.source_location = v_box.source_location)) then
          v_flags := array_append(v_flags, 'ASAL_BEDA');
        end if;
      end if;
    end if;
  end if;

  if p_dest is not null then
    select active into v_loc from "vcp-op-locations" where location_id = p_dest;
    if not found or not v_loc.active then v_flags := array_append(v_flags, 'LOKASI_TAK_DIKENAL'); end if;
    v_fill := moving_location_fill(p_dest);
    if v_fill is not null then
      if not exists (
        select 1 from inventory_balance b join inventory_snapshots s on s.id = b.snapshot_id and s.is_current
        where b.serial_no = p_serial and b.location_id = p_dest) then
        v_fill := v_fill + 1;
      end if;
      if v_fill > 99 then v_flags := array_append(v_flags, 'LEWAT_KAPASITAS'); end if;
    end if;
  end if;

  return json_build_object(
    'serial_no', p_serial, 'known', v_known,
    'sku', case when v_known then v_box.sku end, 'sku_desc', case when v_known then v_box.sku_desc end,
    'lotnum', case when v_known then v_box.lotnum end, 'source_location', case when v_known then v_box.source_location end,
    'dest_location', p_dest, 'plan_dest', v_plan_dest, 'dests', v_dests,
    'line_key', v_key, 'line_qty', v_line_qty, 'line_done', v_line_done, 'fill', v_fill, 'flags', to_json(v_flags));
end;
$$;

-- Cek SN: tujuan box menurut plan, tanpa menyimpan apa pun
create or replace function moving_check(p_job_id bigint, p_serial text)
returns json
language sql stable
set search_path = public
as $$
  select json_build_object(
    'box', moving_evaluate(p_job_id, upper(btrim(p_serial)), null, null),
    'scan', (select json_build_object('dest_location', s.dest_location, 'scanned_at', s.scanned_at, 'scanned_by', s.scanned_by)
               from "vcp-op-moving_scans" s
              where s.job_id = p_job_id and s.serial_no = upper(btrim(p_serial)) and s.voided_at is null));
$$;

-- Scan satu SN ke lokasi tujuan. status:
--   SAVED      tersimpan
--   CONFIRM    ada peringatan, belum disimpan; kirim ulang dengan p_confirm
--   DUPLICATE  SN sudah di-scan di sesi ini; kirim ulang dengan p_move untuk memindahkan ke lokasi ini
create or replace function moving_scan(p_job_id bigint, p_serial text, p_dest text, p_user text,
                                       p_confirm boolean, p_move boolean, p_note text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_job "vcp-op-moving_jobs"%rowtype;
  v_prev "vcp-op-moving_scans"%rowtype;
  v_sn text := upper(btrim(p_serial));
  v_dest text := upper(btrim(p_dest));
  v_eval json;
  v_flags text[];
  v_status text;
  v_id bigint;
begin
  if v_sn = '' or length(v_sn) > 80 then raise exception 'MOVING: Serial number tidak valid.'; end if;
  if v_dest = '' or length(v_dest) > 60 then raise exception 'MOVING: Lokasi tujuan tidak valid.'; end if;
  -- kunci sesi: qty baris tetap benar saat beberapa operator scan bersamaan
  select * into v_job from "vcp-op-moving_jobs" where id = p_job_id for update;
  if not found then raise exception 'MOVING: Sesi moving tidak ditemukan.'; end if;
  if v_job.status <> 'OPEN' then raise exception 'MOVING: Sesi moving sudah ditutup.'; end if;

  select * into v_prev from "vcp-op-moving_scans" where job_id = p_job_id and serial_no = v_sn and voided_at is null;
  if v_prev.id is not null and (v_prev.dest_location = v_dest or not p_move) then
    return json_build_object('status', 'DUPLICATE', 'id', v_prev.id, 'previous_dest', v_prev.dest_location,
      'box', json_build_object('serial_no', v_sn, 'sku', v_prev.sku, 'dest_location', v_dest, 'flags', '[]'::json, 'dests', '[]'::json));
  end if;

  v_eval := moving_evaluate(p_job_id, v_sn, v_dest, v_prev.id);
  select coalesce(array_agg(f), '{}') into v_flags from json_array_elements_text(v_eval->'flags') f;
  if cardinality(v_flags) > 0 and not p_confirm then
    v_status := 'CONFIRM';
  elsif v_prev.id is not null then
    update "vcp-op-moving_scans"
       set dest_location = v_dest, previous_dest = v_prev.dest_location, plan_version = case when v_job.mode = 'PLAN' then v_job.version end,
           plan_dest_location = v_eval->>'plan_dest', line_key = v_eval->>'line_key', flags = v_flags,
           note = nullif(btrim(left(p_note, 200)), ''), scanned_at = clock_timestamp(), scanned_by = p_user
     where id = v_prev.id;
    v_id := v_prev.id; v_status := 'SAVED';
  else
    insert into "vcp-op-moving_scans" (job_id, plan_version, serial_no, sku, sku_desc, lotnum, source_location, dest_location,
                                       plan_dest_location, line_key, flags, note, scanned_at, scanned_by)
    values (p_job_id, case when v_job.mode = 'PLAN' then v_job.version end, v_sn, v_eval->>'sku', v_eval->>'sku_desc', v_eval->>'lotnum',
            v_eval->>'source_location', v_dest, v_eval->>'plan_dest', v_eval->>'line_key', v_flags,
            nullif(btrim(left(p_note, 200)), ''), clock_timestamp(), p_user)
    returning id into v_id;
    v_status := 'SAVED';
  end if;
  return json_build_object('status', v_status, 'id', v_id, 'previous_dest', v_prev.dest_location, 'box', v_eval);
end;
$$;

-- Batalkan scan (salah scan). Baris tetap tersimpan dengan voided_at.
create or replace function moving_unscan(p_job_id bigint, p_scan_id bigint, p_user text)
returns void
language plpgsql
set search_path = public
as $$
declare v_status text;
begin
  select status into v_status from "vcp-op-moving_jobs" where id = p_job_id for update;
  if v_status is null then raise exception 'MOVING: Sesi moving tidak ditemukan.'; end if;
  if v_status <> 'OPEN' then raise exception 'MOVING: Sesi moving sudah ditutup.'; end if;
  update "vcp-op-moving_scans" set voided_at = now(), voided_by = p_user
   where id = p_scan_id and job_id = p_job_id and voided_at is null;
  if not found then raise exception 'MOVING: Scan tidak ditemukan.'; end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Daftar & rekap
-- ---------------------------------------------------------------------------------------------

create or replace function moving_jobs_list()
returns json
language sql stable
set search_path = public
as $$
  select coalesce(json_agg(x order by (x.status = 'OPEN') desc, x.id desc), '[]'::json) from (
    select j.*,
      (select coalesce(sum(l.qty), 0)::int from "vcp-op-moving_lines" l where l.job_id = j.id and l.version = j.version) as plan_qty,
      c.scanned, c.off_plan, c.to_check
    from (select * from "vcp-op-moving_jobs" order by (status = 'OPEN') desc, id desc limit 100) j
    cross join lateral (
      select count(*)::int as scanned,
        count(*) filter (where flags && array['TUJUAN_BEDA', 'LUAR_PLAN', 'ASAL_BEDA', 'LEBIH_QTY'])::int as off_plan,
        count(*) filter (where cardinality(flags) > 0 and not flags && array['TUJUAN_BEDA', 'LUAR_PLAN', 'ASAL_BEDA', 'LEBIH_QTY'])::int as to_check
      from "vcp-op-moving_scans" s where s.job_id = j.id and s.voided_at is null) c
  ) x;
$$;

-- Baris plan versi berlaku + qty aktual. Scan yang memenuhi baris versi lama (sudah dihapus / diganti) ikut sebagai qty 0.
create or replace function moving_line_progress(p_job_id bigint)
returns json
language sql stable
set search_path = public
as $$
  with job as (select id, version from "vcp-op-moving_jobs" where id = p_job_id),
  done as (
    select line_key, count(*)::int as done from "vcp-op-moving_scans"
    where job_id = p_job_id and voided_at is null and line_key is not null group by 1),
  cur as (select l.* from "vcp-op-moving_lines" l join job j on j.id = l.job_id and j.version = l.version),
  old as (
    select distinct on (l.line_key) l.* from "vcp-op-moving_lines" l
    join done d on d.line_key = l.line_key
    where l.job_id = p_job_id and not exists (select 1 from cur where cur.line_key = l.line_key)
    order by l.line_key, l.version desc)
  select coalesce(json_agg(json_build_object(
      'line_no', a.line_no, 'wave', a.wave, 'source_location', a.source_location, 'dest_location', a.dest_location,
      'sku', a.sku, 'sku_desc', a.sku_desc, 'family', a.family, 'qty', a.plan_qty, 'done', coalesce(d.done, 0), 'removed', a.removed)
      order by a.removed, a.wave, a.line_no), '[]'::json)
  from (select cur.*, cur.qty as plan_qty, false as removed from cur
        union all select old.*, 0, true from old) a
  left join done d on d.line_key = a.line_key;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'moving_location_fill(text)',
    'moving_plan_check(text[], text[])',
    'moving_save_plan(bigint, integer, text, jsonb, text)',
    'moving_evaluate(bigint, text, text, bigint)',
    'moving_check(bigint, text)',
    'moving_scan(bigint, text, text, text, boolean, boolean, text)',
    'moving_unscan(bigint, bigint, text)',
    'moving_jobs_list()',
    'moving_line_progress(bigint)'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
