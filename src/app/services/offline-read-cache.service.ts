import { HttpRequest } from '@angular/common/http';
import { Injectable } from '@angular/core';

/** Reads that are kept for offline use: the signed-in user's collections and decks. */
const CACHEABLE_READ = /^\/api\/(collections|decks)(\/|\?|$)/;
/** An entry older than this is not served: a month-old list is worse than an honest error. */
export const OFFLINE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** The most reads kept; the oldest go first. Bodies are list JSON, so this stays a few MB. */
export const OFFLINE_MAX_ENTRIES = 200;

const DB_NAME = 'mtg-offline-reads';
const STORE = 'reads';

export interface CachedRead {
  key: string;
  body: unknown;
  savedAt: number;
}

/** Whether `request` is a read the offline cache keeps. Writes never are. */
export function isCacheableRead(request: HttpRequest<unknown>): boolean {
  return request.method === 'GET' && CACHEABLE_READ.test(request.urlWithParams);
}

/** One user's copy of one read. The owner is part of the key, so no user is served another's. */
export function offlineKey(owner: string, url: string): string {
  return `${owner.toLowerCase()}\n${url}`;
}

export function isFresh(savedAt: number, now: number): boolean {
  return now - savedAt <= OFFLINE_MAX_AGE_MS;
}

/**
 * Keeps the last good response of the signed-in user's collection and deck reads in
 * IndexedDB, so the lists still open when the connection drops (#152). Only response bodies
 * are stored, never request headers, so no token reaches the store. Sign-out clears it.
 */
@Injectable({ providedIn: 'root' })
export class OfflineReadCache {
  private db: Promise<IDBDatabase | null> | null = null;

  async put(owner: string, url: string, body: unknown, now = Date.now()): Promise<void> {
    const db = await this.open();
    if (!db) return;
    const entry: CachedRead = { key: offlineKey(owner, url), body, savedAt: now };
    await this.run(db, 'readwrite', (store) => store.put(entry));
    await this.trim(db);
  }

  async get(owner: string, url: string, now = Date.now()): Promise<CachedRead | null> {
    const db = await this.open();
    if (!db) return null;
    const entry = await this.run<CachedRead | undefined>(db, 'readonly', (store) =>
      store.get(offlineKey(owner, url)),
    );
    return entry && isFresh(entry.savedAt, now) ? entry : null;
  }

  async clear(): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await this.run(db, 'readwrite', (store) => store.clear());
  }

  /** Drops the oldest entries past the cap. */
  private async trim(db: IDBDatabase): Promise<void> {
    const all = await this.run<CachedRead[]>(db, 'readonly', (store) => store.getAll());
    const excess = all.length - OFFLINE_MAX_ENTRIES;
    if (excess <= 0) return;
    const oldest = [...all].sort((a, b) => a.savedAt - b.savedAt).slice(0, excess);
    await Promise.all(oldest.map((e) => this.run(db, 'readwrite', (s) => s.delete(e.key))));
  }

  private open(): Promise<IDBDatabase | null> {
    this.db ??= new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
      request.onsuccess = () => resolve(request.result);
      // Private browsing can refuse IndexedDB; the app then simply has no offline copy.
      request.onerror = () => resolve(null);
    });
    return this.db;
  }

  private run<T>(
    db: IDBDatabase,
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  }
}
