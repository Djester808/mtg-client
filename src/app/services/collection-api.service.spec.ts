import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { firstValueFrom, TimeoutError } from 'rxjs';
import { HttpRequest, provideHttpClient } from '@angular/common/http';
import { OfflineReadCache } from './offline-read-cache.service';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { CollectionApiService } from './collection-api.service';
import { CollectionQueryState } from './collection-query-state';
import { CollectionUndoService } from './collection-undo.service';
import { CollectionOwnershipService } from './collection-ownership.service';
import { saveAuth, clearAuth } from './auth-storage';

// The server hides a deleted collection and answers with an undo offer (MtgEngine#27). The
// list hands the banner a sentence naming what went; other callers keep the generic text.
describe('CollectionApiService deleteCollection', () => {
  let api: CollectionApiService;
  let http: HttpTestingController;
  let accept: jasmine.Spy;
  let invalidate: jasmine.Spy;
  const headers = {
    'X-Compleat-Undo': 'token',
    'X-Compleat-Undo-Expires': '2999-01-01T00:00:00Z',
    'X-Compleat-Undo-Collections': 'col',
    'X-Compleat-Undo-Kind': 'delete',
  };

  beforeEach(() => {
    localStorage.setItem('auth_username', 'Owner');
    accept = jasmine.createSpy('accept');
    invalidate = jasmine.createSpy('invalidate');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CollectionUndoService, useValue: { accept } },
        { provide: CollectionOwnershipService, useValue: { invalidate } },
      ],
    });
    api = TestBed.inject(CollectionApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    localStorage.removeItem('auth_username');
  });

  it('sends one DELETE and hands the offer and its label to the banner', () => {
    let done = false;
    api.deleteCollection('col', 'Deleted “Trade binder”.').subscribe(() => (done = true));
    const request = http.expectOne('/api/collections/col');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { headers });
    expect(done).toBeTrue();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(accept).toHaveBeenCalledTimes(1);
    const [received, owner, label] = accept.calls.mostRecent().args;
    expect(received.get('X-Compleat-Undo')).toBe('token');
    expect(owner).toBe('Owner');
    expect(label).toBe('Deleted “Trade binder”.');
  });

  it('passes no label when the caller gives none', () => {
    api.deleteCollection('col').subscribe();
    http.expectOne('/api/collections/col').flush(null, { headers });
    expect(accept.calls.mostRecent().args[2]).toBeUndefined();
  });
});

describe('CollectionApiService saved first page (MtgEngine#1081)', () => {
  const url = '/api/collections/saved-col/query';
  let api: CollectionApiService;
  let cache: OfflineReadCache;

  beforeEach(() => {
    saveAuth('token', 'Owner');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(CollectionApiService);
    cache = TestBed.inject(OfflineReadCache);
  });
  afterEach(async () => {
    clearAuth();
    await cache.clear();
  });

  const save = (body: object, saved: object) =>
    cache.put('Owner', new HttpRequest('POST', url, body), saved);

  it('answers the copy of the plain first page, never a filtered one', async () => {
    await save({ page: 1, pageSize: 100, types: ['Land'] }, { id: 'filtered' });
    expect(await firstValueFrom(api.savedFirstPage('saved-col'))).toBeNull();
    await save({ page: 1, pageSize: 100 }, { id: 'plain' });
    expect(await firstValueFrom(api.savedFirstPage('saved-col'))).toEqual(
      jasmine.objectContaining({ id: 'plain' }),
    );
  });

  it('reads the copy of the account the page shows, not one another tab signed in', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMockStore({ initialState: { auth: { username: 'Owner' } } }),
      ],
    });
    api = TestBed.inject(CollectionApiService);
    cache = TestBed.inject(OfflineReadCache);
    await save({ page: 1, pageSize: 100 }, { id: 'plain' });
    saveAuth('token', 'Other');

    expect(await firstValueFrom(api.savedFirstPage('saved-col'))).toEqual(
      jasmine.objectContaining({ id: 'plain' }),
    );
  });

  it('answers nothing to a visitor', async () => {
    await save({ page: 1, pageSize: 100 }, { id: 'plain' });
    clearAuth();
    expect(await firstValueFrom(api.savedFirstPage('saved-col'))).toBeNull();
  });
});

// A card change answers with the row and the collection's totals (MtgEngine#115), so the
// owned-card badges move by the difference instead of downloading /owned again.
describe('CollectionApiService card changes and owned counts', () => {
  let api: CollectionApiService;
  let http: HttpTestingController;
  let owned: CollectionOwnershipService;
  const summary = { totalRows: 1, valuation: null, insights: null, setOptions: [] };
  const row = (id: string, quantity: number, quantityFoil = 0) => ({
    id,
    oracleId: 'o',
    scryfallId: 'p',
    quantity,
    quantityFoil,
    quantityEtched: 0,
  });

  beforeEach(() => {
    saveAuth('token', 'Owner');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CollectionUndoService, useValue: { accept: () => undefined } },
      ],
    });
    api = TestBed.inject(CollectionApiService);
    http = TestBed.inject(HttpTestingController);
    owned = TestBed.inject(CollectionOwnershipService);
    owned.ensure();
    http.expectOne('/api/collections/owned').flush([
      { oracleId: 'o', scryfallId: 'p', language: 'en', quantity: 5, quantityFoil: 1 },
      { oracleId: 'o', scryfallId: null, language: 'en', quantity: 1, quantityFoil: 0 },
    ]);
    api.queryCollection('col', {} as never).subscribe();
    http.expectOne('/api/collections/col/query').flush({ cards: [row('r1', 3, 1)] });
  });
  afterEach(() => {
    http.verify();
    clearAuth();
  });

  it('takes a page that answers just inside its minute', fakeAsync(() => {
    let got: unknown;
    api.getCollection('col').subscribe((c) => (got = c));
    tick(59_999);
    http.expectOne('/api/collections/col/query').flush({ cards: [] });
    expect(got).toEqual({ cards: [] } as never);
  }));

  it('passes on whether the page on screen says the failed refresh itself', () => {
    const says = (id: string, queryNotice: string | null = null) =>
      api.saysFailedRefresh({ id, queryNotice });
    // No page on screen: only a refused query counts as said.
    expect(says('col-1')).toBeFalse();
    expect(says('col-1', 'Wait.')).toBeTrue();
    TestBed.inject(CollectionQueryState).pageSaysFailure = (id, refused) =>
      id === 'col-1' && !refused;
    expect(says('col-1')).toBeTrue();
    expect(says('col-9')).toBeFalse();
    expect(says('col-1', 'Wait.')).toBeFalse();
  });

  it('gives a page one minute, then drops the request so no late answer can land', fakeAsync(() => {
    let failed: unknown;
    api.getCollection('col').subscribe({ error: (e) => (failed = e) });
    const request = http.expectOne('/api/collections/col/query');
    tick(59_999);
    expect(failed).toBeUndefined();
    tick(1);
    expect(failed).toBeInstanceOf(TimeoutError);
    expect(request.cancelled).toBeTrue();
  }));

  it('reloads owned when only an earlier lookup knew a folded row', () => {
    api.lookupRows('col', ['o']).subscribe();
    http.expectOne('/api/collections/col/rows').flush([row('r2', 1)]);
    api.updateCard('col', 'r1', { quantity: 3, quantityFoil: 1 }).subscribe();
    http
      .expectOne('/api/collections/col/cards/r1')
      .flush({ ...row('r1', 4, 1), removedIds: ['r2'] });
    expect(owned.count('o')).toBeNull();
    http.expectOne('/api/collections/owned').flush([row('r1', 7)]);
    expect(owned.count('o')?.normal).toBe(7);
  });

  it('moves all finishes from the folded printing and remembers the survivor without reloading owned', () => {
    const loose = { ...row('r2', 1), scryfallId: null };
    api.getCollection('col').subscribe();
    http.expectOne('/api/collections/col/query').flush({ cards: [row('r1', 3, 1), loose] });
    api.updateCard('col', 'r2', { quantity: 1, quantityFoil: 0, scryfallId: 'p' }).subscribe();
    http.expectOne('/api/collections/col/cards/r2').flush({
      ...row('r1', 4, 1),
      quantityEtched: 2,
      removedIds: ['r2'],
    });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', null)).toEqual({ normal: 0, foil: 0, etched: 0 });
    expect(owned.count('o', 'p')).toEqual({ normal: 6, foil: 1, etched: 2 });
    expect(owned.count('o')).toEqual({ normal: 6, foil: 1, etched: 2 });
    api.updateCard('col', 'r1', { quantity: 3, quantityFoil: 0 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 3), summary });
    expect(owned.count('o')).toEqual({ normal: 5, foil: 0, etched: 0 });
  });

  it('moves the owned count by an edit without asking for /owned again', () => {
    api.updateCard('col', 'r1', { quantity: 1, quantityFoil: 2 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 1, 2), summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 3, foil: 2, etched: 0 });
    expect(owned.count('o')).toEqual({ normal: 4, foil: 2, etched: 0 });
    api.updateCard('col', 'r1', { quantity: 4, quantityFoil: 2 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 4, 2), summary });
    expect(owned.count('o', 'p')).toEqual({ normal: 6, foil: 2, etched: 0 });
  });

  it('adds the copies of a new row and takes away the copies of a removed one', () => {
    api.addCard('col', { oracleId: 'o', scryfallId: 'p', quantity: 2 }).subscribe();
    http
      .expectOne('/api/collections/col/cards')
      .flush({ ...row('r2', 2), summary }, { status: 201, statusText: 'Created' });
    expect(owned.count('o', 'p')).toEqual({ normal: 7, foil: 1, etched: 0 });
    api.removeCard('col', 'r1').subscribe();
    http
      .expectOne('/api/collections/col/cards/r1')
      .flush({ rows: [], removedIds: ['r1'], summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 4, foil: 0, etched: 0 });
    expect(owned.count('o', null)).toEqual({ normal: 1, foil: 0, etched: 0 });
  });

  it('folds an add into the row it already counted', () => {
    api.addCard('col', { oracleId: 'o', scryfallId: 'p', quantity: 1 }).subscribe();
    http.expectOne('/api/collections/col/cards').flush({ ...row('r1', 4, 1), summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 6, foil: 1, etched: 0 });
  });

  it('leaves owned counts alone for a deck, whose cards are not owned', () => {
    api.updateCard('col', 'r1', { quantity: 9, quantityFoil: 0 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 9), summary: null });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 0 });
  });

  it('asks for /owned again when the answer has no totals or the row was never seen', () => {
    api.removeCard('col', 'r1').subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush(null, { status: 204, statusText: '' });
    http.expectOne('/api/collections/owned').flush([]);
    api.updateCard('col', 'unseen', { quantity: 1, quantityFoil: 0 }).subscribe();
    http.expectOne('/api/collections/col/cards/unseen').flush({ ...row('unseen', 1), summary });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('keeps owned counts through a move between own collections and follows the copies', () => {
    api.moveCard('col', 'r1', { targetCollectionId: 'trade' }).subscribe();
    http
      .expectOne('/api/collections/col/cards/r1/move')
      .flush({ target: row('t1', 3, 1), sourceRemainder: null, summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 0 });
    api.updateCard('trade', 't1', { quantity: 4, quantityFoil: 1 }).subscribe();
    http.expectOne('/api/collections/trade/cards/t1').flush({ ...row('t1', 4, 1), summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 6, foil: 1, etched: 0 });
    api.removeCard('col', 'r1').subscribe();
    http
      .expectOne('/api/collections/col/cards/r1')
      .flush({ rows: [], removedIds: ['r1'], summary });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('keeps the source remainder of a partial move as the row it counts', () => {
    api.moveCard('col', 'r1', { targetCollectionId: 'trade', quantity: 1 }).subscribe();
    http
      .expectOne('/api/collections/col/cards/r1/move')
      .flush({ target: row('t1', 1), sourceRemainder: row('r1', 2, 1), summary });
    api.updateCard('col', 'r1', { quantity: 0, quantityFoil: 1 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 0, 1), summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 3, foil: 1, etched: 0 });
  });

  it('reloads /owned after a move out of a deck or an answer with no totals', () => {
    api.moveCard('deck', 'r1', { targetCollectionId: 'col' }).subscribe();
    http
      .expectOne('/api/collections/deck/cards/r1/move')
      .flush({ target: row('t1', 3, 1), sourceRemainder: null, summary: null });
    http.expectOne('/api/collections/owned').flush([]);
    api.moveCard('col', 'r1', { targetCollectionId: 'trade' }).subscribe();
    http
      .expectOne('/api/collections/col/cards/r1/move')
      .flush({ target: row('t1', 3, 1), sourceRemainder: null });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('reloads /owned after a move answered with no body, without failing the move', () => {
    let failed = false;
    api
      .moveCard('col', 'r1', { targetCollectionId: 'trade' })
      .subscribe({ error: () => (failed = true) });
    http.expectOne('/api/collections/col/cards/r1/move').flush(null);
    http.expectOne('/api/collections/owned').flush([]);
    expect(failed).toBeFalse();
  });

  // MtgEngine#339: a bulk move answers with the source's totals and the rows that left, not
  // the target rows the copies folded into, so those are forgotten rather than trusted.
  it('keeps owned counts through a bulk move and forgets the target row the copies joined', () => {
    api.queryCollection('trade', {} as never).subscribe();
    http.expectOne('/api/collections/trade/query').flush({ cards: [row('t1', 2)] });
    api.moveCards('col', { targetCollectionId: 'trade', cardIds: ['r1'] }).subscribe();
    http.expectOne('/api/collections/col/cards/move').flush({
      cardsMoved: 0,
      cardsFolded: 1,
      copiesTransferred: 4,
      removedCardIds: ['r1'],
      summary,
    });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 0 });
    api.updateCard('trade', 't1', { quantity: 6, quantityFoil: 1 }).subscribe();
    http.expectOne('/api/collections/trade/cards/t1').flush({ ...row('t1', 6, 1), summary });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('keeps the rows of another printing through a bulk move', () => {
    api.queryCollection('trade', {} as never).subscribe();
    http
      .expectOne('/api/collections/trade/query')
      .flush({ cards: [{ ...row('t2', 1), scryfallId: 'other' }] });
    api.moveCards('col', { targetCollectionId: 'trade', cardIds: ['r1'] }).subscribe();
    http.expectOne('/api/collections/col/cards/move').flush({
      cardsMoved: 1,
      cardsFolded: 0,
      copiesTransferred: 4,
      removedCardIds: ['r1'],
      summary,
    });
    api.updateCard('trade', 't2', { quantity: 2, quantityFoil: 0 }).subscribe();
    http
      .expectOne('/api/collections/trade/cards/t2')
      .flush({ ...row('t2', 2), scryfallId: 'other', summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'other')).toEqual({ normal: 1, foil: 0, etched: 0 });
  });

  it('keeps the counted rows when a bulk move names a row this client never saw', () => {
    let failed = false;
    api
      .moveCards('col', { targetCollectionId: 'trade', cardIds: ['unseen'] })
      .subscribe({ error: () => (failed = true) });
    http.expectOne('/api/collections/col/cards/move').flush({
      cardsMoved: 1,
      cardsFolded: 0,
      copiesTransferred: 1,
      removedCardIds: ['unseen'],
      summary,
    });
    expect(failed).toBeFalse();
    api.updateCard('col', 'r1', { quantity: 4, quantityFoil: 1 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 4, 1), summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 6, foil: 1, etched: 0 });
  });

  // An unpinned row has no printing id, so only its oracle tells it apart from another card's.
  it('keeps another card’s unpinned row through a bulk move of an unpinned row', () => {
    const unpinned = (id: string, oracleId: string) => ({
      ...row(id, 1),
      oracleId,
      scryfallId: null,
    });
    api.queryCollection('trade', {} as never).subscribe();
    http
      .expectOne('/api/collections/trade/query')
      .flush({ cards: [unpinned('u1', 'o'), unpinned('u2', 'q')] });
    api.moveCards('trade', { targetCollectionId: 'col', cardIds: ['u1'] }).subscribe();
    http.expectOne('/api/collections/trade/cards/move').flush({
      cardsMoved: 1,
      cardsFolded: 0,
      copiesTransferred: 1,
      removedCardIds: ['u1'],
      summary,
    });
    api.updateCard('trade', 'u2', { quantity: 2, quantityFoil: 0 }).subscribe();
    http
      .expectOne('/api/collections/trade/cards/u2')
      .flush({ ...unpinned('u2', 'q'), quantity: 2, summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('q', null)).toEqual({ normal: 1, foil: 0, etched: 0 });
  });

  it('reloads /owned after a bulk move answered with no body, without failing the move', () => {
    let failed = false;
    api
      .moveCards('col', { targetCollectionId: 'trade', cardIds: ['r1'] })
      .subscribe({ error: () => (failed = true) });
    http.expectOne('/api/collections/col/cards/move').flush(null);
    http.expectOne('/api/collections/owned').flush([]);
    expect(failed).toBeFalse();
  });

  it('reloads /owned after a bulk move out of a deck or an answer with no totals', () => {
    const answer = { cardsMoved: 1, cardsFolded: 0, copiesTransferred: 4, removedCardIds: ['r1'] };
    api.moveCards('deck', { targetCollectionId: 'col', cardIds: ['r1'] }).subscribe();
    http.expectOne('/api/collections/deck/cards/move').flush({ ...answer, summary: null });
    http.expectOne('/api/collections/owned').flush([]);
    api.moveCards('col', { targetCollectionId: 'trade', cardIds: ['r1'] }).subscribe();
    http.expectOne('/api/collections/col/cards/move').flush(answer);
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('reloads /owned when a removed row was never seen', () => {
    api.removeCard('col', 'unseen').subscribe();
    http
      .expectOne('/api/collections/col/cards/unseen')
      .flush({ rows: [], removedIds: ['unseen'], summary });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('remembers rows read through /rows, so their next edit moves the counts in place', () => {
    api.lookupRows('col', ['o']).subscribe();
    const lookup = http.expectOne('/api/collections/col/rows');
    expect(lookup.request.body).toEqual(['o']);
    lookup.flush([row('r9', 2)]);
    api.updateCard('col', 'r9', { quantity: 0, quantityFoil: 0 }).subscribe();
    http.expectOne('/api/collections/col/cards/r9').flush({ ...row('r9', 0), summary });
    http.expectNone('/api/collections/owned');
    expect(owned.count('o', 'p')).toEqual({ normal: 3, foil: 1, etched: 0 });
  });

  it('takes a query answer with no body without failing', () => {
    let failed = false;
    api.queryCollection('col', {} as never).subscribe({ error: () => (failed = true) });
    http.expectOne('/api/collections/col/query').flush(null);
    expect(failed).toBeFalse();
  });

  it('counts etched copies, unpinned rows and a printing it had not counted yet', () => {
    api.updateCard('col', 'r1', { quantity: 3, quantityFoil: 1 }).subscribe();
    http
      .expectOne('/api/collections/col/cards/r1')
      .flush({ ...row('r1', 3, 1), quantityEtched: 2, summary });
    expect(owned.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 2 });
    api.addCard('col', { oracleId: 'o', scryfallId: null, quantity: 2 }).subscribe();
    http
      .expectOne('/api/collections/col/cards')
      .flush({ ...row('r2', 2), scryfallId: null, summary }, { status: 201, statusText: '' });
    expect(owned.count('o', null)).toEqual({ normal: 3, foil: 0, etched: 0 });
    api.addCard('col', { oracleId: 'o', scryfallId: 'q', quantity: 2 }).subscribe();
    http
      .expectOne('/api/collections/col/cards')
      .flush({ ...row('r3', 2), scryfallId: 'q', summary }, { status: 201, statusText: '' });
    expect(owned.count('o', 'q')).toEqual({ normal: 2, foil: 0, etched: 0 });
    expect(owned.count('o')).toEqual({ normal: 10, foil: 1, etched: 2 });
  });

  it('counts a row that comes back under the id it had before it was removed', () => {
    api.removeCard('col', 'r1').subscribe();
    http
      .expectOne('/api/collections/col/cards/r1')
      .flush({ rows: [], removedIds: ['r1'], summary });
    api.addCard('col', { oracleId: 'o', scryfallId: 'p', quantity: 2 }).subscribe();
    http
      .expectOne('/api/collections/col/cards')
      .flush({ ...row('r1', 2), summary }, { status: 201, statusText: '' });
    expect(owned.count('o', 'p')).toEqual({ normal: 4, foil: 0, etched: 0 });
  });

  it('forgets the rows it saw when the owned counts reload', () => {
    owned.invalidate();
    http.expectOne('/api/collections/owned').flush([]);
    api.updateCard('col', 'r1', { quantity: 1, quantityFoil: 0 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 1), summary });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it("forgets the rows another account's page showed", () => {
    saveAuth('token2', 'Other');
    owned.ensure();
    http.expectOne('/api/collections/owned').flush([]);
    api.updateCard('col', 'r1', { quantity: 1, quantityFoil: 0 }).subscribe();
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 1), summary });
    http.expectOne('/api/collections/owned').flush([]);
  });

  it('leaves the counts alone when the account changed while the edit was in flight', () => {
    api.updateCard('col', 'r1', { quantity: 9, quantityFoil: 0 }).subscribe();
    saveAuth('token2', 'Other');
    http.expectOne('/api/collections/col/cards/r1').flush({ ...row('r1', 9), summary });
    saveAuth('token', 'Owner');
    expect(owned.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 0 });
  });
});
