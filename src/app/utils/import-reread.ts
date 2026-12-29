// The second read of an import file, after the API refused a commit because the binder changed
// under the preview (MtgEngine#997).

import { forkJoin, map, of, switchMap, timeout } from 'rxjs';
import {
  CollectionImportPrintingDto,
  CollectionImportSource,
} from '../models/collection-import.models';
import type { CollectionApiService } from '../services/collection-api.service';
import { IMPORT_PREVIEW_TIMEOUT_MS, withReaderWords } from './collection-import';

/** The most ids `lookupRows` takes in one request. */
const LOOKUP_LIMIT = 100;

/**
 * Previews the file again, then reads the rows of the fixed names: their printings are not in the
 * preview, so their counts are looked up. `fixes` is asked for when the preview has answered.
 */
export function rereadImport(
  api: Pick<CollectionApiService, 'previewImport' | 'lookupRows'>,
  collectionId: string,
  file: File,
  source: CollectionImportSource | null,
  fixes: () => ReadonlyMap<number, { candidates: CollectionImportPrintingDto[] }>,
) {
  return api.previewImport(collectionId, file, source).pipe(
    timeout({ first: IMPORT_PREVIEW_TIMEOUT_MS }),
    switchMap((preview) => {
      const ids = [
        ...new Set([...fixes().values()].flatMap((fix) => fix.candidates.map((c) => c.oracleId))),
      ];
      const groups: ReturnType<typeof lookup>[] = [];
      for (let i = 0; i < ids.length; i += LOOKUP_LIMIT)
        groups.push(lookup(ids.slice(i, i + LOOKUP_LIMIT)));
      return (groups.length ? forkJoin(groups) : of([])).pipe(
        map((rows) => ({ preview: withReaderWords(preview), cards: rows.flat() })),
      );
    }),
  );

  function lookup(ids: string[]) {
    return api.lookupRows(collectionId, ids).pipe(timeout(IMPORT_PREVIEW_TIMEOUT_MS));
  }
}
