-- Phase 2e: kunci total akses anon / authenticated ke database & storage.
-- Sejak fase 2d tidak ada kode browser yang memakai anon key; semua data lewat API server (service role).
--
-- JALANKAN SETELAH kode fase 2a-2e live DAN semua perangkat (HP scanner, PC admin) sudah reload halaman.
-- Tab lama yang masih memakai bundle lama akan gagal membaca/menulis setelah migration ini.
-- Kalau ada tool lain di luar aplikasi ini yang memakai anon key (spreadsheet, script, automasi), tool itu ikut berhenti.
--
-- Cakupan dinamis (bukan daftar tabel manual), karena sebagian tabel dibuat lewat dashboard Supabase:
--   1. Semua tabel di schema public: RLS aktif, semua grant anon/authenticated dicabut, semua policy dihapus
--      (service role mem-bypass RLS, jadi API server tidak terpengaruh).
--   2. Semua view / materialized view di public (mis. inventory_balance_current, inbound_asn_summary): grant dicabut.
--   3. Semua sequence di public: grant dicabut.
--   4. Semua function / procedure di public (mis. inventory_summary): EXECUTE hanya service_role.
--      Objek milik extension dilewati.
--   5. Default privileges: tabel / function / sequence BARU tidak otomatis bisa diakses anon / authenticated.
--   6. Storage: semua policy untuk anon / authenticated / public dihapus. Bucket staging-evidence tetap publik
--      (URL /object/public/... tidak memakai policy), hioki-uploads tetap privat.

-- 1-3. Tabel, view, sequence
do $$
declare
  r record;
  p record;
begin
  for r in
    select c.oid, c.relname, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    if r.relkind = 'S' then
      execute format('revoke all on sequence public.%I from anon, authenticated', r.relname);
      continue;
    end if;

    execute format('revoke all on table public.%I from anon, authenticated', r.relname);

    if r.relkind in ('r', 'p') then
      execute format('alter table public.%I enable row level security', r.relname);
      for p in select policyname from pg_policies where schemaname = 'public' and tablename = r.relname loop
        execute format('drop policy %I on public.%I', p.policyname, r.relname);
      end loop;
    end if;
  end loop;
end $$;

-- 4. Function / procedure: EXECUTE hanya untuk service_role
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on routine %s from public, anon, authenticated', f.sig);
    execute format('grant execute on routine %s to service_role', f.sig);
  end loop;
end $$;

-- 5. Default privileges untuk objek baru (role pembuat objek di Supabase: postgres; supabase_admin kalau diizinkan)
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public grant execute on functions to service_role;

do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from public, anon, authenticated';
exception when insufficient_privilege then
  raise notice 'lewati default privileges supabase_admin (tidak ada izin); objek baru dari Table Editor perlu dicek manual';
end $$;

-- 6. Storage: hapus policy yang berlaku untuk anon / authenticated / public (semua bucket)
do $$
declare p record;
begin
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'storage' and tablename in ('objects', 'buckets')
      and roles && array['anon', 'authenticated', 'public']::name[]
  loop
    execute format('drop policy %I on storage.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Cek setelah migration (semua harus 0 baris):
--
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and grantee in ('anon', 'authenticated');
--
--   select routine_name, grantee from information_schema.role_routine_grants
--   where routine_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC');
--
--   select tablename, policyname, roles from pg_policies
--   where schemaname in ('public', 'storage') and roles && array['anon', 'authenticated', 'public']::name[];
--
-- Dan dari luar (ganti URL / ANON): harus 401/403 "permission denied", bukan data:
--   curl "$SUPABASE_URL/rest/v1/vcp-op-orders?limit=1" -H "apikey: $ANON" -H "Authorization: Bearer $ANON"
--   curl -X POST "$SUPABASE_URL/rest/v1/rpc/inventory_summary" -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
--        -H "Content-Type: application/json" -d '{"p_delivery":"2026-01-01","p_limit":90}'
-- ---------------------------------------------------------------------------------------------
