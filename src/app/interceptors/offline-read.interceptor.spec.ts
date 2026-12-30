import { HttpClient, HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { firstValueFrom } from 'rxjs';
import {
  canonicalJson,
  offlineKey,
  OFFLINE_MAX_AGE_MS,
  OFFLINE_MAX_ENTRIES,
  OfflineReadCache,
} from '../services/offline-read-cache.service';
import { ToastService } from '../services/toast.service';
import { OfflineNoticeService } from '../shared/offline-notice.service';
import { selectUsername } from '../store/auth/auth.selectors';
import { offlineReadInterceptor } from './offline-read.interceptor';
import { serverReachInterceptor } from './server-reach.interceptor';

/** Waits for the cache's IndexedDB work, which runs outside the HTTP stream. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const read = (url: string, method = 'GET', body: unknown = null) =>
  new HttpRequest(method, url, body);

/** The keys actually in the database, read through a connection of the spec's own. */
function storedKeys(): Promise<string[]> {
  return new Promise((resolve) => {
    const open = indexedDB.open('mtg-offline-reads');
    // No database yet: do not create an empty one the cache would then find without its store.
    open.onupgradeneeded = () => open.transaction!.abort();
    open.onerror = () => resolve([]);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('reads')) {
        db.close();
        return resolve([]);
      }
      const keys = db.transaction('reads').objectStore('reads').getAllKeys();
      keys.onsuccess = () => {
        db.close();
        resolve((keys.result as string[]).map((k) => k.split('\n')[1]));
      };
    };
  });
}

/** An IndexedDB that refuses to open, as private browsing can. */
function refuseIndexedDb(): void {
  spyOn(indexedDB, 'open').and.callFake(() => {
    const request = {} as IDBOpenDBRequest;
    setTimeout(() => request.onerror?.call(request, new Event('error')));
    return request;
  });
}

/**
 * Call inside a describe. A mutant that leaves an IndexedDB promise unsettled then fails its
 * spec in 2.5 s instead of hanging to StrykerJS's timeout, which restarts Karma and spent the
 * mutation gate's whole 15-minute budget on this file. Every spec here settles in well under.
 */
function failHangsFast(): void {
  let usual = 0;
  beforeAll(() => {
    usual = jasmine.DEFAULT_TIMEOUT_INTERVAL;
    jasmine.DEFAULT_TIMEOUT_INTERVAL = 2500;
  });
  afterAll(() => (jasmine.DEFAULT_TIMEOUT_INTERVAL = usual));
}

/** Blocked site data: indexedDB.open throws at once instead of failing its request. */
function blockIndexedDb(): void {
  spyOn(indexedDB, 'open').and.throwError(new DOMException('blocked', 'SecurityError'));
}

describe('offlineReadInterceptor', () => {
  failHangsFast();
  let http: HttpClient;
  let backend: HttpTestingController;
  let store: MockStore;
  let cache: OfflineReadCache;

  const signIn = (username: string | null) => {
    store.overrideSelector(selectUsername, username);
    store.refreshState();
  };

  /** Answers the request once from the server, then lets the cache write land. */
  async function loadOnline(url: string, body: object, sent?: object): Promise<unknown> {
    const done = firstValueFrom(sent ? http.post(url, sent) : http.get(url));
    backend.expectOne(url).flush(body);
    const answer = await done;
    await settle();
    return answer;
  }

  /** Requests `url` with the connection down: the request never reaches a server. */
  async function loadOffline(url: string, method = 'GET', body: object = {}): Promise<unknown> {
    const result = firstValueFrom(http.request(method, url, { body })).then(
      (answer) => ({ body: answer }),
      (error) => ({ status: error.status as number }),
    );
    backend.expectOne(url).error(new ProgressEvent('error'), { status: 0 });
    return result;
  }

  const status = () => TestBed.inject(ToastService).status();

  async function setUp(): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        // In the shipped order: the reach interceptor is what takes the notice down.
        provideHttpClient(withInterceptors([offlineReadInterceptor, serverReachInterceptor])),
        provideHttpClientTesting(),
        provideMockStore(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    store = TestBed.inject(MockStore);
    cache = TestBed.inject(OfflineReadCache);
    await cache.clear();
    signIn('alice');
  }

  beforeEach(setUp);

  afterEach(() => {
    backend.verify();
    // overrideSelector writes into the shared memoized selector: left set, every later spec
    // that reads selectUsername would see "alice" (it broke collection-undo's specs).
    store.resetSelectors();
  });

  it('opens a collection offline after one online visit', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1', cards: 3 });

    expect(await loadOffline('/api/collections/c1')).toEqual({ body: { id: 'c1', cards: 3 } });
  });

  it('opens a deck list offline after one online visit', async () => {
    await loadOnline('/api/decks?page=1', [{ id: 'd1' }]);

    expect(await loadOffline('/api/decks?page=1')).toEqual({ body: [{ id: 'd1' }] });
  });

  it("opens a collection's cards offline: the query POST is a read and is kept", async () => {
    const query = { page: 1, sort: 'name' };
    await loadOnline('/api/collections/c1/query', { cards: ['Sol Ring'] }, query);

    expect(await loadOffline('/api/collections/c1/query', 'POST', query)).toEqual({
      body: { cards: ['Sol Ring'] },
    });
  });

  it('serves a query copy only for the same filters, whatever order they were written in', async () => {
    await loadOnline('/api/collections/c1/query', { cards: ['a'] }, { page: 1, sort: 'name' });

    expect(
      await loadOffline('/api/collections/c1/query', 'POST', { sort: 'name', page: 1 }),
    ).toEqual({ body: { cards: ['a'] } });
    expect(
      await loadOffline('/api/collections/c1/query', 'POST', { page: 2, sort: 'name' }),
    ).toEqual({ status: 0 });
  });

  it('keeps no POST but the collection query', async () => {
    await loadOnline('/api/collections/c1/rows', [{ id: 'r' }], ['o1']);
    await loadOnline('/api/collections', { id: 'new' }, { name: 'New' });
    await loadOnline('/api/collections/c1/queryx', { id: 'x' }, {});
    await loadOnline('/api/decks/d1/query', { id: 'd' }, {});
    await loadOnline('/proxy/api/collections/c1/query', { id: 'p' }, {});

    expect(await loadOffline('/api/collections/c1/rows', 'POST', ['o1'])).toEqual({ status: 0 });
    expect(await loadOffline('/api/collections', 'POST', { name: 'New' })).toEqual({ status: 0 });
    expect(await loadOffline('/api/collections/c1/queryx', 'POST')).toEqual({ status: 0 });
    expect(await loadOffline('/api/decks/d1/query', 'POST')).toEqual({ status: 0 });
    expect(await loadOffline('/proxy/api/collections/c1/query', 'POST')).toEqual({ status: 0 });
  });

  it('keeps no export file and no value history', async () => {
    const urls = [
      '/api/collections/c1/export?format=csv',
      '/api/collections/c1/export/limits',
      '/api/decks/d1/export',
      '/api/collections/c1/value-history?days=30',
    ];
    for (const url of urls) await loadOnline(url, { file: url });

    for (const url of urls)
      expect(await loadOffline(url))
        .withContext(url)
        .toEqual({ status: 0 });
  });

  it('fails a read that alone stays broken instead of serving its saved copy (#1110)', async () => {
    await loadOnline('/api/decks/d1', { id: 'd1' });
    spyOn(TestBed.inject(OfflineNoticeService), 'answeringElsewhere').and.returnValue(true);

    expect(await loadOffline('/api/decks/d1')).toEqual({ status: 0 });
  });

  it('says the lists on screen are a saved copy, and that the device is offline', async () => {
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(false);
    await loadOnline('/api/collections', [{ id: 'c1' }]);
    await loadOffline('/api/collections');

    expect(status()).toMatch(/^You’re offline\. Lists from .+\. Changes won’t save\.$/);
  });

  it('says the server cannot be reached when the device itself is online', async () => {
    spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(true);
    await loadOnline('/api/collections', [{ id: 'c1' }]);
    await loadOffline('/api/collections');
    await loadOffline('/api/collections');

    expect(status()).toMatch(/^Can’t reach the server\. Lists from .+\./);
    // A request merely sent is not an answer: no "Back online." between the two failures.
    expect(await firstValueFrom(TestBed.inject(ToastService).toasts$)).toEqual([]);
  });

  it('takes the notice away when the server answers again', async () => {
    await loadOnline('/api/collections', [{ id: 'c1' }]);
    await loadOffline('/api/collections');
    await loadOnline('/api/collections', [{ id: 'c1' }]);

    expect(status()).toBeNull();
  });

  it('never serves one user the copy another user saved', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });
    signIn('bob');

    expect(await loadOffline('/api/collections/c1')).toEqual({ status: 0 });
  });

  it('keeps nothing for a signed-out visitor', async () => {
    signIn(null);
    await loadOnline('/api/collections/c1', { id: 'c1' });
    signIn('alice');

    expect(await loadOffline('/api/collections/c1')).toEqual({ status: 0 });
  });

  it('drops a response that lands after the copy was cleared at sign-out', async () => {
    const answer = firstValueFrom(http.get('/api/collections'));
    await cache.clear();
    backend.expectOne('/api/collections').flush([{ id: 'secret' }]);
    await answer;
    await settle();

    expect(await loadOffline('/api/collections')).toEqual({ status: 0 });
  });

  it('drops a response that lands after another user signed in', async () => {
    const answer = firstValueFrom(http.get('/api/collections'));
    signIn('bob');
    backend.expectOne('/api/collections').flush([{ id: 'secret' }]);
    await answer;
    await settle();
    signIn('alice');

    expect(await loadOffline('/api/collections')).toEqual({ status: 0 });
  });

  it('keeps no reads other than collections and decks', async () => {
    await loadOnline('/api/cards/search?q=bolt', [{ name: 'Lightning Bolt' }]);
    await loadOnline('/api/collectionsx', [{ id: 'x' }]);
    await loadOnline('/proxy/api/collections', [{ id: 'p' }]);

    expect(await loadOffline('/api/cards/search?q=bolt')).toEqual({ status: 0 });
    expect(await loadOffline('/api/collectionsx')).toEqual({ status: 0 });
    expect(await loadOffline('/proxy/api/collections')).toEqual({ status: 0 });
  });

  it('keeps no answer to a write, so the same write made offline fails', async () => {
    const write = firstValueFrom(http.put('/api/collections/c1', { name: 'Binder' }));
    backend.expectOne('/api/collections/c1').flush({ id: 'c1' });
    await write;
    await settle();

    expect(await loadOffline('/api/collections/c1', 'PUT', { name: 'Binder' })).toEqual({
      status: 0,
    });
  });

  it('does not hide a server error behind the saved copy', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });

    const result = firstValueFrom(http.get('/api/collections/c1')).catch((e) => e.status);
    backend.expectOne('/api/collections/c1').flush(
      { title: 'An error occurred', status: 500 },
      {
        status: 500,
        statusText: 'Error',
        headers: { 'content-type': 'application/problem+json' },
      },
    );
    expect(await result).toBe(500);
  });

  it('serves the saved copy when a proxy answers for a stopped API (500, no JSON)', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });

    const result = firstValueFrom(http.get('/api/collections/c1'));
    backend.expectOne('/api/collections/c1').flush('', {
      status: 500,
      statusText: 'Internal Server Error',
      headers: { 'content-type': 'text/plain' },
    });
    expect(await result).toEqual({ id: 'c1' });
    expect(status()).toContain('Lists from');
  });

  it('forgets every saved copy on clear', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });
    await cache.clear();

    expect(await loadOffline('/api/collections/c1')).toEqual({ status: 0 });
  });

  describe('with IndexedDB unavailable', () => {
    /** A fresh module, so the cache opens the stubbed IndexedDB, not the connection above. */
    async function restartWith(stub: () => void): Promise<void> {
      backend.verify();
      store.resetSelectors();
      TestBed.resetTestingModule();
      stub();
      await setUp();
    }

    it('still answers a read online and fails one offline with the usual status 0', async () => {
      await restartWith(refuseIndexedDb);
      expect(await loadOnline('/api/collections', [{ id: 'c1' }])).toEqual([{ id: 'c1' }]);

      expect(await loadOffline('/api/collections')).toEqual({ status: 0 });
    });

    it('fails an offline read with status 0, not the SecurityError, when open throws', async () => {
      await restartWith(blockIndexedDb);
      expect(await loadOnline('/api/collections', [{ id: 'c1' }])).toEqual([{ id: 'c1' }]);

      expect(await loadOffline('/api/collections')).toEqual({ status: 0 });
    });
  });
});

describe('OfflineReadCache', () => {
  failHangsFast();
  let cache: OfflineReadCache;

  beforeEach(async () => {
    cache = TestBed.inject(OfflineReadCache);
    await cache.clear();
  });

  it('serves a copy up to the maximum age and not a moment after', async () => {
    await cache.put('alice', read('/api/decks'), ['d1'], cache.generation, 1_000);

    expect(
      (await cache.get('alice', read('/api/decks'), 1_000 + OFFLINE_MAX_AGE_MS))?.body,
    ).toEqual(['d1']);
    expect(await cache.get('alice', read('/api/decks'), 1_001 + OFFLINE_MAX_AGE_MS)).toBeNull();
  });

  it('matches the owner whatever the case of the name', async () => {
    await cache.put('Alice', read('/api/decks'), ['d1']);

    expect((await cache.get('alice', read('/api/decks')))?.body).toEqual(['d1']);
  });

  it('keeps a copy for thirty days', () => {
    expect(OFFLINE_MAX_AGE_MS).toBe(30 * 86_400_000);
  });

  it('drops the oldest copy once the cap is passed, whatever its address', async () => {
    // Saved first but stored last by key, so only the age decides what goes.
    const gen = cache.generation;
    await cache.put('alice', read('/api/decks/zz-oldest'), 'old', gen, 1);
    await Promise.all(
      Array.from({ length: OFFLINE_MAX_ENTRIES }, (_, i) =>
        cache.put('alice', read(`/api/decks/d${i}`), i, gen, 1_000 + i),
      ),
    );

    expect(await cache.get('alice', read('/api/decks/zz-oldest'), 2_000)).toBeNull();
    expect((await cache.get('alice', read('/api/decks/d0'), 2_000))?.body).toBe(0);
    expect(
      (await cache.get('alice', read(`/api/decks/d${OFFLINE_MAX_ENTRIES - 1}`), 2_000))?.body,
    ).toBe(OFFLINE_MAX_ENTRIES - 1);
    expect((await storedKeys()).length).toBe(OFFLINE_MAX_ENTRIES);
  });

  it('deletes a copy from storage once it is past the age limit, not only stops serving it', async () => {
    const gen = cache.generation;
    await cache.put('alice', read('/api/decks/old'), 'old', gen, 1);
    await cache.put('alice', read('/api/decks/older'), 'older', gen, 0);
    await cache.put('alice', read('/api/decks/edge'), 'edge', gen, 2);
    await cache.put('alice', read('/api/decks/new'), 'new', gen, 2 + OFFLINE_MAX_AGE_MS);

    expect((await storedKeys()).sort()).toEqual(['/api/decks/edge', '/api/decks/new']);
  });

  it('drops a save started before the last clear', async () => {
    const before = cache.generation;
    await cache.clear();
    await cache.put('alice', read('/api/collections'), ['c1'], before);

    expect(await cache.get('alice', read('/api/collections'))).toBeNull();
    expect(await storedKeys()).toEqual([]);
  });

  it('keeps a POST copy apart from the GET of the same address', async () => {
    await cache.put('alice', read('/api/collections/c1/query', 'POST', { page: 1 }), 'cards');

    expect(await cache.get('alice', read('/api/collections/c1/query'))).toBeNull();
    expect(
      (await cache.get('alice', read('/api/collections/c1/query', 'POST', { page: 1 })))?.body,
    ).toBe('cards');
  });

  it('keys a query copy by the owner, the address and the SHA-256 of the canonical body', async () => {
    const key = await offlineKey(
      'Alice',
      read('/api/collections/c1/query', 'POST', { sort: 'name', page: 2 }),
    );

    // sha256('{"page":2,"sort":"name"}'), which has a byte under 0x10 (…c3 09 73…).
    expect(key).toBe(
      'alice\n/api/collections/c1/query\n' +
        '63bc401ef49afb563f92c30973bdace4a1da10c218b5647ff51b3bd527f713a3',
    );
  });

  it('logs a save it cannot make and keeps serving what it had', async () => {
    spyOn(console, 'error');
    await cache.put('alice', read('/api/decks'), ['d1']);

    // A function cannot be cloned into IndexedDB.
    await cache.put('alice', read('/api/decks'), { run: () => 1 });

    expect(console.error).toHaveBeenCalledWith(
      '[OfflineReadCache] save failed',
      jasmine.any(DOMException),
    );
    expect((await cache.get('alice', read('/api/decks')))?.body).toEqual(['d1']);
  });

  it('keeps no query copy where the browser has no WebCrypto to key it', async () => {
    spyOnProperty(Crypto.prototype, 'subtle', 'get').and.returnValue(undefined as never);
    spyOn(console, 'error');
    const query = read('/api/collections/c1/query', 'POST', { page: 1 });
    await cache.put('alice', query, 'cards');
    await cache.put('alice', read('/api/collections'), 'list');

    expect(await cache.get('alice', query)).toBeNull();
    // Skipped, not attempted and failed: nothing is logged for an expected gap.
    expect(console.error).not.toHaveBeenCalled();
    expect((await cache.get('alice', read('/api/collections')))?.body).toBe('list');
  });

  describe('when the clear fails', () => {
    beforeEach(async () => {
      await cache.put('alice', read('/api/collections'), ['c1']);
      // Another tab's connection: the delete must not wait on it for ever.
      await new OfflineReadCache().get('bob', read('/api/decks'));
      spyOn(console, 'error');
    });
    const clearThrows = () =>
      spyOn(IDBObjectStore.prototype, 'clear').and.throwError(
        new DOMException('disk', 'UnknownError'),
      );

    it('deletes the database instead, says so in the log, and serves nothing after', async () => {
      clearThrows();
      await cache.clear();

      expect(console.error).toHaveBeenCalledWith(
        '[OfflineReadCache] clear failed; deleting the database',
        jasmine.any(DOMException),
      );
      expect(await storedKeys()).toEqual([]);
      expect(await cache.get('alice', read('/api/collections'))).toBeNull();
    });

    it('deletes the database when the clear is accepted and then aborted', async () => {
      spyOn(IDBObjectStore.prototype, 'clear').and.callFake(function (this: IDBObjectStore) {
        this.transaction.abort();
        return {} as IDBRequest;
      });

      await cache.clear();

      expect(console.error).toHaveBeenCalledTimes(1);
      expect(await storedKeys()).toEqual([]);
    });

    it('keeps saving after the database was deleted', async () => {
      clearThrows();
      await cache.clear();
      await cache.put('alice', read('/api/decks'), ['d1']);

      expect((await cache.get('alice', read('/api/decks')))?.body).toEqual(['d1']);
    });

    it('stops serving and saving for the session when even the delete fails', async () => {
      clearThrows();
      // The delete request is made, then fails, as a blocked-storage profile reports it.
      spyOn(indexedDB, 'deleteDatabase').and.callFake(() => {
        const request = { error: new DOMException('no', 'UnknownError') } as IDBOpenDBRequest;
        setTimeout(() => request.onerror?.call(request, new Event('error')));
        return request;
      });

      await cache.clear();
      await cache.put('alice', read('/api/decks'), ['d1']);

      expect(console.error).toHaveBeenCalledWith(
        '[OfflineReadCache] could not delete the database',
        jasmine.any(DOMException),
      );
      // The copy is still on disk, so only the session guard keeps it off screen.
      expect(await storedKeys()).toEqual(['/api/collections']);
      expect(await cache.get('alice', read('/api/collections'))).toBeNull();
    });
  });

  describe('with IndexedDB unavailable', () => {
    // Nothing is attempted, so nothing fails and nothing is logged.
    beforeEach(() => spyOn(console, 'error'));

    it('resolves every call and keeps nothing when the open request fails', async () => {
      refuseIndexedDb();
      const fresh = new OfflineReadCache();

      await fresh.put('alice', read('/api/decks'), ['d1']);
      await fresh.clear();
      expect(await fresh.get('alice', read('/api/decks'))).toBeNull();
      expect(console.error).not.toHaveBeenCalled();
    });

    it('resolves every call and keeps nothing when open throws at once', async () => {
      blockIndexedDb();
      const fresh = new OfflineReadCache();

      await fresh.put('alice', read('/api/decks'), ['d1']);
      await fresh.clear();
      expect(await fresh.get('alice', read('/api/decks'))).toBeNull();
      expect(console.error).not.toHaveBeenCalled();
    });
  });
});

describe('canonicalJson', () => {
  it('writes every object with its keys in order and its undefined fields left out', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 'x', c: undefined }, null], e: { g: true, f: 2 } })).toBe(
      '{"a":[{"d":"x"},null],"b":1,"e":{"f":2,"g":true}}',
    );
  });

  it('writes a missing body as null', () => {
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson(null)).toBe('null');
  });
});
