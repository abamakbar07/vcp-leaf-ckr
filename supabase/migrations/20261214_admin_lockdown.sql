-- Phase 2b: SKU Master, snapshot IB & pengaturan hanya lewat API server (service role).
-- JALANKAN SETELAH kode fase 2b live. Tabel lain (order, scan log, inventory_balance + view-nya) masih dibaca
-- browser oleh Scanner / Inventory dan dikunci di migration fase berikutnya.

do $$
declare
  t text;
  p record;
begin
  foreach t in array array['vcp-op-sku_master', 'inventory_snapshots', 'app_settings'] loop
    if to_regclass(format('public.%I', t)) is null then
      raise notice 'skip %, tabel tidak ada', t;
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

-- RPC aktivasi snapshot IB: hanya service role (dipanggil /api/admin/inventory/snapshots/:id/finalize)
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'finalize_inventory_snapshot'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
