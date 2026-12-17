// lib/dccApi.ts - SERVER ONLY. Pembungkus route handler /api/dcc/*: cek sesi + modul, parse id, error seragam.
import 'server-only';
import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/apiError';
import { requireApiAuth } from '@/lib/auth/session';
import type { AppModule, AuthenticatedUser } from '@/lib/auth/rbac';
import { DccError } from '@/lib/dccData';

export async function dccRoute(
  module: AppModule,
  fallback: string,
  fn: (user: AuthenticatedUser) => Promise<unknown>,
): Promise<NextResponse> {
  const auth = await requireApiAuth(module);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json(await fn(auth.user));
  } catch (e) {
    return handleApiError(e, fallback);
  }
}

export function parseId(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new DccError('ID tidak valid.');
  return n;
}

export async function readBody(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { throw new DccError('Body JSON tidak valid.'); }
}

/** Nama yang dicatat di hasil hitung (sama seperti scanner: nama lengkap dari sesi) */
export const actor = (u: AuthenticatedUser) => u.full_name || u.user_id;
