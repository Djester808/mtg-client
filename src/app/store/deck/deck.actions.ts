import { CardFinish } from '../../models/collection.models';
import { createActionGroup, emptyProps, props } from '@ngrx/store';
import {
  CollectionCardDto,
  AddCardToCollectionRequest,
  UpdateCollectionCardRequest,
} from '../../models/card.models';
import {
  DeckDto,
  DeckDetailDto,
  DeckLegalityDto,
  UpdateDeckRequest,
} from '../../services/deck-api.service';
import { FailureKind } from '../../utils/http-error.utils';

export const DeckActions = createActionGroup({
  source: 'Deck',
  events: {
    // Load all
    'Load Decks': emptyProps(),
    'Load Decks Success': props<{ decks: DeckDto[] }>(),
    'Load Decks Failure': props<{ error: string; status?: number; kind?: FailureKind }>(),

    // Load one
    'Load Deck': props<{ id: string }>(),
    'Load Deck Success': props<{ deck: DeckDetailDto }>(),
    'Load Deck Failure': props<{
      id: string;
      status: number;
      error: string;
      kind?: FailureKind;
    }>(),

    // Create
    'Create Deck': props<{
      folderId?: string;
      name: string;
      coverUri: string | null;
      format: string | null;
      ticket?: number;
    }>(),
    'Create Deck Success': props<{ deck: DeckDetailDto; answers?: number }>(),
    'Create Deck Failure': props<{ error: string; answers?: number }>(),

    // Update meta (name / cover / format / commander / tags / notes)
    // A merge patch: only the fields present are sent and changed (see UpdateDeckRequest).
    // `ticket` and `answers` pair a write with its answer for a caller that waits (save-answer.ts).
    'Update Deck Meta': props<{ id: string; ticket?: number } & UpdateDeckRequest>(),
    'Update Deck Meta Success': props<{ deck: DeckDetailDto; answers?: number }>(),
    'Update Deck Meta Failure': props<{ error: string; answers?: number }>(),

    // Delete
    // `name` is what the undo banner says was deleted.
    'Delete Deck': props<{ id: string; name: string }>(),
    'Delete Deck Success': props<{ id: string }>(),
    'Delete Deck Failure': props<{ id: string; error: string }>(),

    // A folder write ended after its page was left: an open list reads the folders again.
    'Folders Saved': emptyProps(),

    // Re-fetch the active deck without blanking it (used to resync after a
    // failed optimistic card mutation).
    'Refresh Deck': props<{ id: string }>(),

    // The server's Commander verdict, rechecked after each card edit lands.
    'Refresh Legality Success': props<{ deckId: string; legality: DeckLegalityDto | null }>(),
    'Refresh Legality Failure': props<{ deckId: string; error: string; kind?: 'sign-in' }>(),
    // The reader's "Try again" after a check that did not finish.
    'Recheck Legality': props<{ deckId: string }>(),

    // Build sends relative edits, ordered across adds, decrements and removals.
    'Build Step': props<{
      deckId: string;
      row: CollectionCardDto;
      delta: 1 | -1;
      finish?: CardFinish;
    }>(),
    'Build Settled': props<{ deckId: string; card: CollectionCardDto | null; error?: string }>(),

    'Build Recovery Failed': props<{ deckId: string; error: string }>(),

    // Add card
    'Add Card': props<{ deckId: string; request: AddCardToCollectionRequest }>(),
    'Add Card Success': props<{ deckId: string; card: CollectionCardDto }>(),
    'Add Card Failure': props<{ deckId: string; error: string }>(),

    // Update card
    'Update Card': props<{
      deckId: string;
      cardId: string;
      request: UpdateCollectionCardRequest;
    }>(),
    'Update Card Success': props<{ restore?: boolean; deckId: string; card: CollectionCardDto }>(),
    'Update Card Failure': props<{ deckId: string; error: string }>(),

    // Remove card
    'Remove Card': props<{ deckId: string; cardId: string; name?: string }>(),
    'Remove Card Success': props<{ deckId: string; cardId: string }>(),
    'Remove Card Failure': props<{ deckId: string; error: string }>(),
  },
});
