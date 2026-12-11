import crypto from 'crypto';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';

export function isValidPinFormat(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}

/** Format User ID yang valid (sama dengan aturan pembuatan user di Admin) */
export function isValidUserIdFormat(userId: string): boolean {
  return /^[a-zA-Z0-9._-]{2,32}$/.test(userId);
}

/** Escape karakter wildcard LIKE/ILIKE (%, _, \\) supaya .ilike() menjadi pencocokan persis */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function isWeakPin(pin: string): boolean {
  if (!isValidPinFormat(pin)) return true;
  if (/^(\d)\1{5}$/.test(pin)) return true;
  if (/^(\d{2})\1{2}$/.test(pin) || /^(\d{3})\1$/.test(pin)) return true;

  const digits = pin.split('').map(Number);
  let asc = true;
  let desc = true;
  for (let i = 1; i < digits.length; i++) {
    if (digits[i] !== digits[i - 1] + 1) asc = false;
    if (digits[i] !== digits[i - 1] - 1) desc = false;
  }
  return asc || desc;
}

export function generateSecurePin(excludeSet?: Set<string>): string {
  for (let attempt = 0; attempt < 500; attempt++) {
    const raw = crypto.randomInt(0, 1_000_000);
    const pin = String(raw).padStart(6, '0');
    if (isWeakPin(pin)) continue;
    if (excludeSet?.has(pin)) continue;
    return pin;
  }
  throw new Error('Failed to generate unique non-predictable 6-digit PIN');
}

// argon2id (default algoritma @node-rs/argon2) dengan parameter OWASP: 19 MiB, 2 iterasi, 1 thread
const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

// Hash dummy dipakai saat user tidak ditemukan / belum punya hash, supaya waktu respons login sama
let dummyHashPromise: Promise<string> | null = null;
const dummyHash = () => (dummyHashPromise ??= argon2Hash('000000-dummy-pin', ARGON2_OPTIONS));

export function hashPin(pin: string): Promise<string> {
  return argon2Hash(pin, ARGON2_OPTIONS);
}

/** Verifikasi PIN terhadap hash argon2 di app_users.pin_hash. Selalu menjalankan argon2 (timing konstan). */
export async function verifyPinHash(inputPin: string, storedHash: string | null | undefined): Promise<boolean> {
  const target = storedHash || (await dummyHash());
  let match = false;
  try {
    match = await argon2Verify(target, isValidPinFormat(inputPin) ? inputPin : '');
  } catch {
    match = false;
  }
  return Boolean(storedHash) && isValidPinFormat(inputPin) && match;
}

export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}