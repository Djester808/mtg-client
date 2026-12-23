import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PreferencesApiService, UserPreferences } from './preferences-api.service';
import { saveAuth, clearAuth } from './auth-storage';

describe('Account display preferences', () => {
  let service: PreferencesApiService;
  let http: HttpTestingController;
  const url = '/api/preferences';
  const first: UserPreferences = {
    deckLayout: 'visual',
    forumLayout: 'text',
    forumSort: 'cmc',
    collectionLayout: 'list',
    collectionGroup: 'artist',
    collectionZoom: 0.5,
    collectionSwapMode: true,
  };
  const localKeys = [
    'pref.display.alice',
    'pref.display.bob',
    'collection-zoom',
    'collection-swap-mode',
    'pref.deckLayout',
    'pref.forumLayout',
    'pref.forumSort',
    'pref.collectionLayout',
    'pref.collectionGroup',
  ];
  function reset() {
    clearAuth();
    for (const key of localKeys) localStorage.removeItem(key);
  }
  beforeEach(() => {
    reset();
    saveAuth('token-a', 'Alice', true);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(PreferencesApiService);
    http = TestBed.inject(HttpTestingController);
  });

  it('merges queued sections with the first read and keeps the last choice across failed writes', () => {
    let loaded: UserPreferences | undefined;
    service.load().subscribe((p) => (loaded = p));
    const save = (colors: string) => service.save({ insightViews: { colors } });
    save('table');
    service.save({ insightViews: { types: 'table' } });
    save('donut');
    request('GET').flush({ insightViews: { sets: 'bars', colors: 'bars' } });
    const insightViews = { sets: 'bars', colors: 'donut', types: 'table' };
    expect(loaded).toEqual({ insightViews });
    // What an account's screen draws: the views read from the server with the queued choices.
    expect(service.insightViews).toEqual(insightViews);
    put({ insightViews: { sets: 'bars', colors: 'table' } });
    put({ insightViews: { ...insightViews, colors: 'table' } });
    const last = request('PUT');
    expect(last.request.body).toEqual({ insightViews });
    last.error(new ProgressEvent('error'));
    expect(read({ insightViews: { sets: 'bars', types: 'table', colors: 'table' } })).toEqual({
      insightViews,
    });
    service.save({ deckLayout: 'list' });
    put({ deckLayout: 'list', insightViews });
  });
  it("lets another device's later choice win once this one is saved", () => {
    service.save({ insightViews: { types: 'table' } });
    request('GET').flush({});
    put({ insightViews: { types: 'table' } });
    expect(read({ insightViews: { types: 'bars' } })).toEqual({
      insightViews: { types: 'bars' },
    });
  });
  it('merges guest sections with stored views', () => {
    clearAuth();
    localStorage.setItem(
      'pref.guest.display',
      JSON.stringify({ insightViews: { colors: 'bars' } }),
    );
    service.save({ insightViews: { sets: 'table' } });
    expect(JSON.parse(localStorage.getItem('pref.guest.display')!)).toEqual({
      insightViews: { colors: 'bars', sets: 'table' },
    });
    localStorage.removeItem('pref.guest.display');
  });
  it('retries the choice with the next save when the initial read failed', () => {
    service.save({ insightViews: { types: 'table' } });
    request('GET').error(new ProgressEvent('offline'));
    service.save({ collectionZoom: 1 });
    request('GET').flush({ insightViews: { sets: 'bars' } });
    put({ collectionZoom: 1, insightViews: { sets: 'bars', types: 'table' } });
  });
  afterEach(() => {
    reset();
    http.verify();
  });
  const request = (method: string) => http.expectOne({ url, method });
  function read(body: object | null = first) {
    let result: object | undefined;
    const sub = service.load().subscribe((p) => (result = p));
    const get = request('GET');
    if (body === null) get.error(new ProgressEvent('offline'));
    else get.flush(body);
    expect(sub.closed).toBeTrue();
    return result;
  }
  function put(body: object) {
    const req = request('PUT');
    expect(req.request.body).toEqual(body);
    req.flush(body);
  }

  it('hydrates once, serializes rapid changes and carries the other screens through every replacement', () => {
    expect(read()).toEqual(first);
    http.expectNone(url);
    const changed = { ...first, collectionZoom: 2 };
    service.save({ collectionZoom: 2 });
    const pending = request('PUT');
    expect(pending.request.body).toEqual(changed);
    service.save({ collectionSwapMode: false });
    service.save({ deckLayout: 'list' });
    http.expectNone(url);
    pending.flush(changed);
    put({ ...changed, collectionSwapMode: false });
    put({ ...changed, collectionSwapMode: false, deckLayout: 'list' });
    service.save({ forumSort: 'type' });
    put({ ...changed, collectionSwapMode: false, deckLayout: 'list', forumSort: 'type' });
    expect(read(null)).toEqual({
      ...changed,
      collectionSwapMode: false,
      deckLayout: 'list',
      forumSort: 'type',
    });
  });

  it('uses only validated display values and drops unrelated fields from the next write', () => {
    expect(
      read({
        ...first,
        collectionZoom: 2.01,
        collectionSwapMode: '0',
        deckLayout: 'free',
        forumLayout: 'x',
        forumSort: 'unknown',
        collectionGroup: 'bad',
        extra: 'bad',
      }),
    ).toEqual({ collectionLayout: 'list' });
    service.save({ deckLayout: 'list' });
    put({ collectionLayout: 'list', deckLayout: 'list' });
    expect(
      read({ collectionZoom: 0.49, collectionSwapMode: false, collectionLayout: 'invalid' }),
    ).toEqual(jasmine.objectContaining({ collectionSwapMode: false }));
  });

  it('never replaces an unread remote profile with offline defaults and recovers on a later change', () => {
    expect(read(null)).toEqual({});
    service.save({ collectionZoom: 1.25 });
    request('GET').error(new ProgressEvent('offline'));
    http.expectNone(url);
    expect(read(null)).toEqual(jasmine.objectContaining({ collectionZoom: 1.25 }));
    service.save({ collectionZoom: 1.5 });
    request('GET').flush(first);
    put({ ...first, collectionZoom: 1.5 });
  });

  it('preserves a choice made before the initial GET completes', () => {
    let result: object | undefined;
    service.load().subscribe((p) => (result = p));
    const pending = request('GET');
    service.save({ collectionZoom: 1.75 });
    http.expectNone(url);
    pending.flush(first);
    expect(result).toEqual({ ...first, collectionZoom: 1.75 });
    put({ ...first, collectionZoom: 1.75 });
  });

  it('keeps the queue usable after a failed write', () => {
    read();
    service.save({ collectionSwapMode: false });
    request('PUT').error(new ProgressEvent('offline'));
    service.save({ collectionZoom: 2 });
    put({ ...first, collectionSwapMode: false, collectionZoom: 2 });
  });

  it('takes legacy sizes and Build only once, honors explicit false and restores only this account offline', () => {
    localStorage.setItem('collection-zoom', '1.75');
    localStorage.setItem('collection-swap-mode', '1');
    expect(read({})).toEqual(
      jasmine.objectContaining({ collectionZoom: 1.75, collectionSwapMode: true }),
    );
    expect(localStorage.getItem('collection-zoom')).toBeNull();
    expect(localStorage.getItem('collection-swap-mode')).toBeNull();
    saveAuth('token-b', 'Bob', false);
    expect(read(null)).toEqual({});
    expect(read({ collectionZoom: 1, collectionSwapMode: false })).toEqual(
      jasmine.objectContaining({ collectionZoom: 1, collectionSwapMode: false }),
    );
    saveAuth('token-a', 'Alice');
    expect(read(null)).toEqual(
      jasmine.objectContaining({ collectionZoom: 1.75, collectionSwapMode: true }),
    );
  });

  it('ignores invalid local numbers, flag strings and corrupt stored data', () => {
    localStorage.setItem('collection-zoom', '1.5x');
    localStorage.setItem('collection-swap-mode', 'false');
    expect(read(null)).toEqual({});
    localStorage.setItem('pref.display.bob', '{!');
    localStorage.setItem('collection-zoom', '2');
    saveAuth('token-b', 'Bob');
    expect(read(null)).toEqual({});
    expect(localStorage.getItem('collection-zoom')).toBe('2');
  });

  it('accepts every persisted group mode without accepting a string size or an arbitrary layout', () => {
    for (const group of [
      'none',
      'price',
      'month',
      'cmc',
      'type',
      'creature-split',
      'name',
      'subtype',
      'color',
      'color-identity',
      'rarity',
      'artist',
      'set',
    ]) {
      const display = {
        deckLayout: 'list',
        forumLayout: 'visual',
        collectionLayout: 'visual',
        collectionGroup: group,
        forumSort: group,
      };
      expect(read({ ...display, collectionZoom: '1.75', collectionSwapMode: 1 })).toEqual(display);
    }
    expect(read({ deckLayout: 'visual', forumLayout: 'list', collectionLayout: 'table' })).toEqual({
      deckLayout: 'visual',
      forumLayout: 'list',
    });
  });

  it('uses the old choices when offline and updates the cache when the server disagrees', () => {
    for (const [key, value] of Object.entries({
      'pref.deckLayout': 'visual',
      'pref.forumLayout': 'text',
      'pref.forumSort': 'cmc',
      'pref.collectionLayout': 'list',
      'pref.collectionGroup': 'artist',
      'collection-zoom': '0.5',
      'collection-swap-mode': '0',
    }))
      localStorage.setItem(key, value);
    expect(read(null)).toEqual({ ...first, collectionSwapMode: false });
    expect(JSON.parse(localStorage.getItem('pref.display.alice')!)).toEqual({
      ...first,
      collectionSwapMode: false,
    });
    expect(read(first)).toEqual(first);
    expect(read(null)).toEqual(first);
    expect(JSON.parse(localStorage.getItem('pref.display.alice')!)).toEqual(first);
  });

  describe('signed out', () => {
    // Outside the 'pref.display.<owner>' namespace so no username can claim it.
    const guest = 'pref.guest.display';
    beforeEach(() => clearAuth());
    afterEach(() => localStorage.removeItem(guest));

    function reload() {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      service = TestBed.inject(PreferencesApiService);
      http = TestBed.inject(HttpTestingController);
    }

    it('keeps a chosen forum layout and sort across a reload and never sends them', () => {
      service.save({ forumLayout: 'text', forumSort: 'cmc' });
      reload();
      let value: object | undefined;
      service.load().subscribe((p) => (value = p));
      expect(value).toEqual({ forumLayout: 'text', forumSort: 'cmc' });
      http.expectNone(url);
    });

    it('merges each change into the device choice and drops unrecognized values', () => {
      service.save({ forumLayout: 'text' });
      service.save({ forumSort: 'type' });
      service.save({ forumLayout: 'grid' as 'text' });
      reload();
      let value: object | undefined;
      service.load().subscribe((p) => (value = p));
      expect(value).toEqual({ forumLayout: 'text', forumSort: 'type' });
    });

    it('does not adopt legacy settings', () => {
      localStorage.setItem('collection-zoom', '1.25');
      let value: object | undefined;
      service.load().subscribe((p) => (value = p));
      expect(value).toEqual({});
      expect(localStorage.getItem('collection-zoom')).toBe('1.25');
    });

    it('lets the account win on sign-in and does not import the device choice', () => {
      service.save({ forumLayout: 'text', forumSort: 'cmc' });
      saveAuth('token-a', 'Alice', true);
      expect(read({ forumLayout: 'list' })).toEqual({ forumLayout: 'list' });
      expect(read({})).toEqual({});
      expect(JSON.parse(localStorage.getItem(guest)!)).toEqual({
        forumLayout: 'text',
        forumSort: 'cmc',
      });
    });

    it('never hands an account choice to the visitor or to the next account', () => {
      saveAuth('token-a', 'Alice', true);
      read({});
      service.save({ forumLayout: 'text', forumSort: 'cmc' });
      put({ forumLayout: 'text', forumSort: 'cmc' });
      clearAuth();
      let value: object | undefined;
      service.load().subscribe((p) => (value = p));
      expect(value).toEqual({});
      expect(localStorage.getItem(guest)).toBeNull();
      saveAuth('token-b', 'Bob', true);
      expect(read({})).toEqual({});
    });

    it('returns to the device choice after sign-out without the account values', () => {
      service.save({ forumLayout: 'visual' });
      saveAuth('token-a', 'Alice', true);
      read({ forumLayout: 'text' });
      clearAuth();
      let value: object | undefined;
      service.load().subscribe((p) => (value = p));
      expect(value).toEqual({ forumLayout: 'visual' });
      service.save({ forumSort: 'name' });
      http.expectNone(url);
    });
  });

  it('lets later changes proceed after a stalled read or write', fakeAsync(() => {
    const loaded = jasmine.createSpy('loaded');
    service.load().subscribe(loaded);
    const get = request('GET');
    tick(20000);
    expect(get.cancelled).toBeTrue();
    expect(loaded).toHaveBeenCalledWith({});
    service.save({ deckLayout: 'list' });
    request('GET').flush(first);
    const stalled = request('PUT');
    service.save({ collectionZoom: 1 });
    tick(20000);
    expect(stalled.cancelled).toBeTrue();
    put({ ...first, deckLayout: 'list', collectionZoom: 1 });
  }));

  it('releases completed edits so a later device can replace them', () => {
    read();
    service.save({ collectionZoom: 2 });
    put({ ...first, collectionZoom: 2 });
    expect(read(first)).toEqual(first);
  });

  it('discards a prior session even when the same owner signs back in', () => {
    const old = jasmine.createSpy('old');
    service.load().subscribe(old);
    const pending = request('GET');
    clearAuth();
    service.load().subscribe();
    saveAuth('fresh', 'Alice');
    pending.flush(first);
    expect(old).not.toHaveBeenCalled();
    expect(read(null)).toEqual({});
  });

  it('quietly completes a late read after sign-out', () => {
    const next = jasmine.createSpy('loaded');
    const sub = service.load().subscribe(next);
    const pending = request('GET');
    clearAuth();
    pending.flush(first);
    expect(next).not.toHaveBeenCalled();
    expect(sub.closed).toBeTrue();
  });

  it('drops an old response after account change and skips queued writes on sign-out', () => {
    const next = jasmine.createSpy('loaded');
    service.load().subscribe(next);
    const pending = request('GET');
    saveAuth('token-b', 'Bob');
    pending.flush(first);
    expect(next).not.toHaveBeenCalled();
    expect(read(null)).toEqual({});
    read({ collectionZoom: 1 });
    service.save({ deckLayout: 'list' });
    const save = request('PUT');
    service.save({ deckLayout: 'visual' });
    clearAuth();
    save.flush({});
    http.expectNone(url);
  });
});
