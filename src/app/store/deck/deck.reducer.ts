import { CollectionCardDto } from '../../models/card.models';
import { finishQuantity, withFinishQuantity, finishTotal } from '../../models/card-finishes';
import { createReducer, on } from '@ngrx/store';
import { DeckDto, DeckDetailDto } from '../../services/deck-api.service';
import { DeckActions } from './deck.actions';
import { ForumActions } from '../forum/forum.actions';
import { LoadFailure, saysMore } from '../../utils/http-error.utils';
import { changesVerdict, unjudged } from './deck-check';

type MetaEdit = Omit<ReturnType<typeof DeckActions.updateDeckMeta>, 'type'>;

interface PendingMeta {
  edit: MetaEdit;
  summary?: Partial<DeckDto>;
  detail?: Partial<DeckDetailDto>;
  /** A card changed while this save was out, so no verdict from before or with it stands. */
  cardsChanged?: boolean;
}

export interface DeckState {
  /** Row immediately before the optimistic update, read by the effect on dispatch. */
  beforeEdit?: CollectionCardDto;
  /** Matches the serial metadata writes in DeckEffects. */
  pendingMeta?: PendingMeta[];
  decks: DeckDto[];
  buildSteps?: BuildStep[];
  activeDeck: DeckDetailDto | null;
  loading: boolean;
  error: string | null;
  /** In-flight optimistic card updates, counted per card id. See updateCardSuccess. */
  pendingCardUpdates?: Record<string, number>;
  /** Decks whose delete is in flight: their tiles are marked pending and cannot be opened. */
  deletingIds?: string[];
  /** The list did not load and none is on screen: not the same as having no decks. */
  listLoadFailed?: boolean;
  listFailure?: LoadFailure;
  /** The deck that did not load, so its page says so instead of "Loading…" for ever. */
  failedDeck?: { id: string; status: number; failure?: LoadFailure } | null;
}

/** The fields a patch actually sets: undefined means "not sent", never "clear". */
function definedOnly<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

function verdict({ legality }: DeckDetailDto) {
  return {
    brokenRuleCount: legality
      ? legality.cards.reduce((n, c) => n + c.issues.length, legality.issues.length)
      : null,
    legalityComplete: legality?.isComplete,
  };
}

// Remember only edited fields: never roll back cards, folder moves or other list data.
function previous<T extends object>(row: T | undefined, changes: Partial<T>) {
  if (!row) return undefined;
  const before: Partial<T> = {};
  for (const key of Object.keys(changes) as (keyof T)[]) before[key] = row[key];
  return before;
}

function optimisticMeta(state: DeckState, edit: MetaEdit): DeckState {
  const { id, ...patch } = edit;
  const changes = definedOnly(patch);
  // The list rows carry no tags or notes.
  const { name, coverUri, format, commanderOracleId, secondaryCommanderOracleId } = changes;
  const summary = definedOnly({
    name,
    coverUri,
    format,
    commanderOracleId,
    secondaryCommanderOracleId,
  });
  const row = state.decks.find((d) => d.id === id);
  const update =
    format !== undefined && format !== row?.format
      ? { ...summary, brokenRuleCount: null, legalityChecking: !!format }
      : summary;
  const open = state.activeDeck?.id === id ? state.activeDeck : undefined;
  const detail = open ? { ...changes, ...staleVerdict(open, changes) } : changes;
  const undo = { edit, summary: previous(row, update), detail: previous(open, detail) };
  return {
    ...patchMeta(state, id, update, detail),
    pendingMeta: [...(state.pendingMeta ?? []), undo],
  };
}

/** What an edit takes off the open deck: the verdict it makes out of date (#844, #1024). */
function staleVerdict(open: DeckDetailDto, changes: Partial<MetaEdit>): Partial<DeckDetailDto> {
  const { format, commanderOracleId, secondaryCommanderOracleId } = changes;
  if (format !== undefined && format !== open.format) {
    // Not even the size bounds carry over to another format.
    return {
      legality: null,
      legalityCheck: format ? 'pending' : undefined,
      legalityError: undefined,
    };
  }
  const moved = (next: string | null | undefined, now: string | null | undefined) =>
    next !== undefined && next !== (now ?? null);
  return open.format &&
    (moved(commanderOracleId, open.commanderOracleId) ||
      moved(secondaryCommanderOracleId, open.secondaryCommanderOracleId))
    ? unjudged(open)
    : {};
}

/** A card write is still out, so an answer now would be about a deck that is not on screen. */
function writing(state: DeckState, deckId: string): boolean {
  return (
    Object.keys(state.pendingCardUpdates ?? {}).length > 0 ||
    !!state.buildSteps?.some((step) => step.deckId === deckId)
  );
}

/** The open deck's cards changed: its verdict is asked for again. */
function awaitCheck(state: DeckState, deckId: string): DeckState {
  const deck = state.activeDeck;
  if (deck?.id !== deckId) return state;
  // Marked with no format on screen too: a save that fails can bring the old one back.
  const marked = state.pendingMeta?.length
    ? {
        ...state,
        pendingMeta: state.pendingMeta.map((item) => ({ ...item, cardsChanged: true })),
      }
    : state;
  return deck.format ? { ...marked, activeDeck: { ...deck, ...unjudged(deck) } } : marked;
}

function failCheck(
  state: DeckState,
  deckId: string,
  error: string,
  legalityKind?: 'sign-in',
): DeckState {
  const deck = state.activeDeck;
  if (deck?.id !== deckId || !deck.format) return state;
  return {
    ...state,
    activeDeck: { ...deck, ...unjudged(deck, 'failed', error), legalityKind },
  };
}

const signInKind = (status: number) => (status === 401 ? ('sign-in' as const) : undefined);

/** Why a read did not load, where its words say more than the panel's own advice. */
function readFailure(status: number | undefined, message: string): LoadFailure | undefined {
  if (status === 401) return { kind: 'sign-in', message };
  if (saysMore(status)) return { kind: status === 0 ? 'offline' : 'server', message };
  return undefined;
}

/** An answer counts only for the deck as it is on screen, with nothing still being saved. */
function answers(state: DeckState, deckId: string): boolean {
  return (
    state.activeDeck?.id === deckId &&
    !writing(state, deckId) &&
    !state.pendingMeta?.some((item) => item.edit.id === deckId && changesVerdict(item.edit))
  );
}

/** A patched row. A check mark that is over leaves no key behind. */
function patched<T extends object>(row: T, changes?: Partial<T>): T {
  const next = { ...row, ...changes } as Record<string, unknown>;
  for (const key of ['legalityChecking', 'legalityCheck', 'legalityError']) {
    if (!next[key]) delete next[key];
  }
  return next as T;
}

function patchMeta(
  state: DeckState,
  id: string,
  summary?: Partial<DeckDto>,
  detail?: Partial<DeckDetailDto>,
): DeckState {
  return {
    ...state,
    decks: state.decks.map((d) => (d.id === id ? patched(d, summary) : d)),
    activeDeck: state.activeDeck?.id === id ? patched(state.activeDeck, detail) : state.activeDeck,
  };
}

// Rebase later optimistic edits on the server answer or the pre-edit values on failure.
function settleMeta(state: DeckState, deck?: DeckDetailDto): DeckState {
  const queue = state.pendingMeta ?? [];
  let settled: DeckState = { ...state, pendingMeta: [] };
  for (const item of queue.slice().reverse()) {
    settled = patchMeta(settled, item.edit.id, item.summary, item.detail);
  }
  if (deck) {
    const fields = {
      name: deck.name,
      coverUri: deck.coverUri,
      format: deck.format,
      updatedAt: deck.updatedAt,
      commanderOracleId: deck.commanderOracleId,
      secondaryCommanderOracleId: deck.secondaryCommanderOracleId ?? null,
    };
    settled = patchMeta(
      settled,
      deck.id,
      { ...fields, ...verdict(deck), legalityChecking: false },
      {
        ...fields,
        tags: deck.tags,
        notes: deck.notes,
        legality: deck.legality ?? null,
        legalityCheck: undefined,
        legalityError: undefined,
      },
    );
  }
  settled = queue.slice(1).reduce((next, item) => optimisticMeta(next, item.edit), settled);
  const head = queue[0];
  if (!head) return settled;
  const id = head.edit.id;
  return head.cardsChanged || (deck && writing(settled, id)) ? awaitCheck(settled, id) : settled;
}

type BuildStep = ReturnType<typeof DeckActions.buildStep>;

/** A first press has no server id. Further presses follow the same printing after it lands. */
export function buildTarget(cards: CollectionCardDto[], row: CollectionCardDto) {
  return (
    cards.find((c) => c.id === row.id) ??
    cards.find(
      (c) =>
        c.oracleId === row.oracleId &&
        (c.board ?? 'main') === (row.board ?? 'main') &&
        c.scryfallId === row.scryfallId &&
        (c.language ?? 'en') === (row.language ?? 'en'),
    )
  );
}

/** The counts that add one copy of `finish`. A step without a finish adds a regular copy. */
export function oneCopy(finish?: BuildStep['finish']) {
  return {
    quantity: !finish || finish === 'nonfoil' ? 1 : 0,
    ...(finish === 'foil' ? { quantityFoil: 1 } : {}),
    ...(finish === 'etched' ? { quantityEtched: 1 } : {}),
  };
}

export function changeCopy(row: CollectionCardDto, delta: 1 | -1, finish?: BuildStep['finish']) {
  // A modal press names the finish. Never borrow from another finish after a failed add.
  if (finish)
    return withFinishQuantity(row, finish, Math.max(0, finishQuantity(row, finish) + delta));
  if (delta === 1 || row.quantity) return { ...row, quantity: row.quantity + delta };
  if (row.quantityFoil) return { ...row, quantityFoil: row.quantityFoil - 1 };
  return { ...row, quantityEtched: (row.quantityEtched ?? 0) - 1 };
}

function replaceRow(
  cards: CollectionCardDto[],
  current: CollectionCardDto | undefined,
  next: CollectionCardDto | null,
) {
  if (!next) return cards.filter((c) => c !== current);
  return current ? cards.map((c) => (c === current ? next : c)) : [...cards, next];
}

/** Build names a card the server is still adding `pending-…`. That is never a row id to write. */
export const isPending = (id: string) => id.startsWith('pending-');

/** A board press is worked from the row on screen, Build presses still waiting included. */
function boardPress(state: DeckState, cardId: string) {
  const pending = { ...(state.pendingCardUpdates ?? {}) };
  // The server answers for a card still being added under its own id, so none is counted here.
  if (!isPending(cardId)) pending[cardId] = (pending[cardId] ?? 0) + 1;
  return {
    pendingCardUpdates: pending,
    beforeEdit: withBuildSteps(state)!.cards.find((c) => c.id === cardId),
  };
}

/** The confirmed deck stays intact under a queue of presses. A rejection simply drops one. */
export function withBuildSteps(state: DeckState) {
  const deck = state.activeDeck;
  if (!deck || !state.buildSteps?.length) return deck;
  let cards = deck.cards;
  for (const { deckId, row, delta, finish } of state.buildSteps) {
    if (deckId !== deck.id) continue;
    const current = buildTarget(cards, row);
    // mutation-gate equivalent `delta <= 0`: Build steps come only from row and preview buttons that send 1 or -1.
    if (!current && delta < 0) continue;
    const next = changeCopy(
      current ?? { ...row, quantity: 0, quantityFoil: 0, quantityEtched: 0 },
      delta,
      finish,
    );
    cards = replaceRow(cards, current, finishTotal(next) ? next : null);
  }
  return { ...deck, cards };
}

const initialState: DeckState = {
  decks: [],
  activeDeck: null,
  loading: false,
  error: null,
  pendingCardUpdates: {},
  deletingIds: [],
  listLoadFailed: false,
  failedDeck: null,
};

export const deckReducer = createReducer(
  initialState,

  on(DeckActions.loadDecks, (state) => ({ ...state, loading: true, error: null })),
  on(DeckActions.loadDecksSuccess, (state, { decks }) => ({
    ...state,
    loading: false,
    listLoadFailed: false,
    listFailure: undefined,
    decks,
  })),
  // Recorded only with nothing on screen, as for collections: a failed refresh over a loaded
  // list keeps the list, and an empty list that never loaded is not "No decks yet" (#447).
  on(DeckActions.loadDecksFailure, (state, { error, status }) => ({
    ...state,
    loading: false,
    error,
    listLoadFailed: !state.decks.length,
    listFailure: readFailure(status, error),
  })),

  // A retry of the deck that failed keeps its failure until it settles, so the error panel
  // goes busy in place instead of flashing to "Loading…".
  on(DeckActions.loadDeck, (state, { id }) => ({
    ...state,
    loading: true,
    error: null,
    activeDeck: null,
    failedDeck: state.failedDeck?.id === id ? state.failedDeck : null,
  })),
  on(DeckActions.loadDeckSuccess, (state, { deck }) => {
    const next = {
      ...state,
      loading: false,
      failedDeck: null,
      activeDeck: deck,
      // Fresh authoritative baseline: any still-in-flight update's success will now see a
      // zero pending count and apply the server value, converging the two.
      pendingCardUpdates: {},
    };
    return writing(next, deck.id) ? awaitCheck(next, deck.id) : next;
  }),
  // A deck that never reached the screen did not load; a failed refresh of one that is on
  // screen leaves it there.
  on(DeckActions.loadDeckFailure, (state, { id, status, error }) => {
    const failure = readFailure(status, error);
    const next = {
      ...state,
      loading: false,
      error,
      failedDeck: state.activeDeck ? state.failedDeck : { id, status, ...(failure && { failure }) },
    };
    if (!next.activeDeck?.legalityCheck) return next;
    // A failed card write is counted as out until a read brings the deck back. This read failed,
    // so drop the count: kept, it would turn away the answer to every "Try again".
    return failCheck({ ...next, pendingCardUpdates: {} }, id, error, signInKind(status));
  }),

  on(DeckActions.createDeckSuccess, (state, { deck }) => ({
    ...state,
    decks: [
      // New decks are unranked and lead their group. All groups by folder position.
      {
        id: deck.id,
        folderId: deck.folderId,
        ...verdict(deck),
        name: deck.name,
        coverUri: deck.coverUri,
        cardCount: 0,
        isPublished: false,
        createdAt: deck.createdAt,
        updatedAt: deck.updatedAt,
        format: deck.format ?? null,
        commanderOracleId: deck.commanderOracleId ?? null,
      },
      ...state.decks,
    ],
  })),

  // Optimistic: apply only the fields the patch carries; the server's reply settles the rest
  // (it also drops the partner commander off the commander format).
  on(DeckActions.updateDeckMeta, (state, { type: _type, ticket: _ticket, ...edit }) =>
    optimisticMeta(state, edit),
  ),
  on(DeckActions.updateDeckMetaSuccess, (state, { deck }) => settleMeta(state, deck)),
  on(DeckActions.updateDeckMetaFailure, (state) => settleMeta(state)),

  on(DeckActions.refreshLegalitySuccess, (state, { deckId, legality }) =>
    answers(state, deckId)
      ? {
          ...state,
          activeDeck: {
            ...state.activeDeck!,
            legality,
            legalityCheck: undefined,
            legalityError: undefined,
          },
        }
      : state,
  ),
  on(DeckActions.refreshLegalityFailure, (state, { deckId, error, kind }) =>
    answers(state, deckId) ? failCheck(state, deckId, error, kind) : state,
  ),
  on(DeckActions.recheckLegality, (state, { deckId }) => awaitCheck(state, deckId)),
  // The cards are being read again, so the verdict on screen may be about other cards.
  on(DeckActions.refreshDeck, (state, { id }) => awaitCheck(state, id)),

  on(DeckActions.deleteDeck, (state, { id }) => ({
    ...state,
    deletingIds: [...(state.deletingIds ?? []), id],
  })),
  on(DeckActions.deleteDeckSuccess, (state, { id }) => ({
    ...state,
    decks: state.decks.filter((d) => d.id !== id),
    deletingIds: (state.deletingIds ?? []).filter((d) => d !== id),
  })),
  on(DeckActions.deleteDeckFailure, (state, { id, error }) => ({
    ...state,
    error,
    deletingIds: (state.deletingIds ?? []).filter((d) => d !== id),
  })),

  // The delete confirmation warns about a published deck's forum post from this flag. Set it
  // as soon as the deck is published, so the warning does not wait on the next list load
  // (which may fail and leave the cached rows in place).
  on(ForumActions.publishDeckSuccess, (state, { post }) => ({
    ...state,
    decks: state.decks.map((d) => (d.id === post.deckId ? { ...d, isPublished: true } : d)),
  })),

  on(DeckActions.buildStep, (state, step) =>
    awaitCheck({ ...state, buildSteps: [...(state.buildSteps ?? []), step] }, step.deckId),
  ),
  on(DeckActions.buildRecoveryFailed, (state, { deckId, error }) => {
    const next = {
      ...state,
      buildSteps: state.buildSteps?.filter((step) => step.deckId !== deckId),
    };
    return next.activeDeck?.legalityCheck ? failCheck(next, deckId, error) : next;
  }),
  on(DeckActions.buildSettled, (state, { deckId, card, error }) => {
    // mutation-gate equivalent `["Stryker was here"]`: A string has no deckId. Like an empty queue it gives index -1 and returns state.
    const steps = state.buildSteps ?? [];
    const index = steps.findIndex((step) => step.deckId === deckId);
    if (index < 0) return state;
    const head = steps[index];
    const buildSteps = steps.filter((_, i) => i !== index);
    const deck = state.activeDeck;
    if (error || deck?.id !== deckId) return { ...state, buildSteps };
    const current =
      (card && deck.cards.find((c) => c.id === card.id)) ?? buildTarget(deck.cards, head.row);
    return awaitCheck(
      {
        ...state,
        buildSteps,
        activeDeck: { ...deck, cards: replaceRow(deck.cards, current, card) },
      },
      deckId,
    );
  }),

  // Optimistic quantity write: the tile updates on click, and because updates are
  // dispatched in order (and the effect serialises them), the next click reads the
  // fresh value instead of racing on a stale one. Failures resync via refreshDeck.
  // Each dispatch bumps a per-card in-flight counter (see updateCardSuccess).
  on(DeckActions.updateCard, (state, { deckId, cardId, request }) => {
    if (state.activeDeck?.id !== deckId) return state;
    const press = boardPress(state, cardId);
    const next = {
      ...state,
      ...press,
      activeDeck: {
        ...state.activeDeck,
        cards: state.activeDeck.cards.map((c) => {
          if (c.id !== cardId) return c;
          // Only the press's difference: the waiting Build presses are drawn on top again.
          const from = press.beforeEdit ?? c;
          return {
            ...c,
            quantity: c.quantity + request.quantity - from.quantity,
            quantityFoil: c.quantityFoil + request.quantityFoil - from.quantityFoil,
            quantityEtched:
              request.quantityEtched === undefined
                ? c.quantityEtched
                : (c.quantityEtched ?? 0) + request.quantityEtched - (from.quantityEtched ?? 0),
          };
        }),
      },
    };
    return awaitCheck(next, deckId);
  }),

  on(DeckActions.removeCard, (state, { deckId, cardId }) => {
    if (state.activeDeck?.id !== deckId) return state;
    const next = {
      ...state,
      ...boardPress(state, cardId),
      activeDeck: {
        ...state.activeDeck,
        cards: state.activeDeck.cards.filter((c) => c.id !== cardId),
      },
    };
    return awaitCheck(next, deckId);
  }),

  on(DeckActions.addCardSuccess, (state, { deckId, card }) => {
    if (state.activeDeck?.id !== deckId) return state;
    const idx = state.activeDeck.cards.findIndex((c) => c.id === card.id);
    const cards =
      idx >= 0
        ? state.activeDeck.cards.map((c, i) => (i === idx ? card : c))
        : [...state.activeDeck.cards, card];
    return awaitCheck({ ...state, activeDeck: { ...state.activeDeck, cards } }, deckId);
  }),

  on(DeckActions.updateCardSuccess, (state, { deckId, card, restore }) => {
    if (state.activeDeck?.id !== deckId) return state;
    const pending = { ...(state.pendingCardUpdates ?? {}) };
    const remaining = (pending[card.id] ?? 0) - 1;
    // Only the LAST in-flight update for a card applies the server's authoritative
    // quantity — which may be clamped or normalized, so trusting it fixes both the
    // "server clamp invisible to client" bug and post-resync divergence. While newer
    // updates are still outstanding, keep the optimistic value so the tile doesn't
    // flicker backward through the serialized responses.
    const authoritative = remaining <= 0;
    if (authoritative) delete pending[card.id];
    else pending[card.id] = remaining;
    const next = {
      ...state,
      pendingCardUpdates: pending,
      activeDeck: {
        ...state.activeDeck,
        cards:
          restore && !state.activeDeck.cards.some((c) => c.id === card.id)
            ? [...state.activeDeck.cards, card]
            : state.activeDeck.cards.map((c) =>
                c.id === card.id
                  ? authoritative
                    ? card
                    : {
                        ...card,
                        quantity: c.quantity,
                        quantityFoil: c.quantityFoil,
                        quantityEtched: c.quantityEtched,
                      }
                  : c,
              ),
      },
    };
    return awaitCheck(next, deckId);
  }),

  on(DeckActions.removeCardSuccess, (state, { deckId, cardId }) => {
    if (state.activeDeck?.id !== deckId) return state;
    const pending = { ...(state.pendingCardUpdates ?? {}) };
    delete pending[cardId];
    const next = {
      ...state,
      pendingCardUpdates: pending,
      activeDeck: {
        ...state.activeDeck,
        cards: state.activeDeck.cards.filter((c) => c.id !== cardId),
      },
    };
    return awaitCheck(next, deckId);
  }),

  on(DeckActions.addCardFailure, (state, { error }) => ({ ...state, error })),
  on(DeckActions.updateCardFailure, (state, { error }) => ({ ...state, error })),
  on(DeckActions.removeCardFailure, (state, { error }) => ({ ...state, error })),
);
