-- 20261204_inbound_container_dn.sql
-- Inbound berbasis dokumen driver: No. Container + No. DN (kunci) + Ritase (info), tanpa nomor ASN WMS.
--   * inbound_asn.asn_no diisi kunci turunan "<CONTAINER>/<DN>" (huruf besar, tanpa spasi/tanda baca) sehingga
--     unique (wh_id, asn_no) yang sudah ada tetap menjadi kunci dokumen dan view inbound_asn_summary tidak perlu diubah.
--   * Simpan header + item dalam satu transaksi lewat RPC (dipanggil server dengan service role saja).

-- 1) Kolom baru header ----------------------------------------------------------------------------
alter table inbound_asn add column if not exists container_no text;
alter table inbound_asn add column if not exists dn_no text;
alter table inbound_asn add column if not exists trip_no integer;
alter table inbound_asn add column if not exists input_source text not null default 'UPLOAD';
alter table inbound_asn add column if not exists notes text;
alter table inbound_asn add column if not exists updated_by text;
alter table inbound_asn add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inbound_asn_trip_no_check' and conrelid = 'inbound_asn'::regclass) then
    alter table inbound_asn add constraint inbound_asn_trip_no_check check (trip_no is null or trip_no >= 1);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inbound_asn_input_source_check' and conrelid = 'inbound_asn'::regclass) then
    alter table inbound_asn add constraint inbound_asn_input_source_check check (input_source in ('UPLOAD', 'MANUAL'));
  end if;
end $$;

create index if not exists inbound_asn_container_dn on inbound_asn (container_no, dn_no);

-- 2) Simpan banyak dokumen sekaligus (upsert per wh_id + asn_no, item diganti) --------------------
-- p_docs: [{ wh_id, asn_no, container_no, dn_no, trip_no, asn_date, notes, input_source, source_file,
--            items: [{ line_no, sku, description, expected_qty, uom }] }]
-- Hasil : [{ id, asn_no, created }]
create or replace function inbound_save_docs(p_docs jsonb, p_user text)
returns jsonb
language plpgsql
as $$
declare
  d jsonb;
  v_id bigint;
  v_created boolean;
  v_out jsonb := '[]'::jsonb;
begin
  for d in select * from jsonb_array_elements(coalesce(p_docs, '[]'::jsonb)) loop
    insert into inbound_asn (wh_id, asn_no, asn_date, container_no, dn_no, trip_no, notes, input_source, source_file,
                             created_by, updated_by, updated_at)
    values (d->>'wh_id', d->>'asn_no', (d->>'asn_date')::date, d->>'container_no', d->>'dn_no', (d->>'trip_no')::int,
            nullif(d->>'notes', ''), coalesce(d->>'input_source', 'UPLOAD'), nullif(d->>'source_file', ''),
            p_user, p_user, now())
    on conflict (wh_id, asn_no) do update set
      asn_date = excluded.asn_date,
      container_no = excluded.container_no,
      dn_no = excluded.dn_no,
      trip_no = excluded.trip_no,
      notes = coalesce(excluded.notes, inbound_asn.notes),
      source_file = coalesce(excluded.source_file, inbound_asn.source_file),
      updated_by = excluded.updated_by,
      updated_at = now()
    returning id, (xmax = 0) into v_id, v_created;

    -- Revisi: item diganti, scan SN yang sudah tercatat tidak ikut terhapus
    delete from inbound_asn_items where asn_id = v_id;
    insert into inbound_asn_items (asn_id, line_no, sku, description, expected_qty, uom)
    select v_id, (i->>'line_no')::int, i->>'sku', nullif(i->>'description', ''), (i->>'expected_qty')::numeric,
           coalesce(nullif(i->>'uom', ''), 'BOX')
    from jsonb_array_elements(coalesce(d->'items', '[]'::jsonb)) as i;

    v_out := v_out || jsonb_build_object('id', v_id, 'asn_no', d->>'asn_no', 'created', v_created);
  end loop;
  return v_out;
end $$;

-- 3) Ubah satu dokumen berdasarkan id (header dan/atau item) --------------------------------------
-- p_doc: { wh_id?, asn_no?, container_no?, dn_no?, trip_no?, asn_date?, notes?, status?, items?: [...] }
-- Key yang tidak dikirim tidak diubah. Bentrok kunci (wh_id, asn_no) -> error 23505.
create or replace function inbound_update_doc(p_id bigint, p_doc jsonb, p_user text)
returns bigint
language plpgsql
as $$
begin
  update inbound_asn set
    wh_id = case when p_doc ? 'wh_id' then p_doc->>'wh_id' else wh_id end,
    asn_no = case when p_doc ? 'asn_no' then p_doc->>'asn_no' else asn_no end,
    container_no = case when p_doc ? 'container_no' then p_doc->>'container_no' else container_no end,
    dn_no = case when p_doc ? 'dn_no' then p_doc->>'dn_no' else dn_no end,
    trip_no = case when p_doc ? 'trip_no' then (p_doc->>'trip_no')::int else trip_no end,
    asn_date = case when p_doc ? 'asn_date' then (p_doc->>'asn_date')::date else asn_date end,
    notes = case when p_doc ? 'notes' then nullif(p_doc->>'notes', '') else notes end,
    status = case when p_doc ? 'status' then p_doc->>'status' else status end,
    updated_by = p_user,
    updated_at = now()
  where id = p_id;
  if not found then return null; end if;

  if p_doc ? 'items' then
    delete from inbound_asn_items where asn_id = p_id;
    insert into inbound_asn_items (asn_id, line_no, sku, description, expected_qty, uom)
    select p_id, (i->>'line_no')::int, i->>'sku', nullif(i->>'description', ''), (i->>'expected_qty')::numeric,
           coalesce(nullif(i->>'uom', ''), 'BOX')
    from jsonb_array_elements(p_doc->'items') as i;
  end if;
  return p_id;
end $$;

revoke all on function inbound_save_docs(jsonb, text) from public, anon, authenticated;
revoke all on function inbound_update_doc(bigint, jsonb, text) from public, anon, authenticated;
grant execute on function inbound_save_docs(jsonb, text) to service_role;
grant execute on function inbound_update_doc(bigint, jsonb, text) to service_role;
