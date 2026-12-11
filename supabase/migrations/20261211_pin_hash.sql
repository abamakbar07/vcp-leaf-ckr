-- Security hardening: PIN disimpan sebagai hash argon2id (kolom pin_hash), bukan plaintext.
-- Urutan deploy:
--   1. Jalankan migration ini.
--   2. Jalankan `npx tsx scripts/hash-pins.ts` (backfill pin_hash dari kolom pin plaintext lama).
--   3. Deploy kode baru (login/ganti PIN/reset PIN memakai pin_hash).
--   4. Setelah login semua akun terverifikasi normal, jalankan 20261212_drop_plain_pin.sql.

alter table public.app_users add column if not exists pin_hash text;

-- Kolom pin lama dibuat nullable supaya user baru (yang hanya punya pin_hash) bisa disimpan sebelum kolom di-drop.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_users' and column_name = 'pin'
  ) then
    execute 'alter table public.app_users alter column pin drop not null';
  end if;
end $$;

-- Rate limit login per IP menghitung LOGIN_FAILED terbaru per ip_address
create index if not exists idx_auth_audit_logs_ip_created_at
  on public.auth_audit_logs (ip_address, created_at desc);
