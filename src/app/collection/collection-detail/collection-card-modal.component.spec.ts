import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { CollectionApiService } from '../../services/collection-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CollectionCardDto, CollectionDetailDto } from '../../models/card.models';
import { CollectionCardModalComponent } from './collection-card-modal.component';

function makeCollectionCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'card-1',
    oracleId: 'oracle-1',
    scryfallId: 'scry-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '',
    cardDetails: null,
    ...overrides,
  };
}

function makeCollection(cards: CollectionCardDto[] = []): CollectionDetailDto {
  return {
    id: 'col-1',
    name: 'Test',
    description: null,
    coverUri: null,
    createdAt: '',
    updatedAt: '',
    cards,
  };
}

/** A server-paged collection: the API filtered and sorted it, the client only shows it. */
function pagedCollection(cards: CollectionCardDto[] = []): CollectionDetailDto {
  return {
    ...makeCollection(cards),
    pageData: {
      page: 1,
      pageSize: 100,
      total: cards.length,
      totalRows: cards.length,
      valuation: { value: 0, priced: 0, copies: 0 },
      insights: [],
      setOptions: [],
      queryError: null,
    },
  };
}

const INITIAL_STATE = {
  collection: {
    collections: [],
    activeCollection: makeCollection() as CollectionDetailDto | null,
    listLoading: false,
    listError: null,
    detailLoading: false,
    detailError: null,
  },
};

describe('CollectionCardModalComponent', () => {
  let modal: CollectionCardModalComponent;
  let store: MockStore;
  let collectionApi: { lookupRows: jasmine.Spy };

  /** Puts a collection in the store, the way the page receives it. */
  const show = (col: CollectionDetailDto) =>
    store.setState({ collection: { ...INITIAL_STATE.collection, activeCollection: col } });

  beforeEach(async () => {
    const printings = jasmine.createSpyObj('PrintingsService', ['cached', 'has', 'get']);
    printings.cached.and.returnValue(null);
    printings.get.and.returnValue(of([]));
    collectionApi = { lookupRows: jasmine.createSpy('lookupRows').and.returnValue(of([])) };

    await TestBed.configureTestingModule({
      providers: [
        provideMockStore({ initialState: INITIAL_STATE }),
        { provide: CollectionApiService, useValue: collectionApi },
        { provide: PrintingsService, useValue: printings },
      ],
    });
    store = TestBed.inject(MockStore);
    spyOn(store, 'dispatch');
  });

  afterEach(() => TestBed.resetTestingModule());

  /** Created without a render, so no template call can stand in for the code under test. */
  function create(): void {
    modal = TestBed.createComponent(CollectionCardModalComponent).componentInstance;
    modal.groupedTotals = () => null;
  }

  // ---- removing copies -------------------------------------------

  describe('modalDecrementNormal', () => {
    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('dispatches updateCard with quantity-1 (not removeCard) when copies remain', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 3, quantityFoil: 0 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 2, quantityFoil: 0 },
        }),
      );
    });

    it('dispatches removeCard only when the last copy of any kind is removed', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 0 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.removeCard({ collectionId: 'col-1', cardId: 'c1' }),
      );
    });

    it('dispatches updateCard to zero when foil copies still exist', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 2 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 0, quantityFoil: 2 },
        }),
      );
    });

    it('is a no-op when quantity is already 0', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });

      modal.modalDecrementNormal(makeCollection([card]), card);

      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  describe('modalDecrementFoil', () => {
    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('dispatches updateCard with quantityFoil-1 (not removeCard) when foil copies remain', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 1, quantityFoil: 3 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 1, quantityFoil: 2 },
        }),
      );
    });

    it('dispatches removeCard only when the last foil and no normal remain', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 0, quantityFoil: 1 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.removeCard({ collectionId: 'col-1', cardId: 'c1' }),
      );
    });

    it('dispatches updateCard to zero when normal copies still exist', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 1 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).toHaveBeenCalledWith(
        CollectionActions.updateCard({
          collectionId: 'col-1',
          cardId: 'c1',
          request: { quantity: 2, quantityFoil: 0 },
        }),
      );
    });

    it('is a no-op when quantityFoil is already 0', () => {
      const card = makeCollectionCard({ id: 'c1', quantity: 2, quantityFoil: 0 });

      modal.modalDecrementFoil(makeCollection([card]), card);

      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });

  // ---- viewedEntry -----------------------------------------------

  describe('viewedEntry', () => {
    beforeEach(() => create());

    it('finds the row that pins the printing on screen', () => {
      const pinned = makeCollectionCard({ id: 'a', scryfallId: 'scry-2', quantity: 3 });
      const col = makeCollection([makeCollectionCard({ id: 'b', scryfallId: 'scry-1' }), pinned]);
      modal.modalViewScryfallId = 'scry-2';

      expect(modal.viewedEntry(col, pinned)?.id).toBe('a');
    });

    it('falls back to an unpinned row when no row pins the viewed printing', () => {
      // The regression: an unpinned row means "owned, printing unspecified", but the modal
      // always views a concrete printing, so matching on printing alone found nothing and
      // a card the grid showed as owned opened with a count of zero.
      const unpinned = makeCollectionCard({ id: 'u', scryfallId: null, quantity: 1 });
      const col = makeCollection([unpinned]);
      modal.modalViewScryfallId = 'scry-newest';

      const found = modal.viewedEntry(col, unpinned);
      expect(found?.id).toBe('u');
      expect(found?.quantity).toBe(1);
    });

    it('prefers the pinned row over the unpinned one for the same card', () => {
      const unpinned = makeCollectionCard({ id: 'u', scryfallId: null, quantity: 1 });
      const pinned = makeCollectionCard({ id: 'p', scryfallId: 'scry-9', quantity: 4 });
      const col = makeCollection([unpinned, pinned]);
      modal.modalViewScryfallId = 'scry-9';

      expect(modal.viewedEntry(col, pinned)?.id).toBe('p');
    });

    it('does not fall back to another row once any printing is pinned', () => {
      // Switching the modal to a printing you do not own must resolve to no row, so the
      // + button adds that printing. Falling through to the row you already had made it
      // increment the wrong printing — "it adds the default instead of the one I picked".
      const owned = makeCollectionCard({ id: 'p', scryfallId: 'scry-owned', quantity: 1 });
      const col = makeCollection([owned]);
      modal.modalViewScryfallId = 'scry-other';

      expect(modal.viewedEntry(col, owned)).toBeNull();
    });

    it('returns null for a card that is not in the collection', () => {
      const col = makeCollection([makeCollectionCard({ oracleId: 'other', scryfallId: null })]);
      modal.modalViewScryfallId = 'scry-1';

      expect(modal.viewedEntry(col, makeCollectionCard())).toBeNull();
    });

    it('re-resolves when the viewed printing changes', () => {
      const a = makeCollectionCard({ id: 'a', scryfallId: 'scry-1' });
      const b = makeCollectionCard({ id: 'b', scryfallId: 'scry-2' });
      const col = makeCollection([a, b]);

      modal.modalViewScryfallId = 'scry-1';
      expect(modal.viewedEntry(col, a)?.id).toBe('a');
      // Memoized on the printing, so switching must not serve the stale row.
      modal.modalViewScryfallId = 'scry-2';
      expect(modal.viewedEntry(col, a)?.id).toBe('b');
    });
  });

  // ---- notes -----------------------------------------------------

  describe('notes', () => {
    it('reading the notes box keeps the draft being typed', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'abc' });
      modal.setNoteDraft('r1', 'abc');

      expect(modal.noteDraftValue(entry)).toBe('abc');
      expect(modal.noteDraftValue({ ...entry, notes: 'older' })).toBe('abc');
    });

    it('a draft the store now holds as the saved note gives way to later saved notes', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      modal.setNoteDraft('r1', 'typed');
      expect(modal.noteDraftValue(entry)).toBe('typed');

      show(makeCollection([{ ...entry, notes: 'typed' }]));

      expect(modal.noteDraftValue({ ...entry, notes: 'from another device' })).toBe(
        'from another device',
      );
    });

    it('a draft that differs from the saved note survives a store update', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      modal.setNoteDraft('r1', 'typed');

      show(makeCollection([{ ...entry, notes: 'old' }]));

      expect(modal.noteDraftValue(entry)).toBe('typed');
    });

    it('an empty notes box shows nothing when no note is saved', () => {
      create();
      expect(modal.noteDraftValue(makeCollectionCard({ id: 'r1', notes: null }))).toBe('');
    });

    it('a draft for a row the store update does not carry survives it', () => {
      create();
      modal.setNoteDraft('r2', 'typed');

      show(makeCollection([makeCollectionCard({ id: 'r1', notes: 'typed' })]));

      expect(modal.noteDraftValue(makeCollectionCard({ id: 'r2', notes: 'old' }))).toBe('typed');
    });

    it('a cleared note is done once the store saves no note', () => {
      create();
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      modal.setNoteDraft('r1', '');

      show(makeCollection([{ ...entry, notes: null }]));

      expect(modal.noteDraftValue({ ...entry, notes: 'later' })).toBe('later');
    });

    it('the paged card modal drops a draft its fresh rows hold as the saved note', () => {
      const entry = makeCollectionCard({ id: 'r1', notes: 'old' });
      show(pagedCollection([entry]));
      create();
      modal.setNoteDraft('r1', 'typed');
      collectionApi.lookupRows.and.returnValue(of([{ ...entry, notes: 'typed' }]));

      modal.open(entry);

      expect(collectionApi.lookupRows).toHaveBeenCalledWith('col-1', ['oracle-1']);
      expect(modal.noteDraftValue({ ...entry, notes: 'later' })).toBe('later');
    });
  });

  // ---- adding copies ---------------------------------------------

  describe('card modal copies', () => {
    const owned = makeCollectionCard({
      id: 'c1',
      scryfallId: 'scry-1',
      quantity: 2,
      quantityFoil: 1,
      quantityEtched: 1,
    });
    const col = makeCollection([owned]);
    const update = (request: { quantity: number; quantityFoil: number; quantityEtched?: number }) =>
      CollectionActions.updateCard({ collectionId: 'col-1', cardId: 'c1', request });

    beforeEach(() => {
      create();
      modal.modalViewScryfallId = 'scry-1';
    });

    it('+ adds a regular copy to the owned row', () => {
      modal.modalIncrementNormal(col, owned);
      expect(store.dispatch).toHaveBeenCalledOnceWith(update({ quantity: 3, quantityFoil: 1 }));
    });

    it('foil + adds a foil copy to the owned row', () => {
      modal.modalIncrementFoil(col, owned);
      expect(store.dispatch).toHaveBeenCalledOnceWith(update({ quantity: 2, quantityFoil: 2 }));
    });

    it('etched + adds an etched copy to the owned row', () => {
      modal.modalChangeEtched(col, owned, 1);
      expect(store.dispatch).toHaveBeenCalledOnceWith(
        update({ quantity: 2, quantityFoil: 1, quantityEtched: 2 }),
      );
    });

    it('− and foil − do nothing for a card the collection does not hold', () => {
      const empty = makeCollection([]);
      modal.modalDecrementNormal(empty, owned);
      modal.modalDecrementFoil(empty, owned);
      expect(store.dispatch).not.toHaveBeenCalled();
    });
  });
});
