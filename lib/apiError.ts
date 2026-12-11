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
