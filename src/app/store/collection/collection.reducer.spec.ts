import { HttpErrorResponse } from '@angular/common/http';
import { failureOf } from './collection-failures';
import { selectCollectionDetailLoad } from './collection.selectors';
import { collectionReducer, CollectionState } from './collection.reducer';
import { CollectionActions } from './collection.actions';
import {
  CollectionDetailDto,
  CollectionCardDto,
  CollectionDto,
  CollectionPageData,
  CollectionSummary,
} from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';
import { selectCollectionListView } from './collection.selectors';

function initialState(): CollectionState {
  return {
    collections: [],
    activeCollection: null,
    listLoading: false,
    listError: null,
    detailLoading: false,
    detailError: null,
    queryNotice: null,
    deletingIds: [],
  };
}

function makeCollectionDto(overrides: Partial<CollectionDto> = {}): CollectionDto {
  return {
    id: 'col-1',
    name: 'My Collection',
    description: null,
    coverUri: null,
    cardCount: 0,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    ...overrides,
  };
}

function makeCollectionDetail(overrides: Partial<CollectionDetailDto> = {}): CollectionDetailDto {
  return {
    id: 'col-1',
    name: 'My Collection',
    description: null,
    coverUri: null,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    cards: [],
    ...overrides,
  };
}

function makeCollectionCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'cc-1',
    oracleId: 'oracle-1',
    scryfallId: 'sf-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    addedAt: '2024-01-01',
    cardDetails: makeCard(),
    ...overrides,
  };
}

describe('collectionReducer', () => {
  it('releases only the held side of a late finish and counts the next write in full', () => {
    const start = CollectionActions.writeStarted({ ids: ['a'] });
    const held = collectionReducer(initialState(), start);
    const released = collectionReducer(held, CollectionActions.writeFinished({ ids: ['a', 'b'] }));
    expect(released.pendingWrites).toEqual({});
    const next = collectionReducer(released, CollectionActions.writeStarted({ ids: ['b'] }));
    expect(next.pendingWrites).toEqual({ b: 1 });
  });

  // ---- loadCollections ----------------------------------------

  it('sets the list loading flag on loadCollections and leaves the detail flag alone', () => {
    const state = collectionReducer(initialState(), CollectionActions.loadCollections());
    expect(state.listLoading).toBeTrue();
    expect(state.detailLoading).toBeFalse();
    expect(state.listError).toBeNull();
  });

  it('stores collections and clears the list flag and error on success', () => {
    const collections = [makeCollectionDto()];
    const state = collectionReducer(
      { ...initialState(), listLoading: true, listError: { status: 0 } },
      CollectionActions.loadCollectionsSuccess({ collections }),
    );
    expect(state.listLoading).toBeFalse();
    expect(state.listError).toBeNull();
    expect(state.collections).toEqual(collections);
  });

  it('stores the list failure status and clears the list flag on failure', () => {
    const state = collectionReducer(
      { ...initialState(), listLoading: true },
      CollectionActions.loadCollectionsFailure({ status: 503 }),
    );
    expect(state.listLoading).toBeFalse();
    expect(state.listError).toEqual({ status: 503 });
  });

  // Repro from the #38 review: a background refresh fails over a loaded list, then the user
  // deletes every collection. The page must say there are none, not that they didn't load.
  it('records no list error for a failed refresh over a loaded list, so deleting the last one reads empty', () => {
    let state = collectionReducer(
      initialState(),
      CollectionActions.loadCollectionsSuccess({ collections: [makeCollectionDto({ id: 'a' })] }),
    );
    state = collectionReducer(state, CollectionActions.loadCollectionsFailure({ status: 0 }));
    expect(state.listError).toBeNull();
    state = collectionReducer(state, CollectionActions.deleteCollectionSuccess({ id: 'a' }));
    expect(
      selectCollectionListView.projector(state.collections, state.listLoading, state.listError),
    ).toBe('empty');
  });

  // The tile stays on screen, pending, until the server answers (MtgEngine#27).
  it('marks a collection pending while its delete is in flight, and clears it either way', () => {
    const base = collectionReducer(
      initialState(),
      CollectionActions.loadCollectionsSuccess({
        collections: [makeCollectionDto({ id: 'a' }), makeCollectionDto({ id: 'b' })],
      }),
    );
    let state = collectionReducer(base, CollectionActions.deleteCollection({ id: 'a', name: 'A' }));
    state = collectionReducer(state, CollectionActions.deleteCollection({ id: 'b', name: 'B' }));
    expect(state.deletingIds).toEqual(['a', 'b']);
    expect(state.collections.map((c) => c.id)).toEqual(['a', 'b']);
    state = collectionReducer(state, CollectionActions.deleteCollectionSuccess({ id: 'a' }));
    expect(state.deletingIds).toEqual(['b']);
    expect(state.collections.map((c) => c.id)).toEqual(['b']);
    state = collectionReducer(
      state,
      CollectionActions.deleteCollectionFailure({ id: 'b', error: 'x' }),
    );
    expect(state.deletingIds).toEqual([]);
    expect(state.collections.map((c) => c.id)).toEqual(['b']);
  });

  it('keeps the list error while a retry is in flight so the panel stays and goes busy', () => {
    const state = collectionReducer(
      { ...initialState(), listError: { status: 0 } },
      CollectionActions.loadCollections(),
    );
    expect(state.listLoading).toBeTrue();
    expect(state.listError).toEqual({ status: 0 });
  });

  // MtgEngine#218: the list never loaded, so a collection created over the error panel must
  // not become the whole grid. The panel stays until a list load succeeds.
  it('keeps the failed view when a collection is created after the list failed to load', () => {
    let state = collectionReducer(
      initialState(),
      CollectionActions.loadCollectionsFailure({ status: 0 }),
    );
    state = collectionReducer(
      state,
      CollectionActions.createCollectionSuccess({ collection: makeCollectionDetail({ id: 'd' }) }),
    );
    expect(state.collections).toEqual([]);
    expect(
      selectCollectionListView.projector(state.collections, state.listLoading, state.listError),
    ).toBe('failed');
  });

  it('does not let a list load settle the detail load (both fire on the detail page)', () => {
    let state = collectionReducer(
      initialState(),
      CollectionActions.loadCollection({ id: 'col-1' }),
    );
    state = collectionReducer(state, CollectionActions.loadCollections());
    state = collectionReducer(
      state,
      CollectionActions.loadCollectionFailure({ id: 'col-1', status: 0 }),
    );
    state = collectionReducer(state, CollectionActions.loadCollectionsSuccess({ collections: [] }));
    expect(state.detailError).toEqual({ id: 'col-1', status: 0 });
    expect(state.detailLoading).toBeFalse();
  });

  // ---- loadCollection ----------------------------------------

  it('clears active collection and sets the detail flag on loadCollection', () => {
    const base: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail(),
    };
    const state = collectionReducer(base, CollectionActions.loadCollection({ id: 'col-1' }));
    expect(state.detailLoading).toBeTrue();
    expect(state.listLoading).toBeFalse();
    expect(state.activeCollection).toBeNull();
  });

  it('stores active collection and clears the detail flag and error on loadCollectionSuccess', () => {
    const detail = makeCollectionDetail({ id: 'col-2', name: 'Loaded' });
    const state = collectionReducer(
      { ...initialState(), detailLoading: true, detailError: { id: 'col-2', status: 0 } },
      CollectionActions.loadCollectionSuccess({ collection: detail }),
    );
    expect(state.detailLoading).toBeFalse();
    expect(state.detailError).toBeNull();
    expect(state.activeCollection).toEqual(detail);
  });

  for (const [status, kind] of [
    [401, 'sign-in'],
    [500, undefined],
  ] as const)
    it('hands the page the kind of a ' + status + ' read', () => {
      const failure = failureOf(new HttpErrorResponse({ status }));
      const state = collectionReducer(
        initialState(),
        CollectionActions.loadCollectionFailure({ id: 'col-1', ...failure }),
      );
      const load = selectCollectionDetailLoad('col-1').projector(
        state.detailLoading,
        state.detailError,
      );

      expect(load.failure?.kind).toBe(kind);
    });

  it('records the failed collection id and status on loadCollectionFailure', () => {
    const state = collectionReducer(
      { ...initialState(), detailLoading: true },
      CollectionActions.loadCollectionFailure({ id: 'col-1', status: 404 }),
    );
    expect(state.detailLoading).toBeFalse();
    expect(state.detailError).toEqual({ id: 'col-1', status: 404 });
    expect(state.activeCollection).toBeNull();
  });

  it('keeps the detail error across a retry of the same collection', () => {
    const state = collectionReducer(
      { ...initialState(), detailError: { id: 'col-1', status: 0 } },
      CollectionActions.loadCollection({ id: 'col-1' }),
    );
    expect(state.detailLoading).toBeTrue();
    expect(state.detailError).toEqual({ id: 'col-1', status: 0 });
  });

  it('clears the detail error when a different collection is loaded', () => {
    const state = collectionReducer(
      { ...initialState(), detailError: { id: 'col-1', status: 0 } },
      CollectionActions.loadCollection({ id: 'col-2' }),
    );
    expect(state.detailError).toBeNull();
  });

  it('keeps the collection on screen and sets no load error when a refresh fails', () => {
    const base: CollectionState = { ...initialState(), activeCollection: makeCollectionDetail() };
    const state = collectionReducer(
      base,
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    expect(state.activeCollection).toBe(base.activeCollection);
    expect(state.detailError).toBeNull();
    expect(state.listError).toBeNull();
  });

  it('keeps a refused query reason for the filter bar until the next good load', () => {
    const base: CollectionState = { ...initialState(), activeCollection: makeCollectionDetail() };
    const refused = collectionReducer(
      base,
      CollectionActions.refreshCollectionFailure({
        id: 'col-1',
        status: 429,
        queryNotice: 'Wait 3 seconds.',
      }),
    );
    expect(refused.queryNotice).toEqual({ id: 'col-1', message: 'Wait 3 seconds.' });
    expect(refused.activeCollection).toBe(base.activeCollection);

    const loaded = collectionReducer(
      refused,
      CollectionActions.loadCollectionSuccess({ collection: makeCollectionDetail() }),
    );
    expect(loaded.queryNotice).toBeNull();
  });

  it('drops a refused query reason when another collection is opened', () => {
    const state = collectionReducer(
      { ...initialState(), queryNotice: { id: 'col-1', message: 'Wait 3 seconds.' } },
      CollectionActions.loadCollection({ id: 'col-2' }),
    );
    expect(state.queryNotice).toBeNull();
  });

  it('clears the reason when a later refresh fails for another cause', () => {
    const state = collectionReducer(
      { ...initialState(), queryNotice: { id: 'col-1', message: 'Wait 3 seconds.' } },
      CollectionActions.refreshCollectionFailure({ id: 'col-1', status: 500, queryNotice: null }),
    );
    expect(state.queryNotice).toBeNull();
  });

  // ---- createCollection ----------------------------------------

  it('appends new collection summary on createCollectionSuccess', () => {
    const detail = makeCollectionDetail({ id: 'new-col', name: 'New', coverUri: 'https://c/1' });
    const base: CollectionState = {
      ...initialState(),
      collections: [makeCollectionDto({ id: 'existing' })],
    };
    const state = collectionReducer(
      base,
      CollectionActions.createCollectionSuccess({ collection: detail }),
    );
    expect(state.collections).toHaveSize(2);
    expect(state.collections[1].id).toBe('new-col');
    expect(state.collections[1].cardCount).toBe(0);
    expect(state.collections[1].coverUri).toBe('https://c/1');
  });

  // ---- deleteCollection ----------------------------------------

  it('removes collection by id on deleteCollectionSuccess', () => {
    const base: CollectionState = {
      ...initialState(),
      collections: [makeCollectionDto({ id: 'col-1' }), makeCollectionDto({ id: 'col-2' })],
    };
    const state = collectionReducer(
      base,
      CollectionActions.deleteCollectionSuccess({ id: 'col-1' }),
    );
    expect(state.collections).toHaveSize(1);
    expect(state.collections[0].id).toBe('col-2');
  });

  // ---- addCard ----------------------------------------

  it('appends new card to active collection on addCardSuccess', () => {
    const base: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({ cards: [] }),
    };
    const card = makeCollectionCard({ id: 'cc-new' });
    const state = collectionReducer(
      base,
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card, summary: null }),
    );
    expect(state.activeCollection!.cards).toHaveSize(1);
    expect(state.activeCollection!.cards[0].id).toBe('cc-new');
  });

  it('upserts (replaces) an existing card on addCardSuccess when id matches', () => {
    const existing = makeCollectionCard({ id: 'cc-1', quantity: 1 });
    const base: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({ cards: [existing] }),
    };
    const updated = makeCollectionCard({ id: 'cc-1', quantity: 3 });
    const state = collectionReducer(
      base,
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card: updated, summary: null }),
    );
    expect(state.activeCollection!.cards).toHaveSize(1);
    expect(state.activeCollection!.cards[0].quantity).toBe(3);
  });

  it('returns same state on addCardSuccess when activeCollection is null', () => {
    const card = makeCollectionCard();
    const base = initialState();
    const state = collectionReducer(
      base,
      CollectionActions.addCardSuccess({ collectionId: 'col-1', card, summary: null }),
    );
    expect(state).toBe(base);
  });

  // ---- updateCard ----------------------------------------

  it('keeps the optimistic quantity while a newer update is still in flight', () => {
    // Two rapid clicks: two updateCard dispatches, then the FIRST response lands. The
    // newer update is still pending, so the earlier response must not roll the tile back.
    const original = makeCollectionCard({ id: 'cc-1', quantity: 1, quantityFoil: 0 });
    let state: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({ cards: [original] }),
    };
    state = collectionReducer(
      state,
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'cc-1' }),
        collectionId: 'col-1',
        cardId: 'cc-1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
    state = collectionReducer(
      state,
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'cc-1' }),
        collectionId: 'col-1',
        cardId: 'cc-1',
        request: { quantity: 3, quantityFoil: 0 },
      }),
    );
    // Response to the first PUT (server saw quantity 2) — one update still outstanding.
    state = collectionReducer(
      state,
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'cc-1', quantity: 2, quantityFoil: 0 }),
        summary: null,
      }),
    );
    expect(state.activeCollection!.cards[0].quantity).toBe(3);
  });

  it('applies the server quantity authoritatively when the last update settles', () => {
    // The final response converges to the server's value — which may be clamped — so a
    // server-side normalization is never invisible to the client.
    const original = makeCollectionCard({ id: 'cc-1', quantity: 1, quantityFoil: 0 });
    let state: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({ cards: [original] }),
    };
    state = collectionReducer(
      state,
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'cc-1' }),
        collectionId: 'col-1',
        cardId: 'cc-1',
        request: { quantity: 10000, quantityFoil: 0 },
      }),
    );
    state = collectionReducer(
      state,
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'cc-1', quantity: 9999, quantityFoil: 0, notes: 'server' }),
        summary: null,
      }),
    );
    expect(state.activeCollection!.cards[0].quantity).toBe(9999);
    expect(state.activeCollection!.cards[0].notes).toBe('server');
  });

  // ---- a failed update rolls back (MtgEngine#444) ----------------

  describe('an update the server never took', () => {
    const plus = (quantity: number, quantityFoil = 0) =>
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'cc-1' }),
        collectionId: 'col-1',
        cardId: 'cc-1',
        request: { quantity, quantityFoil },
      });
    const failed = (cardId = 'cc-1', collectionId = 'col-1') =>
      CollectionActions.updateCardFailure({
        collectionId,
        cardId,
        error: 'Cannot reach the server',
      });
    const tile = (s: CollectionState) => s.activeCollection!.cards[0];
    const start = (): CollectionState => ({
      ...initialState(),
      activeCollection: makeCollectionDetail({
        cards: [
          makeCollectionCard({ id: 'cc-1', quantity: 2, quantityFoil: 1, quantityEtched: 1 }),
        ],
      }),
    });

    it('puts the tile back to what the server holds, not the ×3 it never saved', () => {
      let state = collectionReducer(start(), plus(3));

      state = collectionReducer(state, failed());

      expect([tile(state).quantity, tile(state).quantityFoil, tile(state).quantityEtched]).toEqual([
        2, 1, 1,
      ]);
      expect(state.pendingCardUpdates).toEqual({});
      expect(state.confirmedCounts).toEqual({});
    });

    it('keeps the newer optimistic count while another update is still in flight', () => {
      let state = collectionReducer(start(), plus(3));
      state = collectionReducer(state, plus(4));

      state = collectionReducer(state, failed());

      expect(tile(state).quantity).toBe(4);
      expect(state.pendingCardUpdates).toEqual({ 'cc-1': 1 });
    });

    it('rolls back to the count the server last confirmed, when the last of two fails', () => {
      let state = collectionReducer(start(), plus(3));
      state = collectionReducer(state, plus(4));
      state = collectionReducer(
        state,
        CollectionActions.updateCardSuccess({
          collectionId: 'col-1',
          card: makeCollectionCard({ id: 'cc-1', quantity: 3, quantityFoil: 1, quantityEtched: 1 }),
          summary: null,
        }),
      );

      state = collectionReducer(state, failed());

      expect(tile(state).quantity).toBe(3);
    });

    it('rolls back to where the first update in flight started, not to a later optimistic count', () => {
      let state = collectionReducer(start(), plus(3));
      state = collectionReducer(state, plus(4));
      state = collectionReducer(state, failed());

      state = collectionReducer(state, failed());

      expect(tile(state).quantity).toBe(2);
    });

    it('rolls back only the card whose update failed, not the others on the page', () => {
      const two: CollectionState = {
        ...start(),
        activeCollection: makeCollectionDetail({
          cards: [
            makeCollectionCard({ id: 'cc-0', quantity: 7 }),
            makeCollectionCard({ id: 'cc-1', quantity: 2, quantityFoil: 1, quantityEtched: 1 }),
          ],
        }),
      };
      let state = collectionReducer(two, plus(3));

      state = collectionReducer(state, failed());

      expect(state.activeCollection!.cards.map((c) => c.quantity)).toEqual([7, 2]);
    });

    it('keeps another card’s baseline when this card’s earlier update is saved', () => {
      const two: CollectionState = {
        ...start(),
        activeCollection: makeCollectionDetail({
          cards: [
            makeCollectionCard({ id: 'cc-0', quantity: 7 }),
            makeCollectionCard({ id: 'cc-1', quantity: 2 }),
          ],
        }),
      };
      let state = collectionReducer(
        two,
        CollectionActions.updateCard({
          row: makeCollectionCard({ id: 'cc-0' }),
          collectionId: 'col-1',
          cardId: 'cc-0',
          request: { quantity: 8, quantityFoil: 0 },
        }),
      );
      state = collectionReducer(state, plus(3));
      state = collectionReducer(state, plus(4));
      state = collectionReducer(
        state,
        CollectionActions.updateCardSuccess({
          collectionId: 'col-1',
          card: makeCollectionCard({ id: 'cc-1', quantity: 3 }),
          summary: null,
        }),
      );

      state = collectionReducer(state, failed('cc-0'));

      expect(state.activeCollection!.cards[0].quantity).toBe(7);
    });

    it('ignores a failure when no collection is on screen', () => {
      const empty: CollectionState = { ...initialState(), pendingCardUpdates: { 'cc-1': 1 } };

      expect(collectionReducer(empty, failed())).toEqual(empty);
    });

    it('holds no baseline once the last update in flight is saved', () => {
      let state = collectionReducer(start(), plus(3));

      state = collectionReducer(
        state,
        CollectionActions.updateCardSuccess({
          collectionId: 'col-1',
          card: makeCollectionCard({ id: 'cc-1', quantity: 3, quantityFoil: 1, quantityEtched: 1 }),
          summary: null,
        }),
      );

      expect(state.confirmedCounts).toEqual({});
      expect(state.pendingCardUpdates).toEqual({});
    });

    it('counts an offscreen write without editing the active page', () => {
      const state = collectionReducer(
        start(),
        CollectionActions.updateCard({
          row: makeCollectionCard({ id: 'cc-1' }),
          collectionId: 'col-2',
          cardId: 'cc-1',
          request: { quantity: 9, quantityFoil: 0 },
        }),
      );

      const expected = {
        ...start(),
        pendingWrites: { 'col-2': 1 },
        writeNumbers: { 'col-2': 1 },
      };
      expect(state).toEqual(expected);
    });

    it('leaves another collection’s page alone', () => {
      const state = collectionReducer(collectionReducer(start(), plus(3)), failed('cc-1', 'col-2'));

      expect(tile(state).quantity).toBe(3);
    });

    it('starts again from the server’s counts once the page reloads', () => {
      let state = collectionReducer(start(), plus(3));
      state = collectionReducer(
        state,
        CollectionActions.loadCollectionSuccess({
          collection: makeCollectionDetail({
            cards: [makeCollectionCard({ id: 'cc-1', quantity: 5 })],
          }),
        }),
      );

      state = collectionReducer(state, failed());

      expect(tile(state).quantity).toBe(5);
    });
  });

  it('applies quantities optimistically on updateCard dispatch', () => {
    const original = makeCollectionCard({ id: 'cc-1', quantity: 1, quantityFoil: 0 });
    const base: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({ cards: [original] }),
    };
    const state = collectionReducer(
      base,
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'cc-1' }),
        collectionId: 'col-1',
        cardId: 'cc-1',
        request: { quantity: 2, quantityFoil: 1 },
      }),
    );
    expect(state.activeCollection!.cards[0].quantity).toBe(2);
    expect(state.activeCollection!.cards[0].quantityFoil).toBe(1);
  });

  // ---- removeCard ----------------------------------------

  it('removes card by id on removeCardSuccess', () => {
    const card1 = makeCollectionCard({ id: 'cc-1' });
    const card2 = makeCollectionCard({ id: 'cc-2' });
    const base: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({ cards: [card1, card2] }),
    };
    const state = collectionReducer(
      base,
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'cc-1', summary: null }),
    );
    expect(state.activeCollection!.cards).toHaveSize(1);
    expect(state.activeCollection!.cards[0].id).toBe('cc-2');
  });

  it('returns same state on removeCardSuccess when activeCollection is null', () => {
    const base = initialState();
    const state = collectionReducer(
      base,
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'cc-1', summary: null }),
    );
    expect(state).toBe(base);
  });

  // ---- updateCollectionMeta ----------------------------------------

  it('updates name, description, and coverUri in collections list on updateCollectionMetaSuccess', () => {
    const base: CollectionState = {
      ...initialState(),
      collections: [
        makeCollectionDto({ id: 'col-1', name: 'Old', description: null, coverUri: null }),
      ],
    };
    const updated = makeCollectionDetail({
      id: 'col-1',
      name: 'New',
      description: 'desc',
      coverUri: 'art.jpg',
    });
    const state = collectionReducer(
      base,
      CollectionActions.updateCollectionMetaSuccess({ collection: updated }),
    );
    expect(state.collections[0].name).toBe('New');
    expect(state.collections[0].description).toBe('desc');
    expect(state.collections[0].coverUri).toBe('art.jpg');
  });

  it('updates activeCollection on updateCollectionMetaSuccess when ids match', () => {
    const base: CollectionState = {
      ...initialState(),
      collections: [makeCollectionDto({ id: 'col-1' })],
      activeCollection: makeCollectionDetail({ id: 'col-1', name: 'Old', coverUri: null }),
    };
    const updated = makeCollectionDetail({ id: 'col-1', name: 'New', coverUri: 'art.jpg' });
    const state = collectionReducer(
      base,
      CollectionActions.updateCollectionMetaSuccess({ collection: updated }),
    );
    expect(state.activeCollection!.name).toBe('New');
    expect(state.activeCollection!.coverUri).toBe('art.jpg');
  });

  it('leaves activeCollection unchanged on updateCollectionMetaSuccess when ids do not match', () => {
    const active = makeCollectionDetail({ id: 'col-2', name: 'Untouched' });
    const base: CollectionState = {
      ...initialState(),
      collections: [makeCollectionDto({ id: 'col-1' })],
      activeCollection: active,
    };
    const updated = makeCollectionDetail({ id: 'col-1', name: 'Changed' });
    const state = collectionReducer(
      base,
      CollectionActions.updateCollectionMetaSuccess({ collection: updated }),
    );
    expect(state.activeCollection).toBe(active);
  });

  it('does not change other collections on updateCollectionMetaSuccess', () => {
    const base: CollectionState = {
      ...initialState(),
      collections: [
        makeCollectionDto({ id: 'col-1', name: 'Target' }),
        makeCollectionDto({ id: 'col-2', name: 'Other' }),
      ],
    };
    const updated = makeCollectionDetail({ id: 'col-1', name: 'Updated' });
    const state = collectionReducer(
      base,
      CollectionActions.updateCollectionMetaSuccess({ collection: updated }),
    );
    expect(state.collections[1].name).toBe('Other');
  });

  // ---- failure actions ----------------------------------------

  // Mutations toast their own failure (notifyFailure$). Writing a load error here would
  // put the "didn't load" panel over a page that loaded fine.
  for (const [name, action] of [
    ['addCardFailure', CollectionActions.addCardFailure({ collectionId: 'col-1', error: 'x' })],
    [
      'updateCardFailure',
      CollectionActions.updateCardFailure({ collectionId: 'col-1', cardId: 'cc-1', error: 'x' }),
    ],
    [
      'removeCardFailure',
      CollectionActions.removeCardFailure({ collectionId: 'col-1', error: 'x' }),
    ],
    [
      'deleteCollectionFailure',
      CollectionActions.deleteCollectionFailure({ id: 'col-1', error: 'x' }),
    ],
  ] as const) {
    it(`sets no load error on ${name}`, () => {
      const base: CollectionState = {
        ...initialState(),
        activeCollection: makeCollectionDetail(),
      };
      const state = collectionReducer(base, action);
      expect(state).toEqual(base);
    });
  }

  // ---- moveCard -----------------------------------------------

  it('drops a fully moved card from the source view', () => {
    const card = makeCollectionCard({ id: 'cc-1' });
    const state = collectionReducer(
      {
        ...initialState(),
        activeCollection: makeCollectionDetail({
          cards: [card, makeCollectionCard({ id: 'cc-2' })],
        }),
      },
      CollectionActions.moveCardSuccess({
        collectionId: 'col-1',
        cardId: 'cc-1',
        result: { target: makeCollectionCard({ id: 'cc-9' }), sourceRemainder: null },
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['cc-2']);
  });

  it('keeps a partially moved card at its remaining quantity', () => {
    const card = makeCollectionCard({ id: 'cc-1', quantity: 4 });
    const state = collectionReducer(
      { ...initialState(), activeCollection: makeCollectionDetail({ cards: [card] }) },
      CollectionActions.moveCardSuccess({
        collectionId: 'col-1',
        cardId: 'cc-1',
        result: {
          target: makeCollectionCard({ id: 'cc-9', quantity: 1 }),
          sourceRemainder: makeCollectionCard({ id: 'cc-1', quantity: 3 }),
        },
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    expect(state.activeCollection!.cards.length).toBe(1);
    expect(state.activeCollection!.cards[0].quantity).toBe(3);
  });

  it('ignores a move that landed in a collection we are not viewing', () => {
    const active = makeCollectionDetail({ id: 'col-2', cards: [makeCollectionCard()] });
    const state = collectionReducer(
      { ...initialState(), activeCollection: active },
      CollectionActions.moveCardSuccess({
        collectionId: 'col-1',
        cardId: 'cc-1',
        result: { target: makeCollectionCard(), sourceRemainder: null },
        targetCollectionId: 'col-3',
        targetName: 'Other',
      }),
    );
    expect(state.activeCollection).toBe(active);
  });

  describe('list card counts after a move (MtgEngine#115)', () => {
    const listed = (cards: CollectionCardDto[]): CollectionState => ({
      ...initialState(),
      collections: [
        makeCollectionDto({ id: 'col-1', cardCount: 10 }),
        makeCollectionDto({ id: 'col-2', cardCount: 5 }),
        makeCollectionDto({ id: 'col-3', cardCount: 7 }),
      ],
      activeCollection: makeCollectionDetail({ cards }),
    });
    const counts = (s: CollectionState) => s.collections.map((c) => c.cardCount);
    const source = makeCollectionCard({
      id: 'cc-1',
      quantity: 2,
      quantityFoil: 1,
      quantityEtched: 1,
    });

    it('moves every copy of a whole row from the source count to the target count', () => {
      const state = collectionReducer(
        listed([source]),
        CollectionActions.moveCardSuccess({
          collectionId: 'col-1',
          cardId: 'cc-1',
          result: { target: makeCollectionCard({ id: 'cc-9' }), sourceRemainder: null },
          targetCollectionId: 'col-2',
          targetName: 'Other',
        }),
      );
      expect(counts(state)).toEqual([6, 9, 7]);
    });

    it('moves only the copies that left when part of a row moved', () => {
      const state = collectionReducer(
        listed([source]),
        CollectionActions.moveCardSuccess({
          collectionId: 'col-1',
          cardId: 'cc-1',
          result: {
            target: makeCollectionCard({ id: 'cc-9' }),
            sourceRemainder: { ...source, quantity: 1, quantityEtched: 0 },
          },
          targetCollectionId: 'col-3',
          targetName: 'Other',
        }),
      );
      expect(counts(state)).toEqual([8, 5, 9]);
    });

    it('moves the copies of the moved row, not of the row above it, and keeps that row', () => {
      const above = makeCollectionCard({ id: 'cc-2', quantity: 9 });
      const state = collectionReducer(
        listed([above, source]),
        CollectionActions.moveCardSuccess({
          collectionId: 'col-1',
          cardId: 'cc-1',
          result: {
            target: makeCollectionCard({ id: 'cc-9' }),
            sourceRemainder: { ...source, quantity: 1, quantityEtched: 0 },
          },
          targetCollectionId: 'col-3',
          targetName: 'Other',
        }),
      );
      expect(counts(state)).toEqual([8, 5, 9]);
      expect(state.activeCollection!.cards.map((c) => [c.id, c.quantity])).toEqual([
        ['cc-2', 9],
        ['cc-1', 1],
      ]);
    });

    it('changes nothing when no collection page is open', () => {
      const before: CollectionState = { ...listed([]), activeCollection: null };
      const state = collectionReducer(
        before,
        CollectionActions.moveCardSuccess({
          collectionId: 'col-1',
          cardId: 'cc-1',
          result: { target: makeCollectionCard({ id: 'cc-9' }), sourceRemainder: null },
          targetCollectionId: 'col-2',
          targetName: 'Other',
        }),
      );
      expect(state).toBe(before);
    });

    it('leaves the counts alone when the moved row is not on the page', () => {
      const state = collectionReducer(
        listed([]),
        CollectionActions.moveCardSuccess({
          collectionId: 'col-1',
          cardId: 'cc-1',
          result: { target: makeCollectionCard({ id: 'cc-9' }), sourceRemainder: source },
          targetCollectionId: 'col-2',
          targetName: 'Other',
        }),
      );
      expect(counts(state)).toEqual([10, 5, 7]);
    });

    // MtgEngine#339: a bulk move answers with the copies it moved, so the list follows them.
    it('moves the copies a bulk move transferred from the source count to the target count', () => {
      const state = collectionReducer(
        listed([source]),
        CollectionActions.moveCardsSuccess({
          collectionId: 'col-1',
          result: {
            cardsMoved: 1,
            cardsFolded: 1,
            copiesTransferred: 6,
            removedCardIds: ['cc-1'],
            summary: null,
          },
          targetCollectionId: 'col-3',
          targetName: 'Other',
        }),
      );
      expect(counts(state)).toEqual([4, 5, 13]);
    });
  });

  // ---- mergeCollections ---------------------------------------

  function mergeResult(overrides: Record<string, unknown> = {}) {
    return {
      cardsMoved: 1,
      cardsFolded: 0,
      copiesTransferred: 1,
      sourceDeleted: false,
      target: makeCollectionDetail({ id: 'col-target', cards: [makeCollectionCard()] }),
      ...overrides,
    };
  }

  it('adopts the merged target when it is the collection on screen', () => {
    const state = collectionReducer(
      {
        ...initialState(),
        activeCollection: makeCollectionDetail({ id: 'col-target', cards: [] }),
      },
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-src',
        result: mergeResult(),
        targetName: 'Target',
      }),
    );
    expect(state.activeCollection!.cards.length).toBe(1);
  });

  it('removes a deleted source from the list', () => {
    const state = collectionReducer(
      {
        ...initialState(),
        collections: [
          makeCollectionDto({ id: 'col-src' }),
          makeCollectionDto({ id: 'col-target' }),
        ],
      },
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-src',
        result: mergeResult({ sourceDeleted: true }),
        targetName: 'Target',
      }),
    );
    expect(state.collections.map((c) => c.id)).toEqual(['col-target']);
  });

  it('empties the source view when it survives the merge', () => {
    const state = collectionReducer(
      {
        ...initialState(),
        activeCollection: makeCollectionDetail({ id: 'col-src', cards: [makeCollectionCard()] }),
      },
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-src',
        result: mergeResult(),
        targetName: 'Target',
      }),
    );
    expect(state.activeCollection!.id).toBe('col-src');
    expect(state.activeCollection!.cards).toEqual([]);
  });

  it('clears the view when the source we were looking at was deleted', () => {
    const state = collectionReducer(
      {
        ...initialState(),
        activeCollection: makeCollectionDetail({ id: 'col-src', cards: [makeCollectionCard()] }),
      },
      CollectionActions.mergeCollectionsSuccess({
        sourceCollectionId: 'col-src',
        result: mergeResult({ sourceDeleted: true }),
        targetName: 'Target',
      }),
    );
    expect(state.activeCollection).toBeNull();
  });
});

describe('collection delayed mutation isolation', () => {
  it('ignores an add response from a previously viewed destination', () => {
    const state: CollectionState = { ...initialState(), activeCollection: makeCollectionDetail() };
    const next = collectionReducer(
      state,
      CollectionActions.addCardSuccess({
        collectionId: 'another',
        card: makeCollectionCard(),
        summary: null,
      }),
    );
    expect(next).toBe(state);
  });
});

// MtgEngine#115: a card change answers with the collection's totals, so the page is updated in
// place instead of refetched. The page's own window (page, size, notice) never changes.
describe('collection card changes apply the returned totals', () => {
  const pageData = (overrides: Partial<CollectionPageData> = {}): CollectionPageData => ({
    page: 2,
    pageSize: 20,
    total: 30,
    totalRows: 40,
    valuation: { value: 10, priced: 3, copies: 4 },
    insights: [],
    setOptions: [{ value: 'old', label: 'Old set' }],
    queryError: 'kept',
    ...overrides,
  });
  const summary: CollectionSummary = {
    totalRows: 41,
    valuation: { value: 12.5, priced: 5, copies: 6 },
    insights: [{ id: 'x' } as unknown as CollectionSummary['insights'][number]],
    setOptions: [{ value: 'neo', label: 'Kamigawa: Neon Dynasty' }],
  };
  const viewing = (...ids: string[]): CollectionState => ({
    ...initialState(),
    activeCollection: makeCollectionDetail({
      cards: ids.map((id) => makeCollectionCard({ id })),
      pageData: pageData(),
    }),
  });
  const updated = (total: number) => ({ ...pageData({ total }), ...summary });

  const survivor = makeCollectionCard({ id: 'b', quantity: 3 });
  const fold = CollectionActions.updateCardSuccess({
    collectionId: 'col-1',
    cardId: 'a',
    card: survivor,
    removedIds: ['a'],
    summary: null,
  });

  it('applies a fold to unpaged rows without guessing the list count', () => {
    const collections = [makeCollectionDto({ cardCount: 4 })];
    const state = collectionReducer(
      {
        ...initialState(),
        collections,
        activeCollection: makeCollectionDetail({
          cards: [makeCollectionCard({ id: 'a' }), makeCollectionCard({ id: 'b' })],
        }),
      },
      fold,
    );
    expect(state.collections).toEqual(collections);
    expect(state.activeCollection!.cards).toEqual([survivor]);
    expect(state.activeCollection!.fold).toEqual({
      survivorId: 'b',
      removedIds: ['a'],
      local: false,
      stale: false,
    });
  });

  it('keeps off-page sets and advances the matching count from its own previous total', () => {
    const previous = viewing('a', 'b');
    const data = pageData({ matchingCopies: 2 });
    previous.activeCollection!.pageData = data;
    const next = collectionReducer(previous, fold);
    expect(next.activeCollection!.pageData).toEqual({
      ...data,
      total: 29,
      totalRows: 39,
      matchingCopies: 3,
      valuation: { value: 10, priced: 3, copies: 5 },
    });
  });

  it('applies an Insights reply only to the same collection with a stale fold', () => {
    const stale = collectionReducer(viewing('a', 'b'), fold);
    const late = { ...summary, totalRows: 99 };
    const refresh = (id: string, value: CollectionSummary) =>
      CollectionActions.refreshInsightsSuccess({ id, summary: value });
    const reply = refresh('col-1', late);
    const closed = initialState();
    const original = viewing('a', 'b');
    expect(collectionReducer(closed, reply)).toBe(closed);
    expect(collectionReducer(original, reply)).toBe(original);
    expect(collectionReducer(stale, refresh('other', late))).toBe(stale);
    const fresh = collectionReducer(stale, refresh('col-1', summary));
    expect(fresh.activeCollection!.pageData!.totalRows).toBe(41);
    expect(collectionReducer(fresh, reply)).toBe(fresh);
  });

  it('appends a new row, counts it on the page and takes the new totals', () => {
    const state = collectionReducer(
      viewing('a'),
      CollectionActions.addCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'new' }),
        summary,
      }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['a', 'new']);
    expect(state.activeCollection!.pageData).toEqual(updated(31));
  });

  it('does not count copies folded into a row already on the page', () => {
    const state = collectionReducer(
      viewing('a'),
      CollectionActions.addCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'a', quantity: 5 }),
        summary,
      }),
    );
    expect(state.activeCollection!.cards[0].quantity).toBe(5);
    expect(state.activeCollection!.pageData).toEqual(updated(30));
  });

  it('takes the totals of the last edit to settle, not of an earlier one', () => {
    let state = viewing('a');
    const edit = (quantity: number) =>
      CollectionActions.updateCard({
        row: makeCollectionCard({ id: 'a' }),
        collectionId: 'col-1',
        cardId: 'a',
        request: { quantity, quantityFoil: 0 },
      });
    state = collectionReducer(state, edit(2));
    state = collectionReducer(state, edit(3));
    const first = { ...summary, totalRows: 99 };
    state = collectionReducer(
      state,
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'a', quantity: 2 }),
        summary: first,
      }),
    );
    expect(state.activeCollection!.pageData).toEqual(pageData());
    state = collectionReducer(
      state,
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'a', quantity: 3 }),
        summary,
      }),
    );
    expect(state.activeCollection!.pageData).toEqual(updated(30));
  });

  it('drops a removed row from the page count and takes the new totals', () => {
    const state = collectionReducer(
      viewing('a', 'b'),
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['b']);
    expect(state.activeCollection!.pageData).toEqual(updated(29));
  });

  it('does not drop the page count for a removed row that was not on the page', () => {
    let state = viewing('a', 'b');
    // The optimistic remove already took the row off the page before the answer came.
    state = collectionReducer(
      state,
      CollectionActions.removeCard({
        row: makeCollectionCard({ id: 'a' }),
        collectionId: 'col-1',
        cardId: 'a',
      }),
    );
    state = collectionReducer(
      state,
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary }),
    );
    expect(state.activeCollection!.pageData!.total).toBe(29);
    state = collectionReducer(
      state,
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'gone', summary }),
    );
    expect(state.activeCollection!.pageData!.total).toBe(29);
  });

  it('applies a bulk edit in place: changed rows replace theirs, removed rows leave the count', () => {
    const state = collectionReducer(
      viewing('a', 'b', 'c'),
      CollectionActions.bulkEditSuccess({
        collectionId: 'col-1',
        result: {
          rows: [makeCollectionCard({ id: 'b', condition: 'LP' }), makeCollectionCard({ id: 'x' })],
          removedIds: ['a', 'gone'],
          summary,
        },
      }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['b', 'c']);
    expect(state.activeCollection!.cards[0].condition).toBe('LP');
    expect(state.activeCollection!.pageData).toEqual(updated(29));
  });

  it('ignores a bulk edit of a collection that is not on screen', () => {
    const base = viewing('a');
    const state = collectionReducer(
      base,
      CollectionActions.bulkEditSuccess({
        collectionId: 'other',
        result: { rows: [], removedIds: ['a'], summary },
      }),
    );
    expect(state).toBe(base);
  });

  it('ignores a bulk edit that answers after the collection was closed', () => {
    const base = initialState();
    const state = collectionReducer(
      base,
      CollectionActions.bulkEditSuccess({
        collectionId: 'col-1',
        result: { rows: [], removedIds: ['a'], summary },
      }),
    );
    expect(state).toBe(base);
  });

  it('counts a row that moved whole out of the page, and the source totals', () => {
    const state = collectionReducer(
      viewing('a', 'b'),
      CollectionActions.moveCardSuccess({
        collectionId: 'col-1',
        cardId: 'a',
        result: { target: makeCollectionCard({ id: 't' }), sourceRemainder: null, summary },
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    expect(state.activeCollection!.pageData).toEqual(updated(29));
  });

  it('keeps the page count when part of a row moved', () => {
    const state = collectionReducer(
      viewing('a'),
      CollectionActions.moveCardSuccess({
        collectionId: 'col-1',
        cardId: 'a',
        result: {
          target: makeCollectionCard({ id: 't' }),
          sourceRemainder: makeCollectionCard({ id: 'a', quantity: 1 }),
          summary,
        },
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    expect(state.activeCollection!.pageData).toEqual(updated(30));
  });

  it('counts only the moved rows that were on the page', () => {
    const state = collectionReducer(
      viewing('a', 'b', 'c'),
      CollectionActions.moveCardsSuccess({
        collectionId: 'col-1',
        result: {
          cardsMoved: 3,
          cardsFolded: 0,
          copiesTransferred: 3,
          removedCardIds: ['a', 'b', 'elsewhere'],
          summary,
        },
        targetCollectionId: 'col-2',
        targetName: 'Other',
      }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['c']);
    expect(state.activeCollection!.pageData).toEqual(updated(28));
  });

  it('leaves the page data alone when the answer has no totals (the effects refetch)', () => {
    const state = collectionReducer(
      viewing('a'),
      CollectionActions.removeCardSuccess({ collectionId: 'col-1', cardId: 'a', summary: null }),
    );
    expect(state.activeCollection!.pageData).toEqual(pageData());
  });

  it('takes a removed row off the page at once and drops the page count by one', () => {
    const state = collectionReducer(
      viewing('a', 'b'),
      CollectionActions.removeCard({
        row: makeCollectionCard({ id: 'a' }),
        collectionId: 'col-1',
        cardId: 'a',
      }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['b']);
    expect(state.activeCollection!.pageData).toEqual(pageData({ total: 29 }));
  });

  it('takes a removed row off a collection that has no page data', () => {
    const base: CollectionState = {
      ...initialState(),
      activeCollection: makeCollectionDetail({
        cards: [makeCollectionCard({ id: 'a' }), makeCollectionCard({ id: 'b' })],
      }),
    };
    const state = collectionReducer(
      base,
      CollectionActions.removeCard({
        row: makeCollectionCard({ id: 'a' }),
        collectionId: 'col-1',
        cardId: 'a',
      }),
    );
    expect(state.activeCollection!.cards.map((c) => c.id)).toEqual(['b']);
    expect(state.activeCollection!.name).toBe('My Collection');
    expect(state.activeCollection!.pageData).toBeUndefined();
  });

  it('replaces only the row an add folded into, and leaves the other rows', () => {
    const state = collectionReducer(
      viewing('a', 'b'),
      CollectionActions.addCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'b', quantity: 4 }),
        summary,
      }),
    );
    expect(state.activeCollection!.cards.map((c) => [c.id, c.quantity])).toEqual([
      ['a', 1],
      ['b', 4],
    ]);
  });

  it('replaces only the edited row when the last edit settles', () => {
    const state = collectionReducer(
      viewing('a', 'b'),
      CollectionActions.updateCardSuccess({
        collectionId: 'col-1',
        card: makeCollectionCard({ id: 'b', quantity: 7 }),
        summary,
      }),
    );
    expect(state.activeCollection!.cards.map((c) => [c.id, c.quantity])).toEqual([
      ['a', 1],
      ['b', 7],
    ]);
  });

  // A late answer for a collection the user has left must not touch the one on screen.
  describe('leaves another collection on screen alone', () => {
    it('counts a removal even when its page is closed, leaving any open page alone', () => {
      for (const base of [viewing('a'), initialState()]) {
        const next = collectionReducer(
          base,
          CollectionActions.removeCard({
            row: makeCollectionCard({ id: 'a' }),
            collectionId: 'other',
            cardId: 'a',
          }),
        );
        const expected = { ...base, pendingWrites: { other: 1 }, writeNumbers: { other: 1 } };
        expect(next).toEqual(expected);
      }
    });
    const answers = [
      [
        'moveCardsSuccess',
        CollectionActions.moveCardsSuccess({
          collectionId: 'other',
          result: {
            cardsMoved: 1,
            cardsFolded: 0,
            copiesTransferred: 1,
            removedCardIds: ['a'],
            summary,
          },
          targetCollectionId: 'col-2',
          targetName: 'Other',
        }),
      ],
      [
        'updateCardSuccess',
        CollectionActions.updateCardSuccess({
          collectionId: 'other',
          card: makeCollectionCard({ id: 'a', quantity: 9 }),
          summary,
        }),
      ],
    ] as const;

    for (const [name, action] of answers) {
      it(`on ${name}`, () => {
        const base = viewing('a');
        expect(collectionReducer(base, action)).toBe(base);
      });

      it(`on ${name} with no collection open`, () => {
        const base = initialState();
        expect(collectionReducer(base, action)).toBe(base);
      });
    }
  });
});
