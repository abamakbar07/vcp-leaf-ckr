-- Phase 2a: Hioki Tools hanya lewat API server (/api/tools/hioki/*, service role).
-- JALANKAN SETELAH kode yang memakai /api/tools/hioki sudah live (kode lama di browser memakai anon key dan akan berhenti bekerja).

-- 1. Tabel: tutup akses langsung anon / authenticated
alter table public.hioki_uploads enable row level security;
revoke all on table public.hioki_uploads from anon, authenticated;

do $$
declare p record;
begin
  for p in
    select policyname from pg_policies where schemaname = 'public' and tablename = 'hioki_uploads'
  loop
    execute format('drop policy %I on public.hioki_uploads', p.policyname);
  end loop;
end $$;

-- 2. Bucket: privat (download hanya lewat signed URL dari server)
update storage.buckets set public = false where id = 'hioki-uploads';

-- 3. Hapus policy storage yang menyebut bucket hioki-uploads (upload/list/hapus oleh anon)
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ilike '%hioki-uploads%' or coalesce(with_check, '') ilike '%hioki-uploads%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- Cek manual setelah migration: policy yang tersisa di storage.objects TIDAK boleh mengizinkan anon
-- untuk semua bucket sekaligus (mis. qual = 'true' tanpa filter bucket_id):
--   select policyname, roles, cmd, qual, with_check from pg_policies
--   where schemaname = 'storage' and tablename = 'objects';
