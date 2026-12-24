-- 20261223_data_safety.sql
-- Pengaman data outbound:
--   1. SN tidak bisa tercatat dua kali di PO + RIT yang sama (unique index; sebelumnya hanya dicek di kode).
--   2. Import order dalam satu transaksi: gagal di tengah = data lama tetap utuh.
--   3. Simpan dispatch dalam satu transaksi: sesi armada + link order, aman kalau dua orang simpan bersamaan.
--   4. dispatch_date ("Tgl Muat") memakai tanggal Jakarta, bukan UTC. Baris lama ikut dikoreksi.
-- Jalankan SEBELUM deploy kode yang memakai fungsi di bawah. Kode lama tetap jalan setelah migration ini.
-- Aman dijalankan ulang.

begin;

-- 1. Satu-satunya scan dobel (2026-10-07, tersimpan 2x selisih 16 ms). Isi kedua baris sama; id 796 dipertahankan.
delete from public."vcp-op-scan_logs" d
where d.id = 797
  and d.po_number = '101419947' and d.arrival_time = '15:30:00'
  and d.serial_number = 'LQ686001300029176816001050S631I'
  and exists (
    select 1 from public."vcp-op-scan_logs" k
    where k.id = 796 and k.po_number = d.po_number and k.arrival_time = d.arrival_time and k.serial_number = d.serial_number
  );

create unique index if not exists vcp_op_scan_logs_po_rit_sn_unique
  on public."vcp-op-scan_logs" (po_number, arrival_time, serial_number);

-- 2. Import order. p_items: [{ po_number, arrival_time, wh_id, blend_code, arrival_date, lot_code, qty_usage_ct, qty_spare_ct }]
--    Header diambil dari baris pertama tiap PO + RIT; item PO + RIT yang di-upload ulang diganti; scan log tidak tersentuh.
create or replace function public.import_orders(p_items jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_orders integer;
  v_items integer;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'p_items kosong';
  end if;

  -- Urutan tetap (PO, RIT) supaya dua import bersamaan saling menunggu, bukan deadlock
  insert into public."vcp-op-orders" (po_number, arrival_time, wh_id, blend_code, arrival_date)
  select h.po_number, h.arrival_time, h.wh_id, h.blend_code, h.arrival_date
  from (
    select distinct on (i.v->>'po_number', i.v->>'arrival_time')
      i.v->>'po_number' as po_number, i.v->>'arrival_time' as arrival_time, i.v->>'wh_id' as wh_id,
      i.v->>'blend_code' as blend_code, (i.v->>'arrival_date')::date as arrival_date
    from jsonb_array_elements(p_items) with ordinality as i(v, n)
    order by i.v->>'po_number', i.v->>'arrival_time', i.n
  ) h
  order by h.po_number, h.arrival_time
  on conflict (po_number, arrival_time) do update
    set wh_id = excluded.wh_id, blend_code = excluded.blend_code, arrival_date = excluded.arrival_date;
  get diagnostics v_orders = row_count;

  delete from public."vcp-op-order_items" t
  using (select distinct v->>'po_number' as po_number, v->>'arrival_time' as arrival_time from jsonb_array_elements(p_items) as e(v)) h
  where t.po_number = h.po_number and t.arrival_time = h.arrival_time;

  insert into public."vcp-op-order_items" (po_number, arrival_time, blend_code, lot_code, qty_usage_ct, qty_spare_ct, uom)
  select i.v->>'po_number', i.v->>'arrival_time', i.v->>'blend_code', i.v->>'lot_code',
    (i.v->>'qty_usage_ct')::numeric, (i.v->>'qty_spare_ct')::numeric, 'CT'
  from jsonb_array_elements(p_items) with ordinality as i(v, n)
  order by i.n;
  get diagnostics v_items = row_count;

  return jsonb_build_object('orders', v_orders, 'items', v_items);
end;
$$;

-- 3. Simpan dispatch: update sesi yang sudah ada, atau buat sesi baru + link semua order WH + tanggal + RIT.
--    Order RIT yang belum ter-link ikut di-link saat disimpan ulang.
--    p_photos hanya berisi kolom foto yang baru di-upload; foto lain tidak berubah. NULL = tidak ada order.
create or replace function public.save_dispatch(
  p_wh text, p_date date, p_rit text, p_rit_number text, p_vehicle text, p_container text, p_photos jsonb, p_user text
)
returns setof public."vcp-op-outbound_dispatch_sessions"
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  -- Kunci order RIT ini: penyimpan kedua menunggu, lalu menemukan sesi yang baru dibuat
  perform 1 from public."vcp-op-orders" o
  where o.arrival_date = p_date and o.arrival_time = p_rit and o.wh_id = p_wh
  order by o.id for update;
  if not found then return; end if;

  select o.dispatch_id into v_id from public."vcp-op-orders" o
  where o.arrival_date = p_date and o.arrival_time = p_rit and o.wh_id = p_wh and o.dispatch_id is not null
  order by o.id limit 1;

  if v_id is null then
    insert into public."vcp-op-outbound_dispatch_sessions" (dispatch_code, wh_id, dispatch_date, rit_number, vehicle_number, container_number, eta_time, created_by)
    values (
      'DISP-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || '-' || regexp_replace(p_rit_number, '\s+', '', 'g'),
      p_wh, (now() at time zone 'Asia/Jakarta')::date, p_rit_number, p_vehicle, p_container, p_rit, p_user
    )
    returning id into v_id;
  end if;

  -- Termasuk order yang masuk ke RIT ini setelah dispatch pertama disimpan
  update public."vcp-op-orders" o set dispatch_id = v_id
  where o.arrival_date = p_date and o.arrival_time = p_rit and o.wh_id = p_wh and o.dispatch_id is null;

  return query
  update public."vcp-op-outbound_dispatch_sessions" d set
    rit_number = p_rit_number, vehicle_number = p_vehicle, container_number = p_container,
    photo_trap_out_before_url = coalesce(p_photos->>'photo_trap_out_before_url', d.photo_trap_out_before_url),
    photo_trap_in_before_url = coalesce(p_photos->>'photo_trap_in_before_url', d.photo_trap_in_before_url),
    photo_trap_out_after_url = coalesce(p_photos->>'photo_trap_out_after_url', d.photo_trap_out_after_url),
    photo_trap_in_after_url = coalesce(p_photos->>'photo_trap_in_after_url', d.photo_trap_in_after_url)
  where d.id = v_id
  returning d.*;
end;
$$;

revoke all on function public.import_orders(jsonb) from public, anon, authenticated;
revoke all on function public.save_dispatch(text, date, text, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.import_orders(jsonb) to service_role;
grant execute on function public.save_dispatch(text, date, text, text, text, text, jsonb, text) to service_role;

-- 4. Tanggal dispatch = tanggal Jakarta saat sesi dibuat
alter table public."vcp-op-outbound_dispatch_sessions"
  alter column dispatch_date set default ((now() at time zone 'Asia/Jakarta')::date);

update public."vcp-op-outbound_dispatch_sessions"
set dispatch_date = (created_at at time zone 'Asia/Jakarta')::date
where dispatch_date = (created_at at time zone 'UTC')::date
  and dispatch_date <> (created_at at time zone 'Asia/Jakarta')::date;

commit;

-- Rollback (jalankan setelah kode lama di-deploy kembali):
--   drop index if exists public.vcp_op_scan_logs_po_rit_sn_unique;
--   drop function if exists public.import_orders(jsonb);
--   drop function if exists public.save_dispatch(text, date, text, text, text, text, jsonb, text);
--   alter table public."vcp-op-outbound_dispatch_sessions" alter column dispatch_date set default current_date;
--   update public."vcp-op-outbound_dispatch_sessions" set dispatch_date = (created_at at time zone 'UTC')::date;
