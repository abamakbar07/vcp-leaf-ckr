-- Langkah terakhir hardening PIN: hapus kolom PIN plaintext.
-- JALANKAN HANYA setelah scripts/hash-pins.ts sukses dan kode baru (pin_hash) sudah live.
-- Cek dulu: select count(*) from public.app_users where pin_hash is null;  -- harus 0

alter table public.app_users drop column if exists pin;
alter table public.app_users alter column pin_hash set not null;
