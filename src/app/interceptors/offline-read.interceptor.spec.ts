import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { firstValueFrom } from 'rxjs';
import {
  OFFLINE_MAX_AGE_MS,
  OFFLINE_MAX_ENTRIES,
  OfflineReadCache,
} from '../services/offline-read-cache.service';
import { ToastService } from '../services/toast.service';
import { selectUsername } from '../store/auth/auth.selectors';
import { offlineReadInterceptor } from './offline-read.interceptor';

describe('offlineReadInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let store: MockStore;
  let cache: OfflineReadCache;

  const signIn = (username: string | null) => {
    store.overrideSelector(selectUsername, username);
    store.refreshState();
  };

  /** Waits for the cache's IndexedDB work, which runs outside the HTTP stream. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  /** Answers `url` once from the server, then lets the cache write land. */
  async function loadOnline(url: string, body: object): Promise<void> {
    const done = firstValueFrom(http.get(url));
    backend.expectOne(url).flush(body);
    await done;
    await settle();
  }

  /** Requests `url` with the connection down: the request never reaches a server. */
  async function loadOffline(url: string, method = 'GET'): Promise<unknown> {
    const result = firstValueFrom(http.request(method, url, { body: {} })).then(
      (body) => ({ body }),
      (error) => ({ status: error.status as number }),
    );
    backend.expectOne(url).error(new ProgressEvent('error'), { status: 0 });
    return result;
  }

  const toastText = async () =>
    (await firstValueFrom(TestBed.inject(ToastService).toasts$)).map((t) => t.message);

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([offlineReadInterceptor])),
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
  });

  afterEach(() => backend.verify());

  it('opens a collection offline after one online visit', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1', cards: 3 });

    expect(await loadOffline('/api/collections/c1')).toEqual({ body: { id: 'c1', cards: 3 } });
  });

  it('opens a deck list offline after one online visit', async () => {
    await loadOnline('/api/decks?page=1', [{ id: 'd1' }]);

    expect(await loadOffline('/api/decks?page=1')).toEqual({ body: [{ id: 'd1' }] });
  });

  it('says the lists on screen are a saved copy', async () => {
    await loadOnline('/api/collections', [{ id: 'c1' }]);
    await loadOffline('/api/collections');

    const [message] = await toastText();
    expect(message).toMatch(/^You’re offline\. Showing lists saved .+\. Changes won’t save\.$/);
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

  it('keeps no reads other than collections and decks', async () => {
    await loadOnline('/api/cards/search?q=bolt', [{ name: 'Lightning Bolt' }]);
    await loadOnline('/api/collectionsx', [{ id: 'x' }]);
    await loadOnline('/proxy/api/collections', [{ id: 'p' }]);

    expect(await loadOffline('/api/cards/search?q=bolt')).toEqual({ status: 0 });
    expect(await loadOffline('/api/collectionsx')).toEqual({ status: 0 });
    expect(await loadOffline('/proxy/api/collections')).toEqual({ status: 0 });
  });

  it('lets a write made offline fail', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });

    expect(await loadOffline('/api/collections/c1', 'PUT')).toEqual({ status: 0 });
  });

  it('does not hide a server error behind the saved copy', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });

    const result = firstValueFrom(http.get('/api/collections/c1')).catch((e) => e.status);
    backend.expectOne('/api/collections/c1').flush(null, { status: 500, statusText: 'Error' });
    expect(await result).toBe(500);
  });

  it('forgets every saved copy on clear', async () => {
    await loadOnline('/api/collections/c1', { id: 'c1' });
    await cache.clear();

    expect(await loadOffline('/api/collections/c1')).toEqual({ status: 0 });
  });
});

describe('OfflineReadCache', () => {
  let cache: OfflineReadCache;

  beforeEach(async () => {
    cache = TestBed.inject(OfflineReadCache);
    await cache.clear();
  });

  it('serves a copy up to the maximum age and not a moment after', async () => {
    await cache.put('alice', '/api/decks', ['d1'], 1_000);

    expect((await cache.get('alice', '/api/decks', 1_000 + OFFLINE_MAX_AGE_MS))?.body).toEqual([
      'd1',
    ]);
    expect(await cache.get('alice', '/api/decks', 1_001 + OFFLINE_MAX_AGE_MS)).toBeNull();
  });

  it('matches the owner whatever the case of the name', async () => {
    await cache.put('Alice', '/api/decks', ['d1']);

    expect((await cache.get('alice', '/api/decks'))?.body).toEqual(['d1']);
  });

  it('keeps a copy for thirty days', () => {
    expect(OFFLINE_MAX_AGE_MS).toBe(30 * 86_400_000);
  });

  it('drops the oldest copy once the cap is passed, whatever its address', async () => {
    // Saved first but stored last by key, so only the age decides what goes.
    await cache.put('alice', '/api/decks/zz-oldest', 'old', 1);
    for (let i = 0; i < OFFLINE_MAX_ENTRIES; i++)
      await cache.put('alice', `/api/decks/d${i}`, i, 1_000 + i);

    expect(await cache.get('alice', '/api/decks/zz-oldest', 2_000)).toBeNull();
    expect((await cache.get('alice', '/api/decks/d0', 2_000))?.body).toBe(0);
    expect((await cache.get('alice', `/api/decks/d${OFFLINE_MAX_ENTRIES - 1}`, 2_000))?.body).toBe(
      OFFLINE_MAX_ENTRIES - 1,
    );
  });
});
