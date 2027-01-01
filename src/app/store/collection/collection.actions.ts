import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { SeenCard } from '../../utils/seen-cards';
import {
  CollectionDto,
  CollectionDetailDto,
  CollectionCardDto,
  CreateCollectionRequest,
  AddCardToCollectionRequest,
  UpdateCollectionCardRequest,
  MoveCardRequest,
  MoveCardResultDto,
  MoveCardsResultDto,
  MergeCollectionsResultDto,
  CollectionSummary,
  CollectionCardsChangedDto,
} from '../../models/card.models';

/**
 * Why a load failed, as the page needs to know it: the HTTP status, or 0 when the request
 * never reached the server (offline, blocked, CORS). The page provides its own advice unless a wait or outage is known.
 */
export interface CollectionReadFailure {
  status: number;
  message?: string;
  /** Present when the read needs a session: its panel offers Sign in. */
  kind?: 'sign-in';
}

/** Deleting a storage location can change rows in any collection. */
// mutation-gate equivalent `""`: Both keys are outside the collection GUIDs and all readers use this constant.
export const ALL_COLLECTIONS = '*';

export const CollectionActions = createActionGroup({
  source: 'Collection',
  events: {
    // Load all
    'Load Collections': emptyProps(),
    'Load Collections Success': props<{ collections: CollectionDto[] }>(),
    'Load Collections Failure': props<CollectionReadFailure>(),

    // Load one
    'Load Collection': props<{ id: string }>(),
    'Leave Collection': props<{ id: string }>(),
    'Load Collection Success': props<{ collection: CollectionDetailDto }>(),
    'Load Collection Failure': props<CollectionReadFailure & { id: string }>(),
    'Insights Visibility Changed': props<{ id: string; open: boolean }>(),
    'Refresh Insights Success': props<{ id: string; summary: CollectionSummary }>(),

    // Create
    // `ticket` and `answers` pair a write with its answer for a caller that waits (save-answer.ts).
    'Create Collection': props<{ request: CreateCollectionRequest; ticket?: number }>(),
    'Create Collection Success': props<{ collection: CollectionDetailDto; answers?: number }>(),
    'Create Collection Failure': props<{ error: string; answers?: number }>(),

    // Delete
    // `name` is what the undo banner says was deleted.
    'Delete Collection': props<{ id: string; name: string }>(),
    'Delete Collection Success': props<{ id: string }>(),
    'Delete Collection Failure': props<{ id: string; error: string }>(),

    // Re-fetch the active collection without blanking it (resync after a failed
    // optimistic card mutation).
    'Refresh Collection': props<{ id: string }>(),
    // Its own failure: the collection is still on screen, so this is never the "didn't
    // load" panel that a failed first load shows. A query the server refused (400 past a
    // limit, 429 too many) carries the server's reason for the filter bar; anything else
    // is a toast.
    'Refresh Collection Failure': props<
      CollectionReadFailure & { id: string; queryNotice: string | null }
    >(),

    // Update meta (name / cover)
    'Update Collection Meta': props<{
      id: string;
      name: string;
      description: string | null;
      coverUri: string | null;
      ticket?: number;
    }>(),
    'Update Collection Meta Success': props<{
      collection: CollectionDetailDto;
      answers?: number;
    }>(),
    'Update Collection Meta Failure': props<{ error: string; answers?: number }>(),

    // Requests outside the store share the same refresh gate as card actions.
    'Write Started': props<{ ids: string[] }>(),
    'Write Finished': props<{ ids: string[] }>(),

    // Add card
    'Add Card': props<{ collectionId: string; request: AddCardToCollectionRequest }>(),
    // `summary` is the collection's new totals (MtgEngine#115), or null from an API that
    // predates them; the effects refetch the page then.
    'Add Card Success': props<{
      collectionId: string;
      card: CollectionCardDto;
      summary: CollectionSummary | null;
    }>(),
    'Add Card Failure': props<{ collectionId: string; error: string }>(),

    // Update card
    'Update Card': props<{
      row: CollectionCardDto;
      collectionId: string;
      cardId: string;
      request: UpdateCollectionCardRequest;
    }>(),
    'Update Card Success': props<{
      restore?: boolean;
      /** Only a fold can answer with a different row than the one edited. */
      cardId?: string;
      removedIds?: string[];
      reload?: boolean;
      collectionId: string;
      card: CollectionCardDto;
      summary: CollectionSummary | null;
    }>(),
    'Update Card Failure': props<{ collectionId: string; cardId: string; error: string }>(),

    // Remove card
    'Remove Card': props<{ row: CollectionCardDto; collectionId: string; cardId: string }>(),
    'Remove Card Success': props<{
      collectionId: string;
      cardId: string;
      summary: CollectionSummary | null;
    }>(),
    'Remove Card Failure': props<{ collectionId: string; error: string }>(),

    // A bulk edit's answer (MtgEngine#115): the rows it changed, the ids that left, the totals.
    'Bulk Edit Success': props<{ collectionId: string; result: CollectionCardsChangedDto }>(),

    // Move a card to another collection. `targetName` and `cardName` ride along only so the
    // undo banner can say what moved where without re-reading the store.
    'Move Card': props<{
      collectionId: string;
      cardId: string;
      request: MoveCardRequest;
      targetName: string;
      cardName: string;
    }>(),
    'Move Card Success': props<{
      collectionId: string;
      cardId: string;
      result: MoveCardResultDto;
      targetCollectionId: string;
      targetName: string;
    }>(),
    'Move Card Failure': props<{
      collectionId: string;
      targetCollectionId: string;
      error: string;
    }>(),

    // Move several cards at once (multi-select).
    'Move Cards': props<{
      collectionId: string;
      cardIds: string[];
      targetCollectionId: string;
      targetName: string;
      seen?: SeenCard[];
      /** How the undo banner names what moved, "3 copies of 1 card"; rows counted without it. */
      what?: string;
    }>(),
    'Move Cards Success': props<{
      collectionId: string;
      result: MoveCardsResultDto;
      targetCollectionId: string;
      targetName: string;
    }>(),
    'Move Cards Failure': props<{
      collectionId: string;
      targetCollectionId: string;
      error: string;
      /** Refused because the page is out of date; nothing is read again on its own. */
      stale?: boolean;
    }>(),

    // Merge one collection into another.
    'Merge Collections': props<{
      targetCollectionId: string;
      sourceCollectionId: string;
      deleteSource: boolean;
      targetName: string;
    }>(),
    'Merge Collections Success': props<{
      sourceCollectionId: string;
      result: MergeCollectionsResultDto;
      targetName: string;
    }>(),
    'Merge Collections Failure': props<{
      collectionId: string;
      sourceCollectionId: string;
      error: string;
    }>(),
  },
});
