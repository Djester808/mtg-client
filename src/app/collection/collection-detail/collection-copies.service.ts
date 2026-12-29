import { Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { CollectionCardDto } from '../../models/card.models';
import { AppState } from '../../store';
import { CollectionActions } from '../../store/collection/collection.actions';

/** One finish's copies on a collection row. */
export type CopyFinish = 'normal' | 'foil' | 'etched';

/**
 * Changes how many copies of one finish a collection row holds. Every quantity control on
 * the collection page (tile strip, side list, search panel, card modal) goes through here,
 * so "the last copy removes the row" is one rule and not eight copies of it.
 */
@Injectable({ providedIn: 'root' })
export class CollectionCopiesService {
  constructor(private store: Store<AppState>) {}

  /**
   * Adds `delta` copies of `finish` to the row. Taking away a copy the row does not have
   * does nothing; taking away the row's last copy of any finish removes the row.
   */
  adjustCopies(
    collectionId: string,
    entry: CollectionCardDto,
    finish: CopyFinish,
    delta: number,
  ): void {
    const etched = entry.quantityEtched ?? 0;
    const counts = { normal: entry.quantity, foil: entry.quantityFoil, etched };
    if (counts[finish] + delta < 0) return;
    counts[finish] += delta;

    if (counts.normal + counts.foil + counts.etched === 0) {
      this.store.dispatch(
        CollectionActions.removeCard({ row: entry, collectionId, cardId: entry.id }),
      );
      return;
    }
    this.store.dispatch(
      CollectionActions.updateCard({
        row: entry,
        collectionId,
        cardId: entry.id,
        // Normal and foil changes leave etched out of the request, so the server keeps it.
        request:
          finish === 'etched'
            ? { quantity: counts.normal, quantityFoil: counts.foil, quantityEtched: counts.etched }
            : { quantity: counts.normal, quantityFoil: counts.foil },
      }),
    );
  }
}
