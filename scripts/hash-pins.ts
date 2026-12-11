// One-off: backfill app_users.pin_hash (argon2id) dari kolom pin plaintext lama.
// Jalankan setelah supabase/migrations/20261211_pin_hash.sql:  npx tsx scripts/hash-pins.ts
// Aman diulang: hanya memproses baris yang pin_hash-nya masih kosong. Tidak pernah mencetak PIN.
import { config } from 'dotenv';
config({ path: '.env.local' });
config();

import { createClient } from '@supabase/supabase-js';
import { hashPin, isValidPinFormat } from '../lib/auth/crypto';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: users, error } = await supabase
    .from('app_users')
    .select('id, user_id, pin')
    .is('pin_hash', null);

  if (error) {
    console.error('Failed to load users:', error.message);
    process.exit(1);
  }

  let hashed = 0;
  const invalid: string[] = [];
  for (const u of users ?? []) {
    const pin = typeof u.pin === 'string' ? u.pin.trim() : '';
    if (!isValidPinFormat(pin)) {
      invalid.push(u.user_id);
      continue;
    }
    const { error: upErr } = await supabase
      .from('app_users')
      .update({ pin_hash: await hashPin(pin) })
      .eq('id', u.id)
      .is('pin_hash', null);
    if (upErr) {
      console.error(`[ERROR] ${u.user_id}: ${upErr.message}`);
      continue;
    }
    hashed++;
  }

  console.log(`Hashed ${hashed} of ${users?.length ?? 0} account(s) without pin_hash.`);
  if (invalid.length) {
    console.warn(`No valid plaintext PIN for: ${invalid.join(', ')} -> reset their PIN from the Admin panel.`);
  }
}

main();
