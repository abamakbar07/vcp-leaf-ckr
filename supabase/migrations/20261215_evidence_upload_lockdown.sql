-- Phase 2c: upload foto evidence (scanner + dock) hanya lewat signed upload URL dari server (/api/uploads/evidence).
-- JALANKAN SETELAH kode Phase 2c sudah live (kode lama di browser upload langsung dengan anon key dan akan gagal).
--
-- Bucket staging-evidence TETAP publik (URL foto dipakai di report / surat jalan / dashboard).
-- Tabel scanner (scan_logs, po_status, picking, dispatch, monitoring) BELUM dikunci di sini: dashboard, export
-- dan surat jalan masih membacanya dari browser sampai Phase 2d. Lockdown tabel ada di migration Phase 2e.

do $$
declare p record;
begin
  -- 1. Hapus policy tulis (INSERT / UPDATE / DELETE) yang menyebut bucket staging-evidence
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and cmd in ('INSERT', 'UPDATE', 'DELETE')
      and (coalesce(qual, '') ilike '%staging-evidence%' or coalesce(with_check, '') ilike '%staging-evidence%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;

  -- 2. Policy ALL (baca + tulis sekaligus) diganti dengan policy baca saja,
  --    supaya download dari browser (rekap dock) tetap jalan sampai Phase 2d
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and cmd = 'ALL'
      and (coalesce(qual, '') ilike '%staging-evidence%' or coalesce(with_check, '') ilike '%staging-evidence%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and cmd = 'SELECT'
      and coalesce(qual, '') ilike '%staging-evidence%'
  ) then
    create policy staging_evidence_read on storage.objects
      for select to anon, authenticated using (bucket_id = 'staging-evidence');
  end if;
end $$;

-- Cek manual setelah migration: tidak boleh ada policy INSERT / UPDATE / DELETE / ALL yang berlaku untuk
-- staging-evidence, termasuk policy tanpa filter bucket (mis. with_check = 'true' untuk anon):
--   select policyname, roles, cmd, qual, with_check from pg_policies
--   where schemaname = 'storage' and tablename = 'objects';
