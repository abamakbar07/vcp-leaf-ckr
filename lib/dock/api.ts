/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/dock/api.ts - SERVER ONLY. Helper kecil untuk route handler /api/dock/*
import { NextResponse } from 'next/server';
import { DockError } from './data';
import { logServerError } from '@/lib/apiError';

export function errorResponse(e: any, fallback: string) {
  if (e instanceof DockError) return NextResponse.json({ error: e.message }, { status: e.status });
  logServerError(fallback, e);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export function parseId(v: string): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function readJson(request: Request): Promise<any | null> {
  try { return await request.json(); } catch { return null; }
}

export function clientIp(request: Request): string {
  const h = request.headers;
  return (h.get('x-forwarded-for')?.split(',')[0] || h.get('x-real-ip') || 'unknown').trim();
}

// Rate limit sederhana per IP (in-memory, per instance server; best-effort untuk form publik)
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return true; }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) { // bersihkan supaya tidak tumbuh tanpa batas
    for (const [k, v] of hits) if (v.every(t => now - t >= windowMs)) hits.delete(k);
  }
  return false;
}
