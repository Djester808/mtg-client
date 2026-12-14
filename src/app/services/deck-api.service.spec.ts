import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { DeckApiService } from './deck-api.service';
import { CollectionUndoService } from './collection-undo.service';

describe('DeckApiService updateDeck', () => {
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
