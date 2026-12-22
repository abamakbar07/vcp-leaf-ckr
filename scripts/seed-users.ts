import { config } from 'dotenv';
config({ path: '.env.local' });
config(); // fallback to .env if present

import { createClient } from '@supabase/supabase-js';
import { escapeLike, generateSecurePin, hashPin } from '../lib/auth/crypto';
import type { UserRole } from '../lib/auth/rbac';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey);

interface SeedAccount {
  user_id: string;
  full_name: string;
  role: UserRole;
  is_super_user?: boolean;
}

// Fictional sample accounts. This repo is public: never put real staff names or login IDs here.
const PREDEFINED_USERS: SeedAccount[] = [
  // Level 1 — Administrator
  { user_id: 'Admin', full_name: 'Admin', role: 'Administrator' },
  { user_id: 'Bagas', full_name: 'Bagas', role: 'Administrator', is_super_user: true },

  // Level 3 — Management (Dashboard Only)
  { user_id: 'Wibowo', full_name: 'Wibowo', role: 'Management' },
  { user_id: 'Hartono', full_name: 'Hartono', role: 'Management' },
  { user_id: 'Siregar', full_name: 'Siregar', role: 'Management' },
  { user_id: 'Customer', full_name: 'Customer', role: 'Management' },

  // Level 2 — Admin (Operational + Dashboard + Admin)
  { user_id: 'Dimas', full_name: 'Dimas', role: 'Admin' },
  { user_id: 'Galih', full_name: 'Galih', role: 'Admin' },
  { user_id: 'Reza', full_name: 'Reza', role: 'Admin' },

  // Level 4 — Checker (Operational + Dashboard)
  { user_id: 'Joko', full_name: 'Joko', role: 'Checker' },
  { user_id: 'Slamet', full_name: 'Slamet', role: 'Checker' },
  { user_id: 'Bayu', full_name: 'Bayu', role: 'Checker' },
  { user_id: 'Eko', full_name: 'Eko', role: 'Checker' },
  { user_id: 'Wahyu', full_name: 'Wahyu', role: 'Checker' },

  // Level 5 — FD (Operational + Dashboard)
  { user_id: 'Putra', full_name: 'Putra', role: 'FD' },
  { user_id: 'Dedi', full_name: 'Dedi', role: 'FD' },
  { user_id: 'Rizky', full_name: 'Rizky', role: 'FD' },
  { user_id: 'Surya', full_name: 'Surya', role: 'FD' },
  { user_id: 'Hendra', full_name: 'Hendra', role: 'FD' },
  { user_id: 'Lukman', full_name: 'Lukman', role: 'FD' },
  { user_id: 'Tono', full_name: 'Tono', role: 'FD' },
  { user_id: 'Arief', full_name: 'Arief', role: 'FD' },
  { user_id: 'Fajar', full_name: 'Fajar', role: 'FD' },
  { user_id: 'Iwan', full_name: 'Iwan', role: 'FD' },
  { user_id: 'Gilang', full_name: 'Gilang', role: 'FD' },
  { user_id: 'Teguh', full_name: 'Teguh', role: 'FD' },
];

async function seedUsers() {
  const issuedPins = new Set<string>();
  const credentialSheet: Array<{ user_id: string; full_name: string; role: string; pin: string }> = [];

  for (const acct of PREDEFINED_USERS) {
    const { data: existing } = await supabase
      .from('app_users')
      .select('id')
      .ilike('user_id', escapeLike(acct.user_id))
      .maybeSingle();

    if (existing) {
      console.log(`[SKIP] ${acct.user_id} already exists.`);
      continue;
    }

    const pin = generateSecurePin(issuedPins);
    issuedPins.add(pin);

    const { error } = await supabase.from('app_users').insert({
      user_id: acct.user_id,
      full_name: acct.full_name,
      role: acct.role,
      is_super_user: Boolean(acct.is_super_user),
      pin_hash: await hashPin(pin),
      must_change_pin: true,
      is_active: true,
      created_by: 'SYSTEM_SEED',
    });

    if (error) {
      console.error(`[ERROR] Failed to seed ${acct.user_id}:`, error.message);
      continue;
    }

    credentialSheet.push({
      user_id: acct.user_id,
      full_name: acct.full_name,
      role: acct.role,
      pin,
    });
  }

  console.log('\n=== INITIAL CREDENTIALS ===');
  console.table(credentialSheet);
}

seedUsers();