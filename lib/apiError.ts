// lib/apiError.ts - SERVER ONLY. Error 500 untuk route handler: detail (pesan DB, stack) hanya di log server,
// klien menerima pesan umum supaya struktur tabel / query tidak bocor.
import 'server-only';
import { NextResponse } from 'next/server';

export function logServerError(context: string, e: unknown) {
  console.error(`[api] ${context}`, e);
}

export function serverError(e: unknown, fallback: string, status = 500) {
  logServerError(fallback, e);
  return NextResponse.json({ error: fallback }, { status });
}

/** Error dengan pesan yang aman ditampilkan ke pengguna (validasi, konflik, tidak ditemukan) */
export class ApiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** ApiError -> pesan + status-nya; error lain -> 500 dengan pesan umum (detail ke log server) */
export function handleApiError(e: unknown, fallback: string) {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message }, { status: e.status });
  return serverError(e, fallback);
}
