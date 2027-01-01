import { selectActiveDeck } from './deck.selectors';
import { buildTarget, changeCopy, deckReducer, DeckState, withBuildSteps } from './deck.reducer';
import { DeckActions } from './deck.actions';
import { ForumActions } from '../forum/forum.actions';
import { DeckDto, DeckDetailDto } from '../../services/deck-api.service';
import { CollectionCardDto } from '../../models/card.models';
import { makeCard } from '../../testing/test-factories';

function initialState(): DeckState {
  return { decks: [], activeDeck: null, loading: false, error: null, pendingCardUpdates: {} };
}

function makeDeckDto(overrides: Partial<DeckDto> = {}): DeckDto {
  return {
    id: 'deck-1',
    name: 'My Deck',
    coverUri: null,
    format: 'commander',
    commanderOracleId: null,
    cardCount: 0,
    isPublished: false,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    ...overrides,
  };
}

function makeDeckDetail(overrides: Partial<DeckDetailDto> = {}): DeckDetailDto {
  return {
    id: 'deck-1',
    name: 'My Deck',
    coverUri: null,
    format: 'commander',
    commanderOracleId: null,
    tags: [],
    notes: null,
    isPublished: false,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    cards: [],
    ...overrides,
  };
}

function makeDeckCard(overrides: Partial<CollectionCardDto> = {}): CollectionCardDto {
  return {
    id: 'cc-1',
    oracleId: 'oracle-1',
    scryfallId: 'sf-1',
    quantity: 1,
    quantityFoil: 0,
    notes: null,
    board: 'main',
    addedAt: '2024-01-01',
    cardDetails: makeCard(),
    ...overrides,
  };
}

describe('deckReducer', () => {
  it('applies second commander save and clear responses to both deck views', () => {
    let state: DeckState = {
      ...initialState(),
      decks: [makeDeckDto()],
      activeDeck: makeDeckDetail(),
    };
    for (const secondaryCommanderOracleId of ['second', null]) {
      state = deckReducer(
        state,
        DeckActions.updateDeckMetaSuccess({ deck: makeDeckDetail({ secondaryCommanderOracleId }) }),
      );
      expect(state.activeDeck?.secondaryCommanderOracleId).toBe(secondaryCommanderOracleId);
      expect(state.decks[0].secondaryCommanderOracleId).toBe(secondaryCommanderOracleId);
    }
  });
  it('does not copy the save ticket into the deck (MtgEngine#1091)', () => {
    const base: DeckState = { ...initialState(), activeDeck: makeDeckDetail() };

    const state = deckReducer(
      base,
      DeckActions.updateDeckMeta({ id: base.activeDeck!.id, name: 'Renamed', ticket: 7 }),
    );

    expect(state.activeDeck!.name).toBe('Renamed');
    expect('ticket' in state.activeDeck!).toBeFalse();
  });

  // ---- legality (#129) ----------------------------------------------

  const ILLEGAL = { isLegal: false, cardCount: 1, issues: ['DeckSize' as const], cards: [] };

  it('puts a rechecked legality on the active deck and leaves its cards alone', () => {
    const cards = [makeDeckCard()];
    const base: DeckState = { ...initialState(), activeDeck: makeDeckDetail({ cards }) };
    const state = deckReducer(
      base,
      DeckActions.refreshLegalitySuccess({ deckId: 'deck-1', legality: ILLEGAL }),
    );
    expect(state.activeDeck?.legality).toEqual(ILLEGAL);
    expect(state.activeDeck?.cards).toBe(cards);
  });

  it('ignores a legality answer for a deck that is no longer open', () => {
    for (const activeDeck of [makeDeckDetail(), null]) {
      const base: DeckState = { ...initialState(), activeDeck };
      const state = deckReducer(
        base,
        DeckActions.refreshLegalitySuccess({ deckId: 'deck-2', legality: ILLEGAL }),
      );
      expect(state).toBe(base);
    }
  });

  it('takes the legality from a meta save, so a format change shows its verdict at once', () => {
    const base: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({ legality: ILLEGAL }),
    };
    const state = deckReducer(
      base,
      DeckActions.updateDeckMetaSuccess({ deck: makeDeckDetail({ format: 'modern' }) }),
    );
    expect(state.activeDeck?.legality).toBeNull();
  });

  it('drops the verdict when the format changes, and keeps it otherwise (MtgEngine#844)', () => {
    const legality = { ...ILLEGAL };
    const base: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({ format: 'commander', legality }),
    };
    const after = (patch: { format?: string | null; name?: string }) =>
      deckReducer(base, DeckActions.updateDeckMeta({ id: base.activeDeck!.id, ...patch }))
        .activeDeck!.legality;

    expect(after({ format: 'modern' })).toBeNull();
    expect(after({ format: null })).toBeNull();
    expect(after({ format: 'commander' })).toBe(legality);
    expect(after({ name: 'Renamed' })).toBe(legality);

    const pending = deckReducer(
      base,
      DeckActions.updateDeckMeta({ id: base.activeDeck!.id, format: 'modern' }),
    );
    const refused = deckReducer(pending, DeckActions.updateDeckMetaFailure({ error: 'Failed' }));
    expect(refused.activeDeck!.legalityCheck).toBeUndefined();
    expect(refused.activeDeck!.legality).toBe(legality);
  });

  // ---- did not load (MtgEngine#447) ---------------------------------

  describe('a load that failed with nothing on screen', () => {
    const fail = (s: DeckState) =>
      deckReducer(s, DeckActions.loadDecksFailure({ error: 'x', kind: 'server' }));
    const failDeck = (s: DeckState, id = 'deck-1') =>
      deckReducer(s, DeckActions.loadDeckFailure({ id, status: 404, error: 'x', kind: 'server' }));

    it('marks the list as not loaded when no deck is on screen', () => {
      expect(fail(initialState()).listLoadFailed).toBeTrue();
    });

    it('keeps decks already on screen as the list, not an error, when a refresh fails', () => {
      expect(fail({ ...initialState(), decks: [makeDeckDto()] }).listLoadFailed).toBeFalse();
    });

    it('keeps the failure through a retry, and clears it when the list arrives', () => {
      const retrying = deckReducer(fail(initialState()), DeckActions.loadDecks());
      expect(retrying.listLoadFailed).toBeTrue();

      const loaded = deckReducer(retrying, DeckActions.loadDecksSuccess({ decks: [] }));
      expect(loaded.listLoadFailed).toBeFalse();
    });

    for (const status of [429, 502, 504, 500]) {
      it(
        'keeps the server’s advice for a ' + status + ' only when it says more than the page',
        () => {
          // Every one of these says more than the page does: a 500 is a server fault (#1010).
          const advice = 'advice';
          const list = deckReducer(
            initialState(),
            DeckActions.loadDecksFailure({ error: 'advice', status, kind: 'server' }),
          );
          const open = deckReducer(
            initialState(),
            DeckActions.loadDeckFailure({ id: 'a', status, error: 'advice', kind: 'server' }),
          );

          expect(list.listFailure?.message).toBe(advice);
          expect(open.failedDeck?.failure?.message).toBe(advice);
        },
      );
    }

    it('records which deck did not load', () => {
      expect(failDeck(initialState(), 'deck-9').failedDeck).toEqual({ id: 'deck-9', status: 404 });
    });

    it('does not call a deck on screen "not loaded" when only its refresh failed', () => {
      const state = failDeck({ ...initialState(), activeDeck: makeDeckDetail() });
      expect(state.failedDeck ?? null).toBeNull();
    });

    it('keeps the failure through a retry of the same deck, and drops it for another', () => {
      const failed = failDeck(initialState(), 'deck-1');

      expect(deckReducer(failed, DeckActions.loadDeck({ id: 'deck-1' })).failedDeck).toEqual({
        id: 'deck-1',
        status: 404,
      });
      expect(deckReducer(failed, DeckActions.loadDeck({ id: 'deck-2' })).failedDeck).toBeNull();
    });

    it('stops loading however a load settles, so a retry’s busy state always ends', () => {
      const loading = { ...initialState(), loading: true };

      expect(fail(loading).loading).toBeFalse();
      expect(failDeck(loading).loading).toBeFalse();
      expect(deckReducer(loading, DeckActions.loadDecksSuccess({ decks: [] })).loading).toBeFalse();
      expect(
        deckReducer(loading, DeckActions.loadDeckSuccess({ deck: makeDeckDetail() })).loading,
      ).toBeFalse();
    });

    it('clears the failure when the deck arrives', () => {
      const state = deckReducer(
        failDeck(initialState()),
        DeckActions.loadDeckSuccess({ deck: makeDeckDetail() }),
      );
      expect(state.failedDeck).toBeNull();
    });
  });

  // ---- load ---------------------------------------------------------

  it('sets loading and clears active deck on loadDeck', () => {
    const base: DeckState = { ...initialState(), activeDeck: makeDeckDetail() };
    const state = deckReducer(base, DeckActions.loadDeck({ id: 'deck-1' }));
    expect(state.loading).toBeTrue();
    expect(state.activeDeck).toBeNull();
  });

  it('stores the deck and resets pending updates on loadDeckSuccess', () => {
    const base: DeckState = { ...initialState(), pendingCardUpdates: { 'cc-1': 2 } };
    const deck = makeDeckDetail({ id: 'deck-2' });
    const state = deckReducer(base, DeckActions.loadDeckSuccess({ deck }));
    expect(state.activeDeck).toEqual(deck);
    expect(state.pendingCardUpdates).toEqual({});
  });

  it('places a new unfiled deck before all existing folders on createDeckSuccess', () => {
    const before = deckReducer(
      initialState(),
      DeckActions.createDeckSuccess({ deck: makeDeckDetail({ id: 'old', folderId: 'f' }) }),
    );
    const state = deckReducer(
      before,
      DeckActions.createDeckSuccess({ deck: makeDeckDetail({ id: 'new' }) }),
    );
    expect(state.decks.map((d) => d.id)).toEqual(['new', 'old']);
    expect(state.decks[0].cardCount).toBe(0);
  });

  // ---- optimistic quantity + pending counter ------------------------

  it('applies quantity optimistically and counts the in-flight update', () => {
    const base: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({ cards: [makeDeckCard({ id: 'cc-1', quantity: 1 })] }),
    };
    const state = deckReducer(
      base,
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'cc-1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
    expect(state.activeDeck!.cards[0].quantity).toBe(2);
    expect(state.pendingCardUpdates!['cc-1']).toBe(1);
  });

  it('keeps the optimistic quantity while a newer update is still pending', () => {
    let state: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({ cards: [makeDeckCard({ id: 'cc-1', quantity: 1 })] }),
    };
    state = deckReducer(
      state,
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'cc-1',
        request: { quantity: 2, quantityFoil: 0 },
      }),
    );
    state = deckReducer(
      state,
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'cc-1',
        request: { quantity: 3, quantityFoil: 0 },
      }),
    );
    // First PUT's response lands; a newer update is still outstanding.
    state = deckReducer(
      state,
      DeckActions.updateCardSuccess({
        deckId: 'deck-1',
        card: makeDeckCard({ id: 'cc-1', quantity: 2, quantityFoil: 0 }),
      }),
    );
    expect(state.activeDeck!.cards[0].quantity).toBe(3);
    expect(state.pendingCardUpdates!['cc-1']).toBe(1);
  });

  it('applies the server quantity authoritatively when the last update settles', () => {
    let state: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({ cards: [makeDeckCard({ id: 'cc-1', quantity: 1 })] }),
    };
    state = deckReducer(
      state,
      DeckActions.updateCard({
        deckId: 'deck-1',
        cardId: 'cc-1',
        request: { quantity: 10000, quantityFoil: 0 },
      }),
    );
    state = deckReducer(
      state,
      DeckActions.updateCardSuccess({
        deckId: 'deck-1',
        card: makeDeckCard({ id: 'cc-1', quantity: 9999, quantityFoil: 0, notes: 'server' }),
      }),
    );
    expect(state.activeDeck!.cards[0].quantity).toBe(9999);
    expect(state.activeDeck!.cards[0].notes).toBe('server');
    expect(state.pendingCardUpdates!['cc-1']).toBeUndefined();
  });

  it('removes a card optimistically on removeCard', () => {
    const base: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({
        cards: [makeDeckCard({ id: 'cc-1' }), makeDeckCard({ id: 'cc-2' })],
      }),
    };
    const state = deckReducer(base, DeckActions.removeCard({ deckId: 'deck-1', cardId: 'cc-1' }));
    expect(state.activeDeck!.cards.map((c) => c.id)).toEqual(['cc-2']);
  });

  it('upserts on addCardSuccess: appends a new card, replaces a matching id', () => {
    const base: DeckState = {
      ...initialState(),
      activeDeck: makeDeckDetail({ cards: [makeDeckCard({ id: 'cc-1', quantity: 1 })] }),
    };
    const appended = deckReducer(
      base,
      DeckActions.addCardSuccess({ deckId: 'deck-1', card: makeDeckCard({ id: 'cc-2' }) }),
    );
    expect(appended.activeDeck!.cards.map((c) => c.id)).toEqual(['cc-1', 'cc-2']);

    const replaced = deckReducer(
      base,
      DeckActions.addCardSuccess({
        deckId: 'deck-1',
        card: makeDeckCard({ id: 'cc-1', quantity: 4 }),
      }),
    );
    expect(replaced.activeDeck!.cards).toHaveSize(1);
    expect(replaced.activeDeck!.cards[0].quantity).toBe(4);
  });

  // ---- meta + delete + failures -------------------------------------

  it('optimistically updates deck meta in both the list and the active deck', () => {
    const base: DeckState = {
      ...initialState(),
      decks: [makeDeckDto({ id: 'deck-1', name: 'Old' })],
      activeDeck: makeDeckDetail({ id: 'deck-1', name: 'Old' }),
    };
    const state = deckReducer(base, DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New' }));
    expect(state.decks[0].name).toBe('New');
    expect(state.activeDeck!.name).toBe('New');
  });

  it('applies a partial meta patch without blanking the fields it did not send', () => {
    const base: DeckState = {
      ...initialState(),
      decks: [
        makeDeckDto({
          id: 'deck-1',
          coverUri: 'cover.jpg',
          commanderOracleId: 'first',
          secondaryCommanderOracleId: 'second',
        }),
      ],
      activeDeck: makeDeckDetail({
        id: 'deck-1',
        coverUri: 'cover.jpg',
        commanderOracleId: 'first',
        secondaryCommanderOracleId: 'second',
        tags: ['combo'],
        notes: 'keep',
      }),
    };
    const state = deckReducer(
      base,
      DeckActions.updateDeckMeta({ id: 'deck-1', name: 'New', notes: undefined }),
    );
    expect(state.decks[0]).toEqual({ ...base.decks[0], name: 'New' });
    expect(state.activeDeck).toEqual({ ...base.activeDeck!, name: 'New' });
  });

  it('applies an explicit null in a meta patch as a clear', () => {
    const base: DeckState = {
      ...initialState(),
      decks: [makeDeckDto({ id: 'deck-1', coverUri: 'cover.jpg' })],
      activeDeck: makeDeckDetail({ id: 'deck-1', coverUri: 'cover.jpg', tags: ['combo'] }),
    };
    const state = deckReducer(base, DeckActions.updateDeckMeta({ id: 'deck-1', coverUri: null }));
    expect(state.decks[0].coverUri).toBeNull();
    expect(state.activeDeck!.coverUri).toBeNull();
    expect(state.activeDeck!.tags).toEqual(['combo']);
    expect('tags' in state.decks[0]).toBeFalse();
  });

  it('removes a deck on deleteDeckSuccess and stores error on deleteDeckFailure', () => {
    const base: DeckState = { ...initialState(), decks: [makeDeckDto({ id: 'deck-1' })] };
    expect(deckReducer(base, DeckActions.deleteDeckSuccess({ id: 'deck-1' })).decks).toHaveSize(0);
    expect(
      deckReducer(base, DeckActions.deleteDeckFailure({ id: 'deck-1', error: 'nope' })).error,
    ).toBe('nope');
  });

  // The tile stays on screen, pending, until the server answers (MtgEngine#27).
  it('marks a deck pending while its delete is in flight, and clears it either way', () => {
    const base: DeckState = {
      ...initialState(),
      decks: [makeDeckDto({ id: 'deck-1' }), makeDeckDto({ id: 'deck-2' })],
    };
    let state = deckReducer(base, DeckActions.deleteDeck({ id: 'deck-1', name: 'One' }));
    state = deckReducer(state, DeckActions.deleteDeck({ id: 'deck-2', name: 'Two' }));
    expect(state.deletingIds).toEqual(['deck-1', 'deck-2']);
    expect(state.decks.map((d) => d.id)).toEqual(['deck-1', 'deck-2']);
    state = deckReducer(state, DeckActions.deleteDeckSuccess({ id: 'deck-1' }));
    expect(state.deletingIds).toEqual(['deck-2']);
    expect(state.decks.map((d) => d.id)).toEqual(['deck-2']);
    state = deckReducer(state, DeckActions.deleteDeckFailure({ id: 'deck-2', error: 'x' }));
    expect(state.deletingIds).toEqual([]);
    expect(state.decks.map((d) => d.id)).toEqual(['deck-2']);
  });

  it('marks only the published deck as published, so its delete warning is current', () => {
    const base: DeckState = {
      ...initialState(),
      decks: [makeDeckDto({ id: 'deck-1' }), makeDeckDto({ id: 'deck-2' })],
    };
    const post = {
      id: 'post-1',
      deckId: 'deck-2',
      authorUsername: 'player1',
      deckName: 'My Deck',
      deckCoverUri: null,
      deckFormat: 'commander',
      description: null,
      colorIdentity: [],
      cardCount: 0,
      commentCount: 0,
      publishedAt: '2024-01-01T00:00:00Z',
    };
    const decks = deckReducer(base, ForumActions.publishDeckSuccess({ post })).decks;
    expect(decks.map((d) => [d.id, d.isPublished])).toEqual([
      ['deck-1', false],
      ['deck-2', true],
    ]);
  });

  it('stores error on card mutation failures', () => {
    expect(
      deckReducer(initialState(), DeckActions.addCardFailure({ deckId: 'deck-1', error: 'a' }))
        .error,
    ).toBe('a');
    expect(
      deckReducer(initialState(), DeckActions.updateCardFailure({ deckId: 'deck-1', error: 'b' }))
        .error,
    ).toBe('b');
    expect(
      deckReducer(initialState(), DeckActions.removeCardFailure({ deckId: 'deck-1', error: 'c' }))
        .error,
    ).toBe('c');
  });
});

describe('deck delayed mutation isolation', () => {
  it('ignores an add response from a previously viewed destination', () => {
    const state: DeckState = { ...initialState(), activeDeck: makeDeckDetail() };
    const next = deckReducer(
      state,
      DeckActions.addCardSuccess({ deckId: 'another', card: makeDeckCard() }),
    );
    expect(next).toBe(state);
  });
});

describe('list metadata reconciliation', () => {
  const base = {
    ...initialState(),
    decks: [makeDeckDto({ format: 'modern', brokenRuleCount: 0 })],
    activeDeck: makeDeckDetail({
      format: 'modern',
      legality: { isLegal: true, cardCount: 60, issues: [], cards: [] },
    }),
  };
  const change = DeckActions.updateDeckMeta({ id: 'deck-1', format: 'commander' });
  it('clears a verdict only on a format change and rolls back a rejected edit', () => {
    const next = deckReducer(base, change);
    expect(next.decks[0].brokenRuleCount).toBeNull();
    expect(next.decks[0].format).toBe('commander');
    const restored = deckReducer(next, DeckActions.updateDeckMetaFailure({ error: 'Failed' }));
    expect(restored.decks).toEqual(base.decks);
    expect(restored.activeDeck?.format).toBe('modern');
    expect(restored.activeDeck?.legalityCheck).toBeUndefined();
    expect(restored.activeDeck?.legality).toEqual(base.activeDeck.legality);
    expect(
      deckReducer(base, DeckActions.updateDeckMeta({ id: 'deck-1', format: 'modern' })).decks[0]
        .brokenRuleCount,
    ).toBe(0);
  });
  it('keeps a queued rename when the format fails, then restores the saved name on failure', () => {
    const next = deckReducer(
      deckReducer(base, change),
      DeckActions.updateDeckMeta({ id: 'deck-1', name: 'Next' }),
    );
    const failed = DeckActions.updateDeckMetaFailure({ error: 'Failed' });
    const first = deckReducer(next, failed);
    expect(first.decks[0]).toEqual({ ...base.decks[0], name: 'Next' });
    expect(deckReducer(first, failed).decks).toEqual(base.decks);
  });
  it('counts each deck and card issue and uses the saved edit time', () => {
    const card = { oracleId: 'a', copies: 2, name: 'Example', outsideColors: [] };
    const deck = makeDeckDetail({
      updatedAt: '2025-09-01',
      legality: {
        isLegal: false,
        cardCount: 3,
        issues: ['DeckSize', 'NoCommander'],
        cards: [
          { ...card, issues: ['Banned', 'TooManyCopies'] },
          { ...card, oracleId: 'b', issues: ['NotLegal'] },
        ],
      },
    });
    const saved = deckReducer(
      deckReducer(base, change),
      DeckActions.updateDeckMetaSuccess({ deck }),
    );
    expect(saved.decks[0]).toEqual(
      jasmine.objectContaining({
        updatedAt: deck.updatedAt,
        brokenRuleCount: 5,
        format: 'commander',
      }),
    );
    const none = deckReducer(
      saved,
      DeckActions.updateDeckMetaSuccess({ deck: makeDeckDetail({ format: null, legality: null }) }),
    );
    expect(none.decks[0].brokenRuleCount).toBeNull();
    const legal = deckReducer(
      none,
      DeckActions.updateDeckMetaSuccess({
        deck: makeDeckDetail({
          legality: { isLegal: true, cardCount: 100, issues: [], cards: [] },
        }),
      }),
    );
    expect(legal.decks[0].brokenRuleCount).toBe(0);
  });
});

describe('Build pending copies', () => {
  const card = makeDeckCard({ board: 'side', quantity: 1, quantityEtched: 0 });
  const deckId = 'deck-1';
  const start = { ...initialState(), activeDeck: makeDeckDetail() };
  const press = (s: DeckState, delta: 1 | -1 = 1, row = card) =>
    deckReducer(s, DeckActions.buildStep({ deckId, delta, row }));
  const settle = (s: DeckState, saved: CollectionCardDto | null, error?: string) =>
    deckReducer(s, DeckActions.buildSettled({ deckId, card: saved, error }));
  const cards = (s: DeckState) => selectActiveDeck.projector(s)!.cards;
  it('keeps other rows intact while projecting and confirming a count change', () => {
    const neighbor = { ...card, id: 'another', oracleId: 'other', scryfallId: 'other-print' };
    const before = { ...start, activeDeck: makeDeckDetail({ cards: [neighbor, card] }) };
    const pending = press(before);
    expect(cards(pending)).toEqual([neighbor, { ...card, quantity: 2 }]);
    expect(cards(settle(pending, { ...card, quantity: 3 }))).toEqual([
      neighbor,
      { ...card, quantity: 3 },
    ]);
  });

  for (const finish of ['quantityFoil', 'quantityEtched'] as const)
    it(`adds only a board press’s ${finish} difference under a waiting Build minus`, () => {
      const held = { ...card, quantity: 0, quantityFoil: 0, quantityEtched: 0, [finish]: 3 };
      const before = { ...start, activeDeck: makeDeckDetail({ cards: [held] }) };
      const waiting = press(before, -1, held);
      const pressed = deckReducer(
        waiting,
        DeckActions.updateCard({
          deckId,
          cardId: held.id,
          request: { quantity: 0, quantityFoil: 0, quantityEtched: 0, [finish]: 3 },
        }),
      );
      expect(cards(pressed)).toEqual([{ ...held, [finish]: 3 }]);
      expect(pressed.activeDeck!.cards).toEqual([{ ...held, [finish]: 4 }]);
    });

  it('drops only the failed deck’s presses and leaves other decks ready to settle', () => {
    const other = DeckActions.buildStep({ deckId: 'other', row: card, delta: 1 });
    const pending = press(deckReducer(press(start), other));
    const failed = deckReducer(
      pending,
      DeckActions.buildRecoveryFailed({ deckId, error: 'Offline' }),
    );
    expect(failed.buildSteps).toEqual([other]);
    expect(cards(failed)).toEqual([]);
  });

  it('leaves an untouched deck alone when an Undo reload fails before the first step', () => {
    const failed = deckReducer(
      { ...start, activeDeck: makeDeckDetail({ cards: [card] }) },
      DeckActions.buildRecoveryFailed({ deckId, error: 'Offline' }),
    );
    expect(cards(failed)).toEqual([card]);
  });

  it('projects three immediate presses, replacing only the failed delta after earlier replies', () => {
    let s = press(press(press(start)));
    expect(cards(s)).toEqual([{ ...card, quantity: 3 }]);
    s = settle(s, { ...card, id: 'server' });
    expect(cards(s)).toEqual([{ ...card, id: 'server', quantity: 3 }]);
    s = settle(s, null, 'offline');
    expect(cards(s)).toEqual([{ ...card, id: 'server', quantity: 2 }]);
    s = settle(s, { ...card, id: 'server', quantity: 2 });
    expect(cards(s)).toEqual(s.activeDeck!.cards);
  });
  it('removes the last etched copy only from Side and restores it on failure', () => {
    const etched = { ...card, quantity: 0, quantityEtched: 1 };
    const main = { ...card, board: 'main', id: 'm' };
    const s = press(
      { ...start, activeDeck: makeDeckDetail({ cards: [main, etched] }) },
      -1,
      etched,
    );
    expect(cards(s)).toEqual([main]);
    expect(cards(settle(s, null, 'offline'))).toEqual([main, etched]);
  });
  it('rebases a queued minus on the returned id and foil count', () => {
    const foil = { ...card, quantity: 0, quantityFoil: 2 };
    const s = press({ ...start, activeDeck: makeDeckDetail({ cards: [foil] }) }, -1, foil);
    expect(cards(s)).toEqual([{ ...foil, quantityFoil: 1 }]);
    expect(cards(settle(s, { ...foil, quantityFoil: 1 }))).toEqual([{ ...foil, quantityFoil: 1 }]);
  });
  it('follows a row by id first, then by oracle, printing, board and language together', () => {
    const wanted = { ...card, id: 'saved', board: undefined, language: undefined };
    const others = [
      { ...wanted, id: 'oracle', oracleId: 'other' },
      { ...wanted, id: 'board', board: 'maybe' },
      { ...wanted, id: 'printing', scryfallId: 'other' },
      { ...wanted, id: 'language', language: 'fr' },
    ];
    const pending = { ...wanted, id: 'pending', board: 'main', language: 'en' };
    expect(buildTarget([...others, wanted], pending)).toBe(wanted);
    const spelled = { ...wanted, board: 'main', language: 'en' };
    expect(buildTarget([...others, spelled], { ...wanted, id: 'pending' })).toBe(spelled);
    expect(buildTarget(others, pending)).toBeUndefined();
    const byId = { ...wanted, scryfallId: 'reprinted' };
    expect(buildTarget([wanted, { ...byId, id: 'pending' }], pending)!.id).toBe('pending');
  });

  it('adds to the plain count and takes it first', () => {
    const mixed = { ...card, quantity: 0, quantityFoil: 1 };
    expect(changeCopy(mixed, 1)).toEqual({ ...mixed, quantity: 1 });
    const plain = { ...mixed, quantity: 2 };
    expect(changeCopy(plain, -1)).toEqual({ ...plain, quantity: 1 });
  });

  it('shows a new card at once, ignores a minus on an absent one and other decks', () => {
    const empty = { ...initialState(), activeDeck: makeDeckDetail({ cards: [] }) };
    expect(cards(press(empty)).map((c) => c.quantity)).toEqual([1]);
    expect(cards(press(empty, -1))).toEqual([]);
    const other = deckReducer(
      empty,
      DeckActions.buildStep({ deckId: 'other', delta: 1, row: card }),
    );
    expect(withBuildSteps(other)!.cards).toEqual([]);
  });

  it('ignores a reply that is not the head of the queue, and settles with no deck open', () => {
    expect(settle(start, card)).toBe(start);
    const queued = press(start);
    const foreign = deckReducer(
      queued,
      DeckActions.buildSettled({ deckId: 'other', card, error: undefined }),
    );
    expect(foreign).toBe(queued);
    const closed = settle({ ...queued, activeDeck: null }, card);
    expect(closed.buildSteps).toEqual([]);
    expect(closed.activeDeck).toBeNull();
  });
});
