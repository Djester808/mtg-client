import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CollectionOwnershipService } from './collection-ownership.service';
import { OwnedCardBadgeComponent } from '../components/owned-card-badge/owned-card-badge.component';
import { saveAuth, clearAuth } from './auth-storage';
describe('Global collection ownership', () => {
  beforeEach(() => {
    clearAuth();
    TestBed.configureTestingModule({
      imports: [OwnedCardBadgeComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    clearAuth();
  });
  it('never exposes the previous owner counts before a new ensure call', () => {
    const s = TestBed.inject(CollectionOwnershipService);
    saveAuth('a', 'A');
    s.ensure();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/collections/owned')
      .flush([{ oracleId: 'o', quantity: 4, quantityFoil: 0 }]);
    expect(s.count('o')?.normal).toBe(4);
    saveAuth('b', 'B');
    expect(s.count('o')).toBeNull();
    clearAuth();
    expect(s.count('o')).toBeNull();
  });
  // Found driving the collection page (MtgEngine#115): no badge had asked for the index yet,
  // and the first badge then forgot the rows the page had already shown.
  describe('before any badge asks for the owned counts', () => {
    // Only the fields the owned counts read; the rest of the DTO does not matter here.
    const summary = { totalRows: 1, valuation: null, insights: null, setOptions: [] } as never;
    const row = (id: string, quantity: number) =>
      ({ id, oracleId: 'o', scryfallId: 'p', quantity, quantityFoil: 0 }) as never;
    const owned = (quantity: number) => [
      { oracleId: 'o', scryfallId: 'p', language: 'en', quantity, quantityFoil: 0 },
    ];
    let s: CollectionOwnershipService;
    let http: HttpTestingController;
    beforeEach(() => {
      saveAuth('token', 'Owner');
      s = TestBed.inject(CollectionOwnershipService);
      http = TestBed.inject(HttpTestingController);
    });

    const loose = {
      id: 'loose',
      oracleId: 'o',
      scryfallId: null,
      quantity: 1,
      quantityFoil: 0,
      notes: null,
      addedAt: '',
      cardDetails: null,
    };
    const pinned = { ...loose, id: 'pinned', scryfallId: 'p' };
    const other = { ...loose, id: 'other', scryfallId: 'q' };
    const fold = { rows: [{ ...pinned, quantity: 2 }], removedIds: ['loose'] };

    // A lookup may know every row even when the current page does not.
    for (const [reason, page, change] of [
      ['no removals', [pinned], { rows: [pinned], removedIds: [] }],
      ['two survivors', [loose, pinned], { rows: [pinned, other], removedIds: ['loose'] }],
      ['a survivor known only from lookup', [loose], fold],
      [
        'one of several removals off the page',
        [loose, pinned],
        { ...fold, removedIds: ['loose', 'other'] },
      ],
    ] as const) {
      it('reloads owned when a change without totals has ' + reason, () => {
        s.remember(page, true);
        s.remember([pinned, loose, other]);
        s.applyChanges({ rows: [...change.rows], removedIds: [...change.removedIds] });
        expect(http.expectOne('/api/collections/owned').request.method).toBe('GET');
      });
    }

    for (const reset of ['account change', 'invalidation']) {
      it('does not trust the previous page after ' + reset + ' and a lookup', () => {
        s.remember([loose, pinned], true);
        if (reset === 'account change') saveAuth('token2', 'Other');
        else {
          s.invalidate();
          http.expectOne('/api/collections/owned').flush(owned(1));
        }
        s.remember([loose, pinned]);
        s.applyChanges(fold);
        expect(http.expectOne('/api/collections/owned').request.method).toBe('GET');
      });
    }

    it('a card change asks for nothing', () => {
      s.remember([row('r1', 1)]);
      s.applyChanges({ rows: [row('r1', 2)], removedIds: [], summary });
      s.applyChanges({ rows: [], removedIds: ['r1'], summary });
      http.expectNone('/api/collections/owned');
      expect(s.count('o')).toBeNull();
    });

    it('keeps the rows the page showed when the first badge loads the counts', () => {
      s.remember([row('r1', 1)]);
      s.ensure();
      http.expectOne('/api/collections/owned').flush(owned(1));
      s.applyChanges({ rows: [row('r1', 3)], removedIds: [], summary });
      http.expectNone('/api/collections/owned');
      expect(s.count('o', 'p')).toEqual({ normal: 3, foil: 0, etched: 0 });
    });

    it('moves later counts from the copies a change left, not the ones first shown', () => {
      s.remember([row('r1', 1)]);
      s.applyChanges({ rows: [row('r1', 5)], removedIds: [], summary });
      s.ensure();
      http.expectOne('/api/collections/owned').flush(owned(5));
      s.applyChanges({ rows: [row('r1', 6)], removedIds: [], summary });
      expect(s.count('o', 'p')).toEqual({ normal: 6, foil: 0, etched: 0 });
    });

    it('forgets a removed row, so copies added back under its id count from nothing', () => {
      s.remember([row('r1', 1)]);
      s.applyChanges({ rows: [], removedIds: ['r1'], summary });
      s.ensure();
      http.expectOne('/api/collections/owned').flush([]);
      s.applyChanges({ rows: [row('r1', 2)], removedIds: [], summary }, true);
      expect(s.count('o', 'p')).toEqual({ normal: 2, foil: 0, etched: 0 });
    });

    it('after another account signs in, a change waits for a badge instead of reloading', () => {
      s.remember([row('r1', 1)]);
      s.ensure();
      http.expectOne('/api/collections/owned').flush(owned(1));
      saveAuth('token2', 'Other');
      s.applyChanges({ rows: [row('r2', 2)], removedIds: [], summary });
      http.expectNone('/api/collections/owned');
      s.ensure();
      http.expectOne('/api/collections/owned').flush(owned(2));
      s.applyChanges({ rows: [row('r2', 3)], removedIds: [], summary });
      expect(s.count('o', 'p')).toEqual({ normal: 3, foil: 0, etched: 0 });
    });

    it('reloads a load already in flight, which may predate the change', () => {
      s.remember([row('r1', 1)]);
      s.ensure();
      const stale = http.expectOne('/api/collections/owned');
      s.applyChanges({ rows: [row('r1', 2)], removedIds: [], summary });
      http.expectOne('/api/collections/owned').flush(owned(2));
      stale.flush(owned(1));
      expect(s.count('o', 'p')).toEqual({ normal: 2, foil: 0, etched: 0 });
    });
  });

  it('does not request private data while signed out', () => {
    const s = TestBed.inject(CollectionOwnershipService);
    s.ensure();
    expect(s.count('o')).toBeNull();
  });
  it('aggregates printings and languages, displays the count and refreshes after mutations', () => {
    saveAuth('token', 'Owner', false);
    const f = TestBed.createComponent(OwnedCardBadgeComponent);
    f.componentRef.setInput('oracleId', 'o');
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController),
      s = TestBed.inject(CollectionOwnershipService);
    http.expectOne('/api/collections/owned').flush([
      { oracleId: 'o', scryfallId: 'p', language: 'en', quantity: 2, quantityFoil: 1 },
      { oracleId: 'o', scryfallId: 'p', language: 'ja', quantity: 3, quantityFoil: 0 },
      { oracleId: 'o', scryfallId: null, language: 'en', quantity: 1, quantityFoil: 0 },
    ]);
    f.detectChanges();
    // A finish with no copies is not listed.
    expect(f.nativeElement.textContent.trim()).toBe(
      'Owned across collections: 7 (6 regular, 1 foil)',
    );
    expect(s.count('o', 'p')).toEqual({ normal: 5, foil: 1, etched: 0 });
    expect(s.count('o', null)).toEqual({ normal: 1, foil: 0, etched: 0 });
    expect(s.count('missing')).toEqual({ normal: 0, foil: 0, etched: 0 });
    s.ensure();
    http.expectNone('/api/collections/owned');
    s.invalidate();
    http.expectOne('/api/collections/owned').flush([]);
    expect(s.count('o')).toEqual({ normal: 0, foil: 0, etched: 0 });
    f.detectChanges();
    expect(f.nativeElement.textContent.trim()).toBe('Not in your collections');
    f.destroy();
  });
  it('ignores in-flight results from a different account and allows retry after failure', () => {
    const s = TestBed.inject(CollectionOwnershipService),
      http = TestBed.inject(HttpTestingController);
    saveAuth('a', 'A');
    s.ensure();
    const first = http.expectOne('/api/collections/owned');
    saveAuth('b', 'B');
    s.ensure();
    const second = http.expectOne('/api/collections/owned');
    first.flush([{ oracleId: 'o', quantity: 99, quantityFoil: 0 }]);
    expect(s.count('o')).toBeNull();
    second.flush('failed', { status: 500, statusText: 'Failure' });
    s.ensure();
    http.expectOne('/api/collections/owned').flush([]);
    expect(s.count('o')).toEqual({ normal: 0, foil: 0, etched: 0 });
  });
});
