import { TestBed, fakeAsync, tick } from '@angular/core/testing';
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

  it('groups the count of selected cards in the sheet title', () => {
    const fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentInstance.open = true;
    fixture.componentInstance.selectedIds = new Set(Array.from({ length: 1234 }, (_, i) => `${i}`));
    fixture.detectChanges();
    expect(document.querySelector('#bulk-title')?.textContent?.trim()).toBe('Edit 1,234 cards');
    fixture.destroy();
  });

  it('hands the page what a bulk remove changed and takes the copies off the owned count', () => {
    const tools = open('tag');
    tools.confirmRemove();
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
    const tools = open('condition');
    tools.selectedIds = new Set();
    tools.apply();
    tools.askRemove();
    tools.confirmRemove();
    http.expectNone('/api/collections/col/cards/bulk');
    expect(tools.confirmingRemove()).toBeFalse();
  });

  it('checks 500 and 501 rows even when submit is called directly', () => {
    const tools = open('condition');
    const many = new Set(Array.from({ length: 501 }, (_, i) => String(i)));
    tools.selectedIds = many;
    tools.apply();
    tools.askRemove();
    tools.confirmRemove();
    http.expectNone('/api/collections/col/cards/bulk');
    expect(tools.confirmingRemove()).toBeFalse();
    tools.selectedIds = new Set([...many].slice(0, 500));
    tools.confirmRemove();
    const sent = http.expectOne('/api/collections/col/cards/bulk');
    expect(sent.request.body.cardIds.length).toBe(500);
    expect(sent.request.body.action).toBe('remove');
    sent.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 500 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
    tools.apply();
    expect(http.expectOne('/api/collections/col/cards/bulk').request.body.cardIds.length).toBe(500);
  });

  it('opens the confirm without sending, and Cancel leaves the selection alone', () => {
    const tools = open('tag');
    expect(tools.confirmingRemove()).toBeFalse();
    tools.askRemove();
    expect(tools.confirmingRemove()).toBeTrue();
    http.expectNone('/api/collections/col/cards/bulk');
    tools.cancelRemove();
    expect(tools.confirmingRemove()).toBeFalse();
    http.expectNone('/api/collections/col/cards/bulk');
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

  it('sends one request when Remove is confirmed again while the first is in flight', () => {
    const tools = open('tag');
    tools.confirmRemove();
    tools.confirmRemove();
    tools.askRemove();
    expect(tools.confirmingRemove()).toBeFalse();
    const req = http.expectOne('/api/collections/col/cards/bulk');
    req.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
  });

  /** Applies one action and returns the bulk request body; answers it so nothing stays open. */
  function sentBody(action: BulkEditAction, condition?: string) {
    // Remove is not a mode: it is confirmed from whichever tab is open, with a tag still typed.
    const tools = open(action === 'remove' ? 'tag' : action);
    if (condition !== undefined) tools.condition = condition;
    if (action === 'remove') tools.confirmRemove();
    else tools.apply();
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

  it('asks the page to read again when a bulk remove gets no answer', fakeAsync(() => {
    const tools = open('tag');
    tools.confirmRemove();
    const sent = http.expectOne('/api/collections/col/cards/bulk');
    tick(20000);
    expect(sent.cancelled).toBeTrue();
    expect(emitted).toEqual([null]);
    expect(tools.error()).toBe('The selection may have changed. The server did not reply.');
  }));

  it('asks the page to read again when a bulk remove loses the connection', () => {
    const tools = open('tag');
    tools.confirmRemove();
    http.expectOne('/api/collections/col/cards/bulk').error(new ProgressEvent('error'));
    expect(emitted).toEqual([null]);
  });

  it('keeps the Undo of a removal with the account that sent it', () => {
    const tools = open('tag');
    tools.confirmRemove();
    const sent = http.expectOne('/api/collections/col/cards/bulk');
    saveAuth('token', 'Other');
    sent.flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.match('/api/collections/owned').forEach((r) => r.flush([]));
    expect(TestBed.inject(CollectionUndoService).offer()?.owner).toBe('Owner');
  });

  it('says to try again when a bulk edit fails with no reason', () => {
    const tools = open('tag');
    tools.apply();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush(null, { status: 500, statusText: 'Server Error' });
    expect(tools.error()).toBe('Not saved. Try again in a moment.');
  });

  for (const [what, body, options, said] of [
    [
      'no answer at all',
      null,
      { status: 0, statusText: '' },
      'Not saved. Check your connection and try again.',
    ],
    [
      'a gateway page',
      '<html>',
      { status: 502, statusText: 'Bad Gateway', headers: { 'content-type': 'text/html' } },
      'Not saved. Check your connection and try again.',
    ],
    [
      'a reason from the server',
      { detail: 'That tag is full.' },
      { status: 400, statusText: 'Bad Request' },
      'That tag is full.',
    ],
    [
      'a timeout',
      '<html>',
      { status: 504, statusText: 'Gateway Timeout', headers: { 'content-type': 'text/html' } },
      'The server took too long. Try again in a moment.',
    ],
  ] as const) {
    it(`says what happened after ${what}`, () => {
      const tools = open('tag');
      tools.apply();
      const request = http.expectOne('/api/collections/col/cards/bulk');
      request.flush(body, options);
      expect(tools.error()).toBe(said);
    });
  }

  it('names the condition dropdown once, whatever it says', () => {
    const fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentInstance.open = true;
    fixture.componentInstance.action = 'condition';
    fixture.componentInstance.condition = 'NM';
    fixture.detectChanges();
    const words = fixture.nativeElement.querySelector('.bulk-field span[aria-hidden]');
    expect(words.textContent.trim()).toBe('Condition');
  });

  it('offers each condition by name, and "Unspecified" to clear it', () => {
    const fixture = TestBed.createComponent(CollectionBulkToolsComponent);
    fixture.componentInstance.open = true;
    fixture.componentInstance.action = 'condition';
    fixture.componentInstance.condition = 'NM';
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    // The field's dropdown: the hidden "Edit action" one stands before it.
    el.querySelector<HTMLButtonElement>('.bulk-field app-select-menu button')!.click();
    fixture.detectChanges();
    const options = Array.from(document.querySelectorAll<HTMLElement>('[role=option]'));
    expect(options.map((o) => o.textContent!.trim())).toEqual([
      'Near mint',
      'Lightly played',
      'Moderately played',
      'Heavily played',
      'Damaged',
      'Unspecified',
    ]);
    const chosen: string[] = [];
    for (const index of [1, 2, 3, 4, 5]) {
      document.querySelectorAll<HTMLElement>('[role=option]')[index].click();
      fixture.detectChanges();
      chosen.push(fixture.componentInstance.condition);
      el.querySelector<HTMLButtonElement>('.bulk-field app-select-menu button')!.click();
      fixture.detectChanges();
    }
    expect(chosen).toEqual(['LP', 'MP', 'HP', 'DMG', '']);
    fixture.destroy();
  });

  it('asks for everything again when an older API sends no changes', () => {
    const tools = open('tag');
    tools.confirmRemove();
    http
      .expectOne('/api/collections/col/cards/bulk')
      .flush({ undoToken: 't', expiresAt: '2999-01-01T00:00:00Z', affected: 1 });
    http.expectOne('/api/collections/owned').flush([]);
    expect(emitted).toEqual([null]);
  });
});
