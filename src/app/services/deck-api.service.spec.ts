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
