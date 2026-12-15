import { HttpRequest } from '@angular/common/http';
import { Injectable } from '@angular/core';

/** GET reads kept for offline use: the signed-in user's collections and decks. */
const CACHEABLE_GET = /^\/api\/(collections|decks)(\/|\?|$)/;
/** Never kept, though they match: an export is a file with a name, value history is a chart. */
const NOT_KEPT = /\/(export|value-history)(\/|\?|$)/;
/**
 * The only POST kept, by an explicit allowlist: a collection's cards load through
 * `POST /api/collections/{id}/query`, a read with its filters in the body. No other POST is.
 */
const CACHEABLE_POST = /^\/api\/collections\/[^/?]+\/query$/;
/** An entry older than this is not served, and is deleted the next time anything is saved. */
export const OFFLINE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** The most reads kept; the oldest go first. Bodies are list JSON, so this stays a few MB. */
export const OFFLINE_MAX_ENTRIES = 200;

const DB_NAME = 'mtg-offline-reads';
const STORE = 'reads';
const SAVED_AT = 'savedAt';

export interface CachedRead {
  key: string;
  body: unknown;
  savedAt: number;
}

/** Whether `request` is a read the offline cache keeps. Writes never are. */
export function isCacheableRead(request: HttpRequest<unknown>): boolean {
  const url = request.urlWithParams;
  if (request.method === 'POST') return CACHEABLE_POST.test(url);
  return request.method === 'GET' && CACHEABLE_GET.test(url) && !NOT_KEPT.test(url);
}

/** JSON with every object's keys in order, so two equal bodies always read the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      // mutation-gate equivalent `a <= b`: an object's keys are unique, so a never equals b
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * The cache key of one user's copy of one read: the owner, the URL and, for the query POST,
 * a SHA-256 of the canonical body, so another filter is another entry. The owner is part of
 * the key, so no user is served another's. Null where the browser has no WebCrypto (an
 * insecure origin): that read is then simply not kept.
 */
export async function offlineKey(
  owner: string,
  request: HttpRequest<unknown>,
): Promise<string | null> {
  const key = `${owner.toLowerCase()}\n${request.urlWithParams}`;
  if (request.method === 'GET') return key;
  const subtle = globalThis.crypto.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalJson(request.body)),
  );
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${key}\n${hex}`;
}

export function isFresh(savedAt: number, now: number): boolean {
  return now - savedAt <= OFFLINE_MAX_AGE_MS;
}

/**
 * Keeps the last good response of the signed-in user's collection and deck reads in
 * IndexedDB, so the lists still open when the connection drops (#152). Only response bodies
 * are stored, never request headers, so no token reaches the store.
 *
 * Sign-out clears it, and every clear starts a new generation: a response that was in flight
 * when the user signed out carries the old one and is dropped, not saved after the clear.
 * When IndexedDB is missing or refused the cache keeps nothing and serves nothing.
 */
@Injectable({ providedIn: 'root' })
export class OfflineReadCache {
  private db: Promise<IDBDatabase | null> | null = null;
  private current = 0;
  /** Set when a clear could not remove the copy: this session then neither reads nor saves. */
  private unusable = false;

  /** The session generation now. A write started under an older one is dropped. */
  get generation(): number {
    return this.current;
  }

  async put(
    owner: string,
    request: HttpRequest<unknown>,
    body: unknown,
    generation = this.current,
    now = Date.now(),
  ): Promise<void> {
    const key = await offlineKey(owner, request);
    const db = await this.open();
    // Checked after the last await, so no clear can slip in before the write is queued.
    if (!db || !key || generation !== this.current) return;
    // A full disk, or a body IndexedDB cannot clone, fails the save, not the read it came from.
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      store.put({ key, body, savedAt: now } satisfies CachedRead);
      this.trim(store, now);
      await done(tx);
    } catch (error) {
      console.error('[OfflineReadCache] save failed', error);
    }
  }

  async get(
    owner: string,
    request: HttpRequest<unknown>,
    now = Date.now(),
  ): Promise<CachedRead | null> {
    const key = await offlineKey(owner, request);
    const db = await this.open();
    if (!db || !key) return null;
    const entry = await result<CachedRead | undefined>(
      db.transaction(STORE, 'readonly').objectStore(STORE).get(key),
    );
    return entry && isFresh(entry.savedAt, now) ? entry : null;
  }

  /**
   * Forgets every saved copy. If the store cannot be cleared the whole database is deleted;
   * if even that fails, the failure is logged and this session stops serving the cache, so
   * the copy that could not be removed is never shown. Never rejects.
   */
  async clear(): Promise<void> {
    // mutation-gate equivalent `this.current--`: any change of generation drops the older writes
    this.current++;
    const db = await this.open();
    if (!db) return;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      await done(tx);
    } catch (error) {
      console.error('[OfflineReadCache] clear failed; deleting the database', error);
      await this.deleteDatabase();
    }
  }

  /** Our own connection closes itself on the delete's versionchange, as every other does. */
  private async deleteDatabase(): Promise<void> {
    // The next read or write opens a fresh database, queued behind this delete.
    this.db = null;
    try {
      await result(indexedDB.deleteDatabase(DB_NAME));
    } catch (error) {
      this.unusable = true;
      console.error('[OfflineReadCache] could not delete the database', error);
    }
  }

  /**
   * In `store`'s transaction: deletes every entry past the age limit, then, once those are
   * gone, the oldest one if the save just passed the cap (each save adds one entry, so one
   * over is the most there can be). Walks the savedAt index, so no saved body is read.
   */
  private trim(store: IDBObjectStore, now: number): void {
    const bySavedAt = store.index(SAVED_AT);
    const stale = IDBKeyRange.upperBound(now - OFFLINE_MAX_AGE_MS, true);
    bySavedAt.openKeyCursor(stale).onsuccess = function () {
      if (this.result) {
        store.delete(this.result.primaryKey);
        this.result.continue();
        return;
      }
      store.count().onsuccess = function () {
        if (this.result <= OFFLINE_MAX_ENTRIES) return;
        bySavedAt.openKeyCursor().onsuccess = function () {
          store.delete(this.result!.primaryKey);
        };
      };
    };
  }

  private open(): Promise<IDBDatabase | null> {
    if (this.unusable) return Promise.resolve(null);
    this.db ??= new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () =>
          request.result
            .createObjectStore(STORE, { keyPath: 'key' })
            .createIndex(SAVED_AT, SAVED_AT);
        request.onsuccess = () => {
          const db = request.result;
          // Another tab, or a failed clear, is deleting the database: let it, and reopen later.
          db.onversionchange = () => {
            db.close();
            this.db = null;
          };
          resolve(db);
        };
        // Private browsing can refuse IndexedDB; the app then simply has no offline copy.
        request.onerror = () => resolve(null);
      } catch {
        // Blocked site data throws SecurityError at once, and so does a missing indexedDB.
        resolve(null);
      }
    });
    return this.db;
  }
}

function result<T>(request: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
