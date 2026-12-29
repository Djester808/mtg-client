import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AiBuilderApiService, BuildStreamEvent } from './ai-builder-api.service';
import { CommanderSuggestions } from '../models/ai-builder.models';

/** A fetch Response whose body streams the given text. */
function streamingResponse(text: string, ok = true, status = 200): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  return { ok, status, body } as unknown as Response;
}

describe('AiBuilderApiService', () => {
  let service: AiBuilderApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(AiBuilderApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks for commander suggestions without needing a deck', () => {
    let received: CommanderSuggestions | undefined;
    service
      .suggestCommanders({ brief: 'tokens', colors: ['G'], bracket: 3, ownedOnly: false, count: 4 })
      .subscribe((r) => (received = r));

    const req = http.expectOne('/api/decks/commander-suggestions');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.brief).toBe('tokens');
    req.flush({ commanders: [], discarded: 0, skippedByReason: {} });

    expect(received?.commanders).toEqual([]);
  });

  it('applies a plan through the owner endpoint', () => {
    service.applyPlan('deck-1', { commanderOracleId: 'o1', bracket: 3, cards: [] }).subscribe();

    const req = http.expectOne('/api/decks/deck-1/ai-build/apply');
    expect(req.request.method).toBe('POST');
    req.flush({
      cardsAdded: 0,
      sideboardAdded: 0,
      maybeboardAdded: 0,
      cardsSkipped: 0,
      mainTarget: 99,
      mainShortfall: 99,
      skippedByReason: {},
    });
  });

  // ---- Streaming ----------------------------------------------------------

  it('reports stages, then the deck, then the final plan', async () => {
    const sse =
      'event: stage\ndata: {"label":"Choosing","step":2,"total":4}\n\n' +
      'event: plan\ndata: {"commanderName":"C"}\n\n' +
      'event: final\ndata: {"commanderName":"C"}\n\n';
    spyOn(window, 'fetch').and.resolveTo(streamingResponse(sse));

    const seen: BuildStreamEvent[] = [];
    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', 'jwt')
        .subscribe({ next: (e) => seen.push(e), complete: () => done() }),
    );

    expect(seen.map((e) => e.type)).toEqual(['stage', 'plan', 'final']);
    expect(seen[0]).toEqual({ type: 'stage', label: 'Choosing', step: 2, total: 4 });
  });

  it('sends the brief to the build, not just to the shortlist', async () => {
    // The build had no brief at all. It picked the commander and then vanished, so a
    // player typing "wolf tribal" got a wolf-ish commander and a deck built knowing
    // nothing about wolves.
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      streamingResponse('event: final\ndata: {}\n\n'),
    );

    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', 'jwt', 'wolf tribal')
        .subscribe({ complete: () => done() }),
    );

    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    expect(JSON.parse(init.body as string).brief).toBe('wolf tribal');
  });

  it('sends a null brief rather than an empty one', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      streamingResponse('event: final\ndata: {}\n\n'),
    );

    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', 'jwt')
        .subscribe({ complete: () => done() }),
    );

    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    expect(JSON.parse(init.body as string).brief).toBeNull();
  });

  it('sends the bearer token by hand, since fetch bypasses the interceptor', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      streamingResponse('event: final\ndata: {}\n\n'),
    );

    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', 'jwt')
        .subscribe({ complete: () => done() }),
    );

    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt');
    expect(init.method).toBe('POST');
  });

  it('reports a failed response as an error event rather than throwing', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 502 }));

    const seen: BuildStreamEvent[] = [];
    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', null)
        .subscribe({ next: (e) => seen.push(e), complete: () => done() }),
    );

    expect(seen.length).toBe(1);
    expect(seen[0]).toEqual({
      type: 'error',
      message: 'The AI service is unavailable — please retry',
    });
  });

  it('shows the detail of a typed error event that arrives mid-stream, past a keep-alive', async () => {
    // MtgEngine#75: a failure after the 200 is `{ status, title, detail }`, and a quiet build
    // carries `: keep-alive` comments that must not become events. An event it does not know is
    // ignored, never shown as a failure.
    spyOn(window, 'fetch').and.resolveTo(
      streamingResponse(
        'event: stage\ndata: {"label":"Choosing ninety-nine cards","step":2,"total":4}\n\n' +
          ': keep-alive\n\n' +
          'event: note\ndata: {"text":"an event this client does not know"}\n\n' +
          'event: error\ndata: {"status":404,"title":"Not found","detail":"Deck not found: d1"}\n\n',
      ),
    );

    const seen: BuildStreamEvent[] = [];
    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', null)
        .subscribe({ next: (e) => seen.push(e), complete: () => done() }),
    );

    expect(seen.map((e) => e.type)).toEqual(['stage', 'error']);
    expect(seen[1]).toEqual({ type: 'error', message: 'Deck not found: d1' });
  });

  it('falls back to its own wording for an error event without a detail', async () => {
    spyOn(window, 'fetch').and.resolveTo(
      streamingResponse('event: error\ndata: {"status":500}\n\n'),
    );

    const seen: BuildStreamEvent[] = [];
    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', null)
        .subscribe({ next: (e) => seen.push(e), complete: () => done() }),
    );

    expect(seen).toEqual([{ type: 'error', message: 'Build failed' }]);
  });

  it('says the server cannot be reached when the build request gets no answer', async () => {
    spyOnProperty(navigator, 'onLine').and.returnValue(true);
    spyOn(window, 'fetch').and.rejectWith(new TypeError('Failed to fetch'));

    const seen: BuildStreamEvent[] = [];
    await new Promise<void>((done) =>
      service
        .planBuildStream('deck-1', 'o1', 3, 'any', null)
        .subscribe({ next: (e) => seen.push(e), complete: () => done() }),
    );

    expect(seen).toEqual([
      { type: 'error', message: 'Cannot reach the server. Check your connection.' },
    ]);
  });
});
