import { createReducer, on } from '@ngrx/store';
import {
  CollectionCardDto,
  CollectionDto,
  CollectionDetailDto,
  CollectionSummary,
} from '../../models/card.models';
import { collectionValuation } from '../../models/collection-valuation';
import { FinishCounts, finishTotal } from '../../models/card-finishes';
import { CollectionActions, CollectionReadFailure } from './collection.actions';

const countsOf = ({ quantity, quantityFoil, quantityEtched }: CollectionCardDto): FinishCounts => ({
  quantity,
  quantityFoil,
  quantityEtched,
});

export interface CollectionState {
  collections: CollectionDto[];
  activeCollection:
    | (CollectionDetailDto & {
        /** Lets the view transfer selection before it prunes rows that left the page. */
        fold?: { removedIds: string[]; survivorId: string; local: boolean; stale: boolean };
      })
    | null;
  /**
   * One flag and one error per load. The detail page fires both loads at once, and a single
   * shared pair let whichever finished first settle the other: the list's success cleared
   * the detail's error and the page went blank instead of saying it had not loaded.
   */
  listLoading: boolean;
  listError: CollectionReadFailure | null;
  detailLoading: boolean;
  /** Carries the id so a failure for one collection is never shown on another. */
  detailError: (CollectionReadFailure & { id: string }) | null;
  /** Why the server refused this collection's last query, shown in its filter bar. */
  queryNotice: { id: string; message: string } | null;
  /** In-flight optimistic card updates, counted per card id. See updateCardSuccess. */
  pendingCardUpdates?: Record<string, number>;
  /** Card writes outlive the open page. Count queued requests too, on both sides of a transfer. */
  pendingWrites?: Record<string, number>;
  /** Starts since login, including writes that finished while a page was loading. */
  writeNumbers?: Record<string, number>;
  /**
   * The counts the server last confirmed for a card with updates in flight: what a failed
   * update rolls back to once none is left (MtgEngine#444), so a "+" the server never took
   * does not stay on the tile.
   */
  confirmedCounts?: Record<string, FinishCounts>;
  /** Collections whose delete is in flight: their tiles are marked pending and cannot be opened. */
  deletingIds?: string[];
}

/**
 * The active collection after a card change: its new page rows and, when the answer carried
 * them, the collection's new totals (MtgEngine#115). `rowsAdded` moves the page's matching
 * count by the rows that joined or left this page. Without totals (an API that predates them)
 * the page data is left alone and the effects refetch it.
 */
function changed(
  active: NonNullable<CollectionState['activeCollection']>,
  cards: CollectionCardDto[],
  summary: CollectionSummary | null | undefined,
  rowsAdded = 0,
): NonNullable<CollectionState['activeCollection']> {
  if (!active.pageData || !summary) return { ...active, cards };
  const pageData = {
    ...active.pageData,
    total: active.pageData.total + rowsAdded,
    totalRows: summary.totalRows,
    valuation: summary.valuation,
    insights: summary.insights,
    setOptions: summary.setOptions,
  };
  const next = { ...active, cards, pageData };
  if (active.fold?.stale) next.fold = { ...active.fold, stale: false };
  return next;
}

/** Every copy a row holds, as the list's `cardCount` sums them. */
const copies = (row: CollectionCardDto | null): number => (row ? finishTotal(row) : 0);

/** The list after `moved` copies went from one collection's `cardCount` to another's. */
const transfer = (
  collections: CollectionDto[],
  from: string,
  to: string,
  moved: number,
): CollectionDto[] =>
  collections.map((c) =>
    c.id === from
      ? { ...c, cardCount: c.cardCount - moved }
      : c.id === to
        ? { ...c, cardCount: c.cardCount + moved }
        : c,
  );

/** How many of `ids` are rows on the page being shown. */
const onPage = (cards: CollectionCardDto[], ids: string[]): number =>
  cards.filter((c) => ids.includes(c.id)).length;

const initialState: CollectionState = {
  collections: [],
  activeCollection: null,
  listLoading: false,
  listError: null,
  detailLoading: false,
  detailError: null,
  queryNotice: null,
  pendingCardUpdates: {},
  confirmedCounts: {},
  deletingIds: [],
};

function countWrites(state: CollectionState, delta: 1 | -1, ...ids: string[]): CollectionState {
  const starting = delta === 1;
  if (!starting && !ids.some((id) => state.pendingWrites?.[id])) return state;
  const pending = { ...state.pendingWrites };
  const numbers = starting ? { ...state.writeNumbers } : undefined;
  for (const id of ids) {
    if (numbers) numbers[id] = (numbers[id] ?? 0) + 1;
    const count = (pending[id] ?? 0) + delta;
    if (count > 0) pending[id] = count;
    else delete pending[id];
  }
  return { ...state, pendingWrites: pending, writeNumbers: numbers ?? state.writeNumbers };
}

/** Use the last confirmed quantities: the edit, and later queued edits, are already on screen. */
function applyFold(
  state: CollectionState,
  active: CollectionDetailDto,
  updated: CollectionCardDto[],
  // mutation-gate equivalent `["Stryker was here"]`: the caller only applies a fold for a nonempty removedIds array.
  { card, removedIds = [], reload }: ReturnType<typeof CollectionActions.updateCardSuccess>,
): Pick<CollectionState, 'activeCollection' | 'collections'> {
  const removed = new Set(removedIds);
  const cards = updated.filter((c) => !removed.has(c.id));
  const before = active.cards.filter((c) => c.id === card.id || removed.has(c.id));
  // An unseen row has unknown copies and prices. Leave the totals for the page read.
  // A later page must supply the next row to fill the gap. Check before subtracting removals.
  const data = active.pageData;
  const local =
    !reload &&
    before.length === removed.size + 1 &&
    !!data &&
    data.page * data.pageSize >= data.total;
  const fold = { survivorId: card.id, removedIds, local, stale: local };
  const activeCollection = { ...active, cards, fold };
  // mutation-gate equivalent `!local`: local already requires page data, so the second check only narrows its type.
  if (!local || !active.pageData) return { activeCollection, collections: state.collections };

  const previous = collectionValuation(
    before.map((c) => ({ ...c, ...state.confirmedCounts?.[c.id] })),
  );
  const next = collectionValuation([card]);
  const delta = next.copies - previous.copies;
  const { valuation, totalRows, total, matchingCopies } = active.pageData;
  const copies = valuation.copies + delta;
  activeCollection.pageData = {
    ...active.pageData,
    total: total - removed.size,
    totalRows: totalRows - removed.size,
    matchingCopies: matchingCopies === undefined ? copies : matchingCopies + delta,
    valuation: {
      copies,
      priced: valuation.priced + next.priced - previous.priced,
      value: Math.round((valuation.value + next.value - previous.value) * 100) / 100,
    },
  };
  // Only the complete collection can prove the last printing from a set disappeared.
  if (totalRows === active.cards.length && active.pageData.setOptions) {
    const sets = new Set(cards.map((c) => c.cardDetails?.setCode?.toLowerCase()));
    activeCollection.pageData.setOptions = active.pageData.setOptions.filter(
      (option) => option.value === '__all' || sets.has(option.value.toLowerCase()),
    );
  }
  const collections = state.collections.map((c) =>
    c.id === active.id ? { ...c, cardCount: copies } : c,
  );
  return { activeCollection, collections };
}

export const collectionReducer = createReducer(
  initialState,

  // Count independently of the active page and its per-card rollback state.
  on(CollectionActions.writeStarted, (state, { ids }) => countWrites(state, 1, ...ids)),
  on(CollectionActions.writeFinished, (state, { ids }) => countWrites(state, -1, ...ids)),
  on(
    CollectionActions.addCard,
    CollectionActions.updateCard,
    CollectionActions.removeCard,
    (state, { collectionId }) => countWrites(state, 1, collectionId),
  ),
  on(
    CollectionActions.addCardSuccess,
    CollectionActions.addCardFailure,
    CollectionActions.updateCardSuccess,
    CollectionActions.updateCardFailure,
    CollectionActions.removeCardSuccess,
    CollectionActions.removeCardFailure,
    (state, { collectionId }) => countWrites(state, -1, collectionId),
  ),
  on(CollectionActions.moveCard, (state, { collectionId, request }) =>
    countWrites(state, 1, collectionId, request.targetCollectionId),
  ),
  on(CollectionActions.moveCards, (state, { collectionId, targetCollectionId }) =>
    countWrites(state, 1, collectionId, targetCollectionId),
  ),
  on(
    CollectionActions.moveCardSuccess,
    CollectionActions.moveCardFailure,
    CollectionActions.moveCardsSuccess,
    CollectionActions.moveCardsFailure,
    (state, { collectionId, targetCollectionId }) =>
      countWrites(state, -1, collectionId, targetCollectionId),
  ),
  on(CollectionActions.mergeCollections, (state, { sourceCollectionId, targetCollectionId }) =>
    countWrites(state, 1, sourceCollectionId, targetCollectionId),
  ),
  on(CollectionActions.mergeCollectionsSuccess, (state, { sourceCollectionId, result }) =>
    countWrites(state, -1, sourceCollectionId, result.target.id),
  ),
  on(CollectionActions.mergeCollectionsFailure, (state, { sourceCollectionId, collectionId }) =>
    countWrites(state, -1, sourceCollectionId, collectionId),
  ),

  // Load all. A retry keeps the error until it settles, so the error panel stays where it
  // is and goes busy rather than flashing to the loading line and taking focus with it.
  on(CollectionActions.loadCollections, (state) => ({ ...state, listLoading: true })),
  on(CollectionActions.loadCollectionsSuccess, (state, { collections }) => ({
    ...state,
    listLoading: false,
    listError: null,
    collections,
  })),
  // Recorded only when nothing is on screen: a failed refresh over a loaded list is a toast,
  // and an error kept from it would say "didn't load" once the user deleted the last one.
  on(CollectionActions.loadCollectionsFailure, (state, { status, message }) => ({
    ...state,
    listLoading: false,
    listError: state.collections.length ? null : { status, ...(message && { message }) },
  })),

  // Load one. The error survives a retry of the same collection, for the same reason.
  on(CollectionActions.loadCollection, (state, { id }) => ({
    ...state,
    detailLoading: true,
    detailError: state.detailError?.id === id ? state.detailError : null,
    queryNotice: null,
    activeCollection: null,
  })),
  on(CollectionActions.leaveCollection, (state, { id }) =>
    state.activeCollection?.id === id ? { ...state, activeCollection: null } : state,
  ),
  on(CollectionActions.refreshInsightsSuccess, (state, { id, summary }) => {
    const active = state.activeCollection;
    if (active?.id !== id || !active.fold?.stale) return state;
    return { ...state, activeCollection: changed(active, active.cards, summary) };
  }),
  on(CollectionActions.loadCollectionSuccess, (state, { collection }) => ({
    ...state,
    detailLoading: false,
    detailError: null,
    queryNotice: null,
    activeCollection: collection,
    pendingCardUpdates: {},
    confirmedCounts: {},
  })),
  on(CollectionActions.loadCollectionFailure, (state, { id, status, message, kind }) => ({
    ...state,
    detailLoading: false,
    detailError: { id, status, ...(message && { message }), ...(kind && { kind }) },
  })),
  // A refused query leaves the last results on screen and says why in the filter bar.
  on(CollectionActions.refreshCollectionFailure, (state, { id, queryNotice }) => ({
    ...state,
    queryNotice: queryNotice ? { id, message: queryNotice } : null,
  })),

  // Create. Over a list that failed to load the new collection is not added: it would be the
  // only tile, as if it were all the user has (MtgEngine#218). The effects reload the list.
  on(CollectionActions.createCollectionSuccess, (state, { collection }) =>
    state.listError
      ? state
      : {
          ...state,
          collections: [
            ...state.collections,
            {
              id: collection.id,
              name: collection.name,
              description: collection.description,
              coverUri: collection.coverUri ?? null,
              cardCount: 0,
              createdAt: collection.createdAt,
              updatedAt: collection.updatedAt,
            },
          ],
        },
  ),

  // Delete
  on(CollectionActions.deleteCollection, (state, { id }) => ({
    ...state,
    deletingIds: [...(state.deletingIds ?? []), id],
  })),
  on(CollectionActions.deleteCollectionSuccess, (state, { id }) => ({
    ...state,
    collections: state.collections.filter((c) => c.id !== id),
    deletingIds: (state.deletingIds ?? []).filter((d) => d !== id),
  })),
  on(CollectionActions.deleteCollectionFailure, (state, { id }) => ({
    ...state,
    deletingIds: (state.deletingIds ?? []).filter((d) => d !== id),
  })),

  // Update meta
  on(CollectionActions.updateCollectionMetaSuccess, (state, { collection }) => ({
    ...state,
    collections: state.collections.map((c) =>
      c.id === collection.id
        ? {
            ...c,
            name: collection.name,
            description: collection.description,
            coverUri: collection.coverUri ?? null,
          }
        : c,
    ),
    activeCollection:
      state.activeCollection?.id === collection.id
        ? {
            ...state.activeCollection,
            name: collection.name,
            description: collection.description,
            coverUri: collection.coverUri ?? null,
          }
        : state.activeCollection,
  })),

  // Optimistic quantity write — see deck.reducer for the full rationale. Failures
  // resync via refreshCollection, and roll back first (updateCardFailure); a per-card
  // in-flight counter drives which success applies the server's authoritative quantity.
  on(CollectionActions.updateCard, (state, { collectionId, cardId, request }) => {
    if (state.activeCollection?.id !== collectionId) return state;
    const pending = { ...(state.pendingCardUpdates ?? {}) };
    const confirmed = { ...(state.confirmedCounts ?? {}) };
    const card = state.activeCollection.cards.find((c) => c.id === cardId);
    // The first update in flight starts from what the server holds; later ones stack on it.
    if (card && !pending[cardId]) confirmed[cardId] = countsOf(card);
    pending[cardId] = (pending[cardId] ?? 0) + 1;
    return {
      ...state,
      pendingCardUpdates: pending,
      confirmedCounts: confirmed,
      activeCollection: {
        ...state.activeCollection,
        cards: state.activeCollection.cards.map((c) =>
          c.id === cardId
            ? {
                ...c,
                quantity: request.quantity,
                quantityFoil: request.quantityFoil,
                quantityEtched: request.quantityEtched ?? c.quantityEtched,
              }
            : c,
        ),
      },
    };
  }),

  // The row leaves the page at once, and the page's matching count with it; the answer
  // brings the collection's totals (removeCardSuccess).
  on(CollectionActions.removeCard, (state, { collectionId, cardId }) => {
    const active = state.activeCollection;
    if (active?.id !== collectionId) return state;
    const cards = active.cards.filter((c) => c.id !== cardId);
    const pageData = active.pageData;
    return {
      ...state,
      activeCollection: {
        ...active,
        cards,
        pageData: pageData && {
          ...pageData,
          total: pageData.total - onPage(active.cards, [cardId]),
        },
      },
    };
  }),

  // Move — applied on success rather than optimistically: the server decides whether the
  // row emptied and left, or kept a remainder, and guessing wrong shows a phantom count.
  // The list's card counts move by the copies that left the row, so the move dialog's
  // destinations stay right without re-reading the list (MtgEngine#115).
  on(
    CollectionActions.moveCardSuccess,
    (state, { collectionId, cardId, result, targetCollectionId }) => {
      const active = state.activeCollection;
      if (active?.id !== collectionId) return state;
      const cards = result.sourceRemainder
        ? active.cards.map((c) => (c.id === cardId ? result.sourceRemainder! : c))
        : active.cards.filter((c) => c.id !== cardId);
      const left = result.sourceRemainder ? 0 : onPage(active.cards, [cardId]);
      const before = active.cards.find((c) => c.id === cardId);
      const moved = before ? copies(before) - copies(result.sourceRemainder) : 0;
      return {
        ...state,
        collections: transfer(state.collections, collectionId, targetCollectionId, moved),
        activeCollection: changed(active, cards, result.summary, -left),
      };
    },
  ),

  // Bulk move — the server reports exactly which rows left, so drop those, and how many
  // copies went, so the list's counts follow them as after a single move (MtgEngine#339).
  on(CollectionActions.moveCardsSuccess, (state, { collectionId, result, targetCollectionId }) => {
    const active = state.activeCollection;
    if (active?.id !== collectionId) return state;
    const removed = new Set(result.removedCardIds);
    const cards = active.cards.filter((c) => !removed.has(c.id));
    return {
      ...state,
      collections: transfer(
        state.collections,
        collectionId,
        targetCollectionId,
        result.copiesTransferred,
      ),
      activeCollection: changed(active, cards, result.summary, cards.length - active.cards.length),
    };
  }),

  // Merge — the server returns the merged target, so adopt it wholesale when we are
  // looking at it, and drop the source from the list if it was deleted.
  on(CollectionActions.mergeCollectionsSuccess, (state, { sourceCollectionId, result }) => {
    const collections = result.sourceDeleted
      ? state.collections.filter((c) => c.id !== sourceCollectionId)
      : state.collections;
    const viewingSource = state.activeCollection?.id === sourceCollectionId;
    const activeCollection =
      state.activeCollection?.id === result.target.id
        ? state.activeCollection.pageData
          ? state.activeCollection
          : result.target
        : viewingSource && result.sourceDeleted
          ? null
          : viewingSource
            ? { ...state.activeCollection!, cards: [] }
            : state.activeCollection;
    return { ...state, collections, activeCollection };
  }),

  // Add card (upsert into activeCollection). A new row is appended to the page rather than
  // refetched into its sorted place: the user sees what they added at once, and one add stays
  // one request (MtgEngine#115). The next page, filter or sort change puts it in order.
  on(CollectionActions.addCardSuccess, (state, { collectionId, card, summary }) => {
    const active = state.activeCollection;
    if (active?.id !== collectionId) return state;
    const idx = active.cards.findIndex((c) => c.id === card.id);
    const cards =
      idx >= 0 ? active.cards.map((c, i) => (i === idx ? card : c)) : [...active.cards, card];
    return { ...state, activeCollection: changed(active, cards, summary, idx >= 0 ? 0 : 1) };
  }),

  // Update card — the last in-flight update applies the server's authoritative
  // quantity; earlier ones keep the optimistic value (see deck.reducer).
  // The totals follow the same rule: an earlier answer's totals are already out of date.
  on(CollectionActions.updateCardSuccess, (state, action) => {
    const { collectionId, card, summary } = action;
    const active = state.activeCollection;
    if (active?.id !== collectionId) return state;
    const pending = { ...(state.pendingCardUpdates ?? {}) };
    const confirmed = { ...(state.confirmedCounts ?? {}) };
    const removed = action.removedIds ?? [];
    for (const id of removed) {
      delete pending[id];
      delete confirmed[id];
    }
    // A write to a disappearing row does not settle another edit to the survivor.
    const editedId = action.cardId ?? card.id;
    const remaining = (pending[card.id] ?? 0) - (editedId === card.id ? 1 : 0);
    const authoritative = remaining <= 0;
    if (authoritative) {
      delete pending[card.id];
      delete confirmed[card.id];
    } else {
      pending[card.id] = remaining;
      // What the server now holds: a later update that fails goes back to this.
      confirmed[card.id] = countsOf(card);
    }
    const cards = active.cards.map((c) =>
      c.id !== card.id ? c : authoritative ? card : { ...card, ...countsOf(c) },
    );
    const restore = action.restore && !cards.some((c) => c.id === card.id);
    if (restore) cards.push(card);
    const result = { ...state, pendingCardUpdates: pending, confirmedCounts: confirmed };
    if (removed.length) return { ...result, ...applyFold(state, active, cards, action) };
    return {
      ...result,
      activeCollection: changed(active, cards, authoritative ? summary : null, restore ? 1 : 0),
    };
  }),

  // An update the server never took. Once none is left in flight the card goes back to the
  // counts the server last confirmed, so a "+" sent while it was unreachable does not leave
  // ×3 on the tile against its 2 (MtgEngine#444). The resync effect then reloads the page.
  on(CollectionActions.updateCardFailure, (state, { collectionId, cardId }) => {
    const active = state.activeCollection;
    // Nothing of this card's is in flight (the page reloaded since): nothing to roll back.
    if (active?.id !== collectionId || !state.pendingCardUpdates?.[cardId]) return state;
    const pending = { ...state.pendingCardUpdates };
    const confirmed = { ...(state.confirmedCounts ?? {}) };
    const remaining = pending[cardId] - 1;
    if (remaining > 0) {
      pending[cardId] = remaining;
      return { ...state, pendingCardUpdates: pending };
    }
    const counts = confirmed[cardId];
    delete pending[cardId];
    delete confirmed[cardId];
    return {
      ...state,
      pendingCardUpdates: pending,
      confirmedCounts: confirmed,
      activeCollection: counts
        ? { ...active, cards: active.cards.map((c) => (c.id === cardId ? { ...c, ...counts } : c)) }
        : active,
    };
  }),

  // Remove card. The optimistic remove usually took the row off the page already.
  on(CollectionActions.removeCardSuccess, (state, { collectionId, cardId, summary }) => {
    const active = state.activeCollection;
    if (active?.id !== collectionId) return state;
    const cards = active.cards.filter((c) => c.id !== cardId);
    return {
      ...state,
      pendingCardUpdates: Object.fromEntries(
        Object.entries(state.pendingCardUpdates ?? {}).filter(([id]) => id !== cardId),
      ),
      confirmedCounts: Object.fromEntries(
        Object.entries(state.confirmedCounts ?? {}).filter(([id]) => id !== cardId),
      ),
      activeCollection: changed(active, cards, summary, -onPage(active.cards, [cardId])),
    };
  }),

  // Bulk edit — tag, untag and condition answer with the rows; remove with the ids that left.
  on(CollectionActions.bulkEditSuccess, (state, { collectionId, result }) => {
    const active = state.activeCollection;
    if (active?.id !== collectionId) return state;
    const rows = new Map(result.rows.map((row) => [row.id, row]));
    const cards = active.cards
      .filter((c) => !result.removedIds.includes(c.id))
      .map((c) => rows.get(c.id) ?? c);
    return {
      ...state,
      activeCollection: changed(active, cards, result.summary, cards.length - active.cards.length),
    };
  }),
);
