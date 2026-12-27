// lib/apiClient.ts - helper fetch JSON ke route /api/* dari komponen client (sesi dibawa cookie httpOnly).
// Melempar ApiError dengan pesan dari server supaya bisa langsung ditampilkan di toast.

/** http = server menjawab dengan error; timeout / network = jawaban tidak diterima (data BISA SAJA sudah tersimpan) */
export type ApiErrorKind = 'http' | 'timeout' | 'network';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  /** true kalau request ini sudah pernah dikirim ulang (lihat apiScan) */
  retried = false;
  constructor(message: string, kind: ApiErrorKind, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

type ApiInit = Omit<RequestInit, 'signal'> & { json?: unknown; timeoutMs?: number; signal?: AbortSignal };

export async function api<T = unknown>(url: string, init?: ApiInit): Promise<T> {
  const { json, timeoutMs, signal, ...rest } = init || {};
  // Batas waktu hanya kalau diminta: import / export besar boleh lama
  const ctl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctl.abort();
  if (signal?.aborted) ctl.abort(); else signal?.addEventListener('abort', onAbort);
  const timer = timeoutMs ? setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs) : undefined;
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      ...rest,
      signal: ctl.signal,
      headers: json !== undefined ? { 'Content-Type': 'application/json', ...(rest.headers || {}) } : rest.headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
    const text = await res.text(); // jawaban terputus di tengah = error jaringan, bukan sukses dengan isi kosong
    let j: { error?: string; errors?: { row: number; error: string }[] } | null = {};
    try { j = JSON.parse(text); } catch { /* bukan JSON: pakai pesan umum di bawah */ }
    if (!res.ok) {
      const extra = Array.isArray(j?.errors) ? `\n${j.errors.slice(0, 5).map(e => `Baris ${e.row}: ${e.error}`).join('\n')}` : '';
      throw new ApiError(`${j?.error || `Gagal (${res.status})`}${extra}`, 'http', res.status);
    }
    return j as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (timedOut) throw new ApiError('Server tidak menjawab. Cek sinyal.', 'timeout');
    if (signal?.aborted) throw e; // dibatalkan pemanggil
    throw new ApiError('Koneksi terputus. Cek sinyal.', 'network');
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export const SCAN_TIMEOUT_MS = 8000;
const SCAN_RETRY_DELAYS_MS = [500, 1500];

/**
 * Simpan scan: ada batas waktu, dan dikirim ulang otomatis kalau jawabannya tidak diterima atau server error (5xx).
 * Hanya untuk route yang aman diulang (scan yang sama ditolak sebagai duplikat oleh database).
 * retried = true: percobaan sebelumnya mungkin sudah tersimpan, jadi jawaban "duplikat" bisa berarti "sudah tersimpan".
 */
export async function apiScan<T = unknown>(url: string, init?: ApiInit): Promise<{ data: T; retried: boolean }> {
  for (let attempt = 0; ; attempt++) {
    try {
      return { data: await api<T>(url, { timeoutMs: SCAN_TIMEOUT_MS, ...init }), retried: attempt > 0 };
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      e.retried = attempt > 0;
      const transient = e.kind !== 'http' || e.status >= 500;
      if (!transient || attempt >= SCAN_RETRY_DELAYS_MS.length) throw e;
      await new Promise(r => setTimeout(r, SCAN_RETRY_DELAYS_MS[attempt]));
    }
  }
}
