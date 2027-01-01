import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { DeckApiService, SuggestionStreamEvent } from './deck-api.service';
import { CollectionUndoService } from './collection-undo.service';

describe('DeckApiService writes', () => {
  let api: DeckApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore(),
        { provide: CollectionUndoService, useValue: {} },
      ],
    });
    api = TestBed.inject(DeckApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  // This stream is signed by hand, so it must not take what another tab stored (MtgEngine#1208).
  it('signs the suggestion stream as the page’s account, not another tab’s', async () => {
    const jwt = (sub: string) => 'x.' + btoa(JSON.stringify({ sub })) + '.x';
    TestBed.inject(MockStore).setState({ auth: { token: jwt('ann'), username: 'Ann' } });
    localStorage.setItem('auth_token', jwt('bob'));
    const sent = spyOn(window, 'fetch').and.resolveTo(new Response(''));
    await new Promise<void>((done) =>
      TestBed.inject(DeckApiService)
        .getSuggestionsStream({} as never)
        .subscribe({ complete: done, error: () => done() }),
    );
    localStorage.removeItem('auth_token');
    expect((sent.calls.mostRecent().args[1]!.headers as Record<string, string>)['Authorization'])
      .withContext('the page’s token')
      .toBe('Bearer ' + jwt('ann'));
  });

  const claims = (sub: string, session: string, renewal = '') =>
    'x.' + btoa(JSON.stringify({ sub, session })) + '.x' + renewal;
  for (const [after, then, asked] of [
    ['the page signed out', null, 0],
    ['another account signed in on the page', claims('bob', 'bob-1'), 0],
    ['the same account signed in again', claims('ann', 'ann-2'), 0],
    ['the page still shows the sender', claims('ann', 'ann-1'), 1],
    ['the sender’s token has been renewed', claims('ann', 'ann-1', '2'), 1],
  ] as const)
    it('signs out for a refused suggestion stream only while ' + after + ' says so', async () => {
      const store = TestBed.inject(MockStore);
      store.setState({ auth: { token: claims('ann', 'ann-1'), username: 'Ann' } });
      const dispatch = spyOn(store, 'dispatch');
      spyOn(window, 'fetch').and.callFake(() => {
        store.setState({ auth: { token: then, username: then && 'x' } });
        return Promise.resolve(new Response(null, { status: 401 }));
      });
      await new Promise<void>((done) =>
        TestBed.inject(DeckApiService)
          .getSuggestionsStream({} as never)
          .subscribe({ complete: done, error: () => done() }),
      );

      expect(dispatch).toHaveBeenCalledTimes(asked);
    });

  for (const options of [{}, { name: 'A & B', format: 'brawl' }]) {
    it('posts a single file part with only the chosen overrides ' + JSON.stringify(options), () => {
      const file = new File(['1 Island'], 'blue.txt');
      const request = { file, ...options };
      api.importDeck(request).subscribe();
      const req = http.expectOne(
        '/api/decks/import/file' + (options.name ? '?name=A%20%26%20B&format=brawl' : ''),
      );
      expect(req.request.method).toBe('POST');
      const parts: string[] = [];
      req.request.body.forEach((value: File, key: string) => {
        parts.push(key);
        expect(value).toBe(file);
      });
      expect(parts).toEqual(['file']);
      req.flush({});
    });
  }

  // PUT /api/decks/{id} is a merge patch on the server, so the client sends exactly what the
  // caller set, in one request: no read-before-write, no fields filled in from elsewhere.
  it('sends a partial update as one PUT with the body as given', () => {
    api.updateDeck('deck', { name: 'Renamed' }).subscribe();
    const update = http.expectOne('/api/decks/deck');
    expect(update.request.method).toBe('PUT');
    expect(update.request.body).toEqual({ name: 'Renamed' });
    update.flush({});
  });

  it('saves a commander deck without first reading it back', () => {
    api.updateDeck('deck', { format: 'commander', commanderOracleId: 'first' }).subscribe();
    const update = http.expectOne('/api/decks/deck');
    expect(update.request.method).toBe('PUT');
    expect(update.request.body).toEqual({ format: 'commander', commanderOracleId: 'first' });
    update.flush({});
  });

  it('passes an explicit null through so the server clears that field', () => {
    api.updateDeck('deck', { secondaryCommanderOracleId: null }).subscribe();
    const update = http.expectOne('/api/decks/deck');
    expect(update.request.body).toEqual({ secondaryCommanderOracleId: null });
    update.flush({});
  });

  it('does not rewrite the second commander when the format changes', () => {
    api.updateDeck('deck', { format: 'modern' }).subscribe();
    const update = http.expectOne('/api/decks/deck');
    expect(update.request.body).toEqual({ format: 'modern' });
    expect('secondaryCommanderOracleId' in update.request.body).toBeFalse();
    update.flush({});
  });
});

describe('DeckApiService deleteDeck', () => {
  const undoHeaders = {
    'X-Compleat-Undo': 'token',
    'X-Compleat-Undo-Expires': '2999-01-01T00:00:00Z',
    'X-Compleat-Undo-Collections': 'deck',
    'X-Compleat-Undo-Kind': 'delete',
  };
  let api: DeckApiService;
  let http: HttpTestingController;
  let accept: jasmine.Spy;
  beforeEach(() => {
    localStorage.setItem('auth_username', 'Owner');
    accept = jasmine.createSpy('accept');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore(),
        { provide: CollectionUndoService, useValue: { accept } },
      ],
    });
    api = TestBed.inject(DeckApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    localStorage.removeItem('auth_username');
  });

  // The deck list's delete offers Undo with the deck's name; the AI builder's clean-up of a
  // draft deck the user never saw must not.
  it('hands the undo offer to the banner with the label the deck list gives', () => {
    let done = false;
    api.deleteDeck('deck', 'Deleted “Elves”.').subscribe(() => (done = true));
    const request = http.expectOne('/api/decks/deck');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { headers: undoHeaders });
    expect(done).toBeTrue();
    expect(accept).toHaveBeenCalledTimes(1);
    const [headers, owner, label] = accept.calls.mostRecent().args;
    expect(headers.get('X-Compleat-Undo')).toBe('token');
    // The offer belongs to whoever was signed in when the delete was sent.
    expect(owner).toBe('Owner');
    expect(label).toBe('Deleted “Elves”.');
  });

  it('offers no undo when the caller gives no label', () => {
    api.deleteDeck('deck').subscribe();
    http.expectOne('/api/decks/deck').flush(null, { headers: undoHeaders });
    expect(accept).not.toHaveBeenCalled();
  });
});

describe('DeckApiService getSuggestionsStream', () => {
  // MtgEngine#75: a failure after the stream started arrives as `{ status, title, detail }`.
  async function stream(
    text: string,
    response?: Response | TypeError,
  ): Promise<SuggestionStreamEvent[]> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore(),
        { provide: CollectionUndoService, useValue: {} },
      ],
    });
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    });
    const fetched = spyOn(window, 'fetch');
    if (response instanceof TypeError) fetched.and.rejectWith(response);
    else fetched.and.resolveTo(response ?? new Response(body));

    const seen: SuggestionStreamEvent[] = [];
    await new Promise<void>((done) =>
      TestBed.inject(DeckApiService)
        .getSuggestionsStream({
          commanderOracleId: 'o1',
          commanderName: 'C',
          commanderText: '',
          deckCardNames: [],
        })
        .subscribe({ next: (e) => seen.push(e), complete: () => done() }),
    );
    return seen;
  }

  it('explains failed suggestions before the stream opens', async () => {
    const seen = await stream(
      '',
      new Response(null, { status: 429, headers: { 'Retry-After': '23' } }),
    );
    expect(seen).toEqual([
      { type: 'error', message: 'Too many requests. Try again in 23 seconds.' },
    ]);
  });

  // The same sentences a failed read shows, never the browser's "Failed to fetch".
  it('says the reader is offline when the request never leaves', async () => {
    spyOnProperty(navigator, 'onLine').and.returnValue(false);
    expect(await stream('', new TypeError('Failed to fetch'))).toEqual([
      { type: 'error', message: 'You are offline. Reconnect, then try again.' },
    ]);
  });

  it('says the server had a fault for a 500', async () => {
    expect(await stream('', new Response(null, { status: 500 }))).toEqual([
      { type: 'error', message: 'The server had a fault. Try again in a moment.' },
    ]);
  });

  it('shows the detail of a typed error event that arrives mid-stream', async () => {
    // A keep-alive comment and an event this client does not know are both passed over.
    const seen = await stream(
      'event: stage\ndata: {"label":"Reading the deck","step":1,"total":3}\n\n' +
        ': keep-alive\n\n' +
        'event: note\ndata: {"text":"an event this client does not know"}\n\n' +
        'event: error\ndata: {"status":502,"title":"AI provider unavailable","detail":"Please retry."}\n\n',
    );

    expect(seen.map((e) => e.type)).toEqual(['stage', 'error']);
    expect(seen[1]).toEqual({ type: 'error', message: 'Please retry.' });
  });

  it('falls back to its own wording for an error event without a detail', async () => {
    const seen = await stream('event: error\ndata: {"status":500}\n\n');

    expect(seen).toEqual([{ type: 'error', message: 'Failed' }]);
  });
});
