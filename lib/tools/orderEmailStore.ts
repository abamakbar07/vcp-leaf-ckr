/* eslint-disable @typescript-eslint/no-explicit-any */
// lib/tools/orderEmailStore.ts - penyimpanan lokal tool "Order Email" (IndexedDB di browser admin).
// Hanya hasil baca (baris order per email), BUKAN file .msg / PDF. Tidak ada yang dikirim ke server atau database.
import type { Acks, StoredEmail } from './orderEmail';

const DB_NAME = 'vcp_order_email';
const STORE = 'kv';

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const rq = indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
    });
  }
  return dbp;
}

async function kvGet<T>(key: string): Promise<T | undefined> {
  const d = await db();
  return new Promise(resolve => {
    const r = d.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result as T | undefined);
    r.onerror = () => resolve(undefined);
  });
}

async function kvSet(key: string, value: unknown): Promise<void> {
  const d = await db();
  return new Promise(resolve => {
    const t = d.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(value, key);
    t.oncomplete = () => resolve();
    t.onerror = () => resolve();
  });
}

export interface OrderEmailState {
  emails: Record<string, StoredEmail>;
  acks: Acks;
  /** nama|ukuran|lastModified file .msg yang sudah dibaca -> id email (supaya scan ulang tidak membaca ulang) */
  seenFiles: Record<string, string>;
}

export async function loadState(): Promise<OrderEmailState> {
  const [emails, acks, seenFiles] = await Promise.all([
    kvGet<Record<string, StoredEmail>>('emails'), kvGet<Acks>('acks'), kvGet<Record<string, string>>('seenFiles'),
  ]);
  return { emails: emails || {}, acks: acks || {}, seenFiles: seenFiles || {} };
}

export async function saveState(s: OrderEmailState): Promise<void> {
  await Promise.all([kvSet('emails', s.emails), kvSet('acks', s.acks), kvSet('seenFiles', s.seenFiles)]);
}

/** Handle folder inbox (File System Access API, Chrome/Edge) supaya cukup pilih folder sekali */
export const getDirHandle = () => kvGet<any>('dirHandle');
export const setDirHandle = (h: any) => kvSet('dirHandle', h);
