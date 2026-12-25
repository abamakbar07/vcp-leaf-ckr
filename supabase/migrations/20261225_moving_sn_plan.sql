-- 20261225_moving_sn_plan.sql
-- Modul Moving: plan dari admin bisa sampai level serial number (mis. moving ke fumigation room).
--   * file plan yang kolom "Serial No"-nya terisi = plan per SN (plan_level 'SN'); tanpa SN tetap plan per qty seperti sebelumnya
--   * SN di luar daftar mendapat tanda SN_LUAR_PLAN: peringatan saja, tetap bisa disimpan setelah operator konfirmasi
-- Aman dijalankan ulang dan aman dijalankan sebelum deploy (kode lama tetap jalan). Butuh 20261222_moving.sql.

alter table "vcp-op-moving_jobs" add column if not exists plan_level text not null default 'QTY' check (plan_level in ('QTY', 'SN'));

-- Daftar SN per versi plan. Identitas box (SKU, asal) ada di "vcp-op-moving_items".
create table if not exists "vcp-op-moving_sns" (
  job_id bigint not null references "vcp-op-moving_jobs"(id) on delete cascade,
  version integer not null,
  serial_no text not null,
  line_key text not null,
  primary key (job_id, version, serial_no)
);
alter table "vcp-op-moving_sns" enable row level security;
revoke all on "vcp-op-moving_sns" from anon, authenticated;
grant select, insert, update, delete on "vcp-op-moving_sns" to service_role;

-- Bahan pratinjau plan per SN: identitas tiap SN, dari sesi yang direvisi atau IB terbaru. SN tanpa hasil = tidak ada di IB.
create or replace function moving_sn_check(p_job_id bigint, p_serials text[])
returns json
language sql stable
set search_path = public
as $$
  select coalesce(json_agg(json_build_object('serial_no', q.sn, 'sku', coalesce(i.sku, b.sku), 'location_id', coalesce(i.source_location, b.location_id))), '[]'::json)
  from (select distinct unnest(p_serials) as sn) q
  left join "vcp-op-moving_items" i on i.job_id = p_job_id and i.serial_no = q.sn and i.sku <> 'TANPA SKU'
  left join lateral (
    select x.sku, x.location_id from inventory_balance x join inventory_snapshots s on s.id = x.snapshot_id and s.is_current
    where x.serial_no = q.sn order by x.id limit 1) b on true
  where i.serial_no is not null or b.sku is not null;
$$;

-- Fungsi di bawah sama dengan 20261222_moving.sql, ditambah cabang plan per SN.

create or replace function moving_save_plan(p_job_id bigint, p_expected_version integer, p_name text, p_lines jsonb, p_user text)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_job "vcp-op-moving_jobs"%rowtype;
  v_snap record;
  v_sn boolean := exists (select 1 from jsonb_array_elements(p_lines) r where nullif(r->>'serial_no', '') is not null);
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

  update "vcp-op-moving_jobs" set plan_level = case when v_sn then 'SN' else 'QTY' end where id = v_job.id;

  if v_sn then
    -- identitas dari IB dikunci sekali; SN yang tidak ada di IB memakai isian file dan dilengkapi saat revisi berikutnya
    insert into "vcp-op-moving_items" as i (job_id, serial_no, sku, sku_desc, lotnum, source_location)
    select v_job.id, r.serial_no, coalesce(b.sku, nullif(r.sku, ''), 'TANPA SKU'), b.sku_desc, b.lotnum_fm, coalesce(b.location_id, r.source_location)
    from jsonb_to_recordset(p_lines) as r(serial_no text, sku text, source_location text)
    left join lateral (
      select x.sku, x.sku_desc, x.lotnum_fm, x.location_id from inventory_balance x
      where x.snapshot_id = v_snap.id and x.serial_no = r.serial_no order by x.id limit 1) b on true
    on conflict (job_id, serial_no) do update
      set sku = excluded.sku, sku_desc = excluded.sku_desc, lotnum = excluded.lotnum, source_location = excluded.source_location
      where i.sku = 'TANPA SKU';

    insert into "vcp-op-moving_sns" (job_id, version, serial_no, line_key)
    select v_job.id, v_job.version, i.serial_no, coalesce(i.source_location, '') || '|' || i.sku || '|' || r.dest_location
    from jsonb_to_recordset(p_lines) as r(serial_no text, dest_location text)
    join "vcp-op-moving_items" i on i.job_id = v_job.id and i.serial_no = r.serial_no;

    -- baris plan = rangkuman SN per asal + SKU + tujuan, supaya progres dan report sama dengan plan per qty
    insert into "vcp-op-moving_lines" (job_id, version, line_no, line_key, wave, source_location, dest_location, sku, qty)
    select v_job.id, v_job.version, row_number() over (order by min(r.line_no)), s.line_key, min(r.wave), i.source_location, r.dest_location, i.sku, count(*)
    from jsonb_to_recordset(p_lines) as r(line_no integer, wave integer, serial_no text, dest_location text)
    join "vcp-op-moving_sns" s on s.job_id = v_job.id and s.version = v_job.version and s.serial_no = r.serial_no
    join "vcp-op-moving_items" i on i.job_id = v_job.id and i.serial_no = r.serial_no
    group by s.line_key, i.source_location, r.dest_location, i.sku;

    return json_build_object('id', v_job.id, 'version', v_job.version);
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

  if v_job.mode = 'PLAN' and v_job.plan_level = 'SN' then
    select l.*, (select count(*)::int from "vcp-op-moving_scans" s
                  where s.job_id = p_job_id and s.line_key = l.line_key and s.voided_at is null and s.id is distinct from p_exclude) as done
      into v_line
    from "vcp-op-moving_sns" n
    join "vcp-op-moving_lines" l on l.job_id = n.job_id and l.version = n.version and l.line_key = n.line_key
    where n.job_id = p_job_id and n.version = v_job.version and n.serial_no = p_serial;
    if not found then
      v_flags := array_append(v_flags, 'SN_LUAR_PLAN');
    else
      v_plan_dest := v_line.dest_location;
      v_dests := json_build_array(json_build_object('dest', v_line.dest_location, 'source', v_line.source_location, 'wave', v_line.wave,
                                                    'qty', v_line.qty, 'done', v_line.done));
      if p_dest = v_plan_dest then
        v_key := v_line.line_key; v_line_qty := v_line.qty; v_line_done := v_line.done;
      elsif p_dest is not null then
        v_flags := array_append(v_flags, 'TUJUAN_BEDA');
      end if;
    end if;
  elsif v_job.mode = 'PLAN' and v_known then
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
        count(*) filter (where flags && array['TUJUAN_BEDA', 'LUAR_PLAN', 'SN_LUAR_PLAN', 'ASAL_BEDA', 'LEBIH_QTY'])::int as off_plan,
        count(*) filter (where cardinality(flags) > 0 and not flags && array['TUJUAN_BEDA', 'LUAR_PLAN', 'SN_LUAR_PLAN', 'ASAL_BEDA', 'LEBIH_QTY'])::int as to_check
      from "vcp-op-moving_scans" s where s.job_id = j.id and s.voided_at is null) c
  ) x;
$$;

create or replace function moving_line_progress(p_job_id bigint)
returns json
language sql stable
set search_path = public
as $$
  with job as (select id, version, plan_level from "vcp-op-moving_jobs" where id = p_job_id),
  cur as (select l.* from "vcp-op-moving_lines" l join job j on j.id = l.job_id and j.version = l.version),
  done as (
    select s.line_key, count(*)::int as done from "vcp-op-moving_scans" s cross join job j
    where s.job_id = p_job_id and s.voided_at is null and s.line_key is not null
      -- plan per SN: SN yang sudah dihapus dari plan tidak mengisi baris yang masih berlaku
      and (j.plan_level = 'QTY'
        or not exists (select 1 from cur where cur.line_key = s.line_key)
        or exists (select 1 from "vcp-op-moving_sns" n where n.job_id = j.id and n.version = j.version and n.serial_no = s.serial_no))
    group by 1),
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

revoke all on function moving_sn_check(bigint, text[]) from public, anon, authenticated;
grant execute on function moving_sn_check(bigint, text[]) to service_role;
