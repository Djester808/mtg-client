import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionBulkToolsComponent } from './collection-bulk-tools.component';
import { CollectionOwnershipService } from '../../services/collection-ownership.service';
import { CollectionCardsChangedDto } from '../../models/collection.models';
import { saveAuth, clearAuth } from '../../services/auth-storage';
import { BulkEditAction } from '../../services/collection-metadata-api.service';
import { CollectionUndoService } from '../../services/collection-undo.service';

// A bulk edit answers with what it changed (MtgEngine#115), so the page and the owned-card
// counts take that in place: one request, no /owned and no /query after it.
describe('CollectionBulkToolsComponent', () => {
  let http: HttpTestingController;
  let owned: CollectionOwnershipService;
  let emitted: (CollectionCardsChangedDto | null)[];
  const summary = {
    totalRows: 0,
    valuation: { value: 0, priced: 0, copies: 0 },
    insights: [],
    setOptions: [],
  };
  const row = { id: 'r1', oracleId: 'o', scryfallId: 'p', quantity: 2, quantityFoil: 1 };

  function open(action: BulkEditAction) {
    const fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    const tools = fixture.componentInstance;
    tools.collectionId = 'col';
    tools.selectedIds = new Set(['r1']);
    tools.action = action;
    tools.tag = 'trade';
    tools.selectedTags = ['trade'];
    tools.changed.subscribe((changes) => emitted.push(changes));
    return tools;
  }

  beforeEach(() => {
    saveAuth('token', 'Owner');
    emitted = [];
    TestBed.configureTestingModule({
      imports: [CollectionBulkToolsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    owned = TestBed.inject(CollectionOwnershipService);
    owned.ensure();
    http
      .expectOne('/api/collections/owned')
      .flush([{ oracleId: 'o', scryfallId: 'p', language: 'en', quantity: 5, quantityFoil: 1 }]);
    owned.remember([row]);
  });
  afterEach(() => {
    http.verify();
    clearAuth();
  });

  it('hands the page what a bulk remove changed and takes the copies off the owned count', () => {
    const tools = open('remove');
    tools.apply();
    const changes: CollectionCardsChangedDto = { rows: [], removedIds: ['r1'], summary };
    http.expectOne('/api/collections/col/cards/bulk').flush({
      undoToken: 't',
      expiresAt: '2999-01-01T00:00:00Z',
      affected: 1,
      changes,
    });
    http.expectNone('/api/collections/owned');
    http.expectNone('/api/collections/col/query');
    expect(emitted).toEqual([changes]);
    expect(owned.count('o', 'p')).toEqual({ normal: 3, foil: 0, etched: 0 });
    expect(TestBed.inject(CollectionUndoService).offer()?.label).toBe('Removed 1 card');
  });

  it('asks for the owned counts and the collection again after an undo from the banner', () => {
    const tools = open('tag');
    tools.apply();
    http.expectOne('/api/collections/col/cards/bulk').flush({
      undoToken: 't',
      expiresAt: '2999-01-01T00:00:00Z',
      affected: 1,
      changes: { rows: [row], removedIds: [], summary },
    });
    expect(owned.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 0 });
    const undo = TestBed.inject(CollectionUndoService);
    const refreshed: string[][] = [];
    undo.completed.subscribe((ids) => refreshed.push(ids));
    undo.undo(undo.offer()!);
    http.expectOne('/api/collections/undo/t').flush(null);
    http.expectOne('/api/collections/owned').flush([]);
    expect(refreshed).toEqual([['col']]);
    expect(emitted.length).toBe(1);
  });

  // MtgEngine#350: apply() is the last line of defence; the button state is not the only caller.
  it('sends nothing when a tag action has a blank tag', () => {
    for (const action of ['tag', 'untag'] as const) {
      const tools = open(action);
      tools.tag = '  ';
      tools.apply();
      http.expectNone('/api/collections/col/cards/bulk');
      expect(tools.busy()).toBeFalse();
    }
  });

  it('sends nothing when no rows are selected', () => {
    const tools = open('remove');
    tools.selectedIds = new Set();
    tools.apply();
    http.expectNone('/api/collections/col/cards/bulk');
  });

  it('checks 500 and 501 rows even when submit is called directly', () => {
    const tools = open('remove');
    tools.selectedIds = new Set(Array.from({ length: 501 }, (_, i) => String(i)));
    tools.apply();
    http.expectNone('/api/collections/col/cards/bulk');
    tools.selectedIds = new Set([...tools.selectedIds].slice(0, 500));
    tools.apply();
    expect(http.expectOne('/api/collections/col/cards/bulk').request.body.cardIds.length).toBe(500);
  });

  it('accepts a 64-character tag but rejects a longer tag', () => {
    const tools = open('tag');
    tools.tag = 'x'.repeat(65);
    tools.apply();
    http.expectNone('/api/collections/col/cards/bulk');
    tools.tag = 'x'.repeat(64);
    tools.apply();
    expect(http.expectOne('/api/collections/col/cards/bulk').request.body.tag).toBe(tools.tag);
  });

  it('sends one request when apply() is triggered again while the first is in flight', () => {
    const tools = open('remove');
    tools.apply();
    tools.apply();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
  });

  /** Applies one action and returns the bulk request body; answers it so nothing stays open. */
  function sentBody(action: BulkEditAction, condition?: string) {
    const tools = open(action);
    if (condition !== undefined) tools.condition = condition;
    tools.apply();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    const body = req.request.body;
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
    return body;
  }

  it('sends the typed tag for add tag and remove tag', () => {
    expect(sentBody('tag')).toEqual(jasmine.objectContaining({ action: 'tag', tag: 'trade' }));
    expect(sentBody('untag')).toEqual(jasmine.objectContaining({ action: 'untag', tag: 'trade' }));
  });

  it('carries no tag in a remove or set-condition request, whatever was typed before', () => {
    expect(sentBody('remove').tag).toBeNull();
    expect(sentBody('condition').tag).toBeNull();
  });

  it('sends the chosen condition for set-condition only', () => {
    expect(sentBody('condition', 'LP')).toEqual(
      jasmine.objectContaining({ action: 'condition', condition: 'LP' }),
    );
    for (const action of ['tag', 'untag', 'remove'] as const) {
      expect(sentBody(action, 'LP').condition).toBeNull();
    }
  });

  it('sends no condition when set-condition is applied with "Not specified"', () => {
    expect(sentBody('condition', '').condition).toBeNull();
  });

  it('asks for everything again when an older API sends no changes', () => {
    const tools = open('remove');
    tools.apply();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.expectOne('/api/collections/owned').flush([]);
    expect(emitted).toEqual([null]);
  });
});
