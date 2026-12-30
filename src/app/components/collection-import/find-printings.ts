import { Observable, catchError, forkJoin, map, of, switchMap, tap, timeout } from 'rxjs';
import { CardApiService } from '../../services/card-api.service';
import { CollectionApiService } from '../../services/collection-api.service';
import { PrintingsService } from '../../services/printings.service';
import { CollectionImportRowDto } from '../../models/collection-import.models';
import { IMPORT_PREVIEW_TIMEOUT_MS, importCandidates } from '../../utils/collection-import';
import { addOwnedCounts } from '../../utils/import-counts';

/**
 * The printings "Fix name" offers for a typed name. Import waits for this, so every step must
 * end. Each has its own limit: copy counts that hang cost only the counts, not the printings.
 */
export function findPrintings(
  apis: { cards: CardApiService; printings: PrintingsService; api: CollectionApiService },
  collectionId: string,
  row: CollectionImportRowDto,
  name: string,
  named: (name: string) => void,
) {
  return apis.cards.getCardByName(name).pipe(
    timeout(IMPORT_PREVIEW_TIMEOUT_MS),
    tap((card) => named(card.name)),
    switchMap((card) =>
      forkJoin({
        // Read the failure with its list, before another retry can clear it while counts load.
        printings: apis.printings.get(card.oracleId).pipe(
          timeout(IMPORT_PREVIEW_TIMEOUT_MS),
          map((list) => ({ list, failure: apis.printings.failure(card.oracleId) })),
        ),
        cards: apis.api
          .lookupRows(collectionId, [card.oracleId])
          .pipe(timeout(IMPORT_PREVIEW_TIMEOUT_MS), catchError(nothing)),
      }).pipe(
        map(({ printings: { list, failure }, cards }) => ({
          emptyReason: failure
            ? failure.message || "Printings didn't load. Try again."
            : 'No printing of this card is in the catalogue.',
          total: list.length,
          candidates: addOwnedCounts(
            importCandidates(card.name, card.oracleId, list, row),
            row,
            cards,
          ),
        })),
      ),
    ),
  );
}

/** Without the counts the printings are still offered. */
const nothing = (): Observable<null> => of(null);
