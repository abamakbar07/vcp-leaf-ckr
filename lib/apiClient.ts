// lib/apiClient.ts - helper fetch JSON ke route /api/* dari komponen client (sesi dibawa cookie httpOnly).
// Melempar Error dengan pesan dari server supaya bisa langsung ditampilkan di toast.
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init || {};
  const res = await fetch(url, {
    cache: 'no-store',
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...(rest.headers || {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const extra = Array.isArray(j.errors) ? `\n${j.errors.slice(0, 5).map((e: { row: number; error: string }) => `Baris ${e.row}: ${e.error}`).join('\n')}` : '';
    throw new Error(`${j.error || `Gagal (${res.status})`}${extra}`);
  }
  return j as T;
}
