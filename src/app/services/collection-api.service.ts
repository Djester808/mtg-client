import { SeenCard, seenParams } from '../utils/seen-cards';
import { injectCollectionWrite } from '../store/collection/collection-write';
import {
  COLLECTION_PAGE_SIZE,
  CollectionQueryState,
  CollectionPageRequest,
} from './collection-query-state';
import { OfflineReadCache } from './offline-read-cache.service';
import { Store } from '@ngrx/store';
import { selectUsername } from '../store/auth/auth.selectors';
import { storedAuth } from './auth-storage';
import { CollectionUndoService } from './collection-undo.service';
import { CollectionOwnershipService } from './collection-ownership.service';
import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, tap, map, timeout, from, of, catchError } from 'rxjs';

import {
  CollectionDto,
  CollectionDetailDto,
  CollectionCardDto,
  CollectionCardChangedDto,
  CollectionCardsChangedDto,
  CreateCollectionRequest,
  UpdateCollectionRequest,
  AddCardToCollectionRequest,
  UpdateCollectionCardRequest,
  MoveCardRequest,
  MoveCardResultDto,
  MoveCardsRequest,
  MoveCardsResultDto,
  MergeCollectionsRequest,
  MergeCollectionsResultDto,
} from '../models/card.models';
import { CollectionValuePointDto } from '../models/collection.models';
import { readerFinishWords } from '../models/card-finishes';
import {
  CollectionImportLine,
  CollectionImportPreviewDto,
  CollectionImportResultDto,
  CollectionImportSource,
} from '../models/collection-import.models';

/** Whole-binder facets. Servers before #897 only returned types and tag suggestions. */
export interface CollectionChoices {
  types: string[];
  tags: string[];
  colors?: string[];
  cmc?: string[];
  rarities?: string[];
  finish?: string[];
  condition?: string[];
  language?: string[];
  set?: { code: string; name: string }[];
  location?: { id: string; name: string }[];
  hasNoLocation?: boolean;
  duplicatesOnly?: boolean;
  /** The filters whose one value every owned copy has, by field name (MtgEngine#935). An
   * older server sends none. */
  uniform?: string[];
}

/** The collection export formats the API writes (MtgEngine `CollectionExportPresets`, #117). */
export type CollectionExportFormat =
  | 'csv'
  | 'text'
  | 'manabox'
  | 'moxfield'
  | 'archidekt'
  | 'tcgplayer'
  | 'tcgplayer-mass-entry';

/**
 * What one app preset changes or leaves out of the collection, as sentences ready to show
 * (MtgEngine #329, `GET /api/collections/{id}/export/limits`). `warnings` are counted from the
 * collection and empty when nothing is affected; `fixed` hold for every collection.
 */
export interface CollectionExportPresetLimits {
  format: CollectionExportFormat;
  warnings: string[];
  fixed: string[];
}

/**
 * How long a page of a collection may take before it counts as not loaded (MtgEngine#1046).
 * The server reads every row of the collection to answer one page, and a printing it has not
 * cached yet can cost a call to the card catalogue, so a large collection's first page is the
 * slow case. A minute is far past a good answer on a slow phone, and the same limit the
 * import preview gives its whole-collection read; past it the connection is taken as dropped.
 */
export const PAGE_REQUEST_TIMEOUT_MS = 60_000;

/** The toast for a re-read that failed where no line or bar on screen says it. */
export const STALE_TOAST = "This collection couldn't refresh. Showing what was last loaded.";

@Injectable({ providedIn: 'root' })
export class CollectionApiService {
  private readonly trackWrite = injectCollectionWrite();
  private readonly queries = inject(CollectionQueryState);
  private readonly ownership = inject(CollectionOwnershipService);
  private readonly undo = inject(CollectionUndoService);
  private readonly offlineReads = inject(OfflineReadCache);
  private readonly store = inject(Store, { optional: true });
  /**
   * `undoLabel` replaces the undo banner's generic sentence. `owned` moves the owned-card
   * counts by the answer; without one they reload.
   */
  private changed<T>(
    request: Observable<HttpResponse<T>>,
    undoLabel?: string,
    owned: (response: HttpResponse<T>) => void = () => this.ownership.invalidate(),
    rowId?: string | ((body: T) => string),
  ): Observable<T> {
    const owner = storedAuth('auth_username');
    return request.pipe(
      tap((response) => {
        if (owner === storedAuth('auth_username')) {
          owned(response);
          const id = typeof rowId === 'function' ? rowId(response.body!) : rowId;
          this.undo.accept(response.headers, owner, undoLabel, undefined, id);
        }
      }),
      map((response) => response.body as T),
    );
  }
  /** Add and edit answer with one row; a 201 is a row that did not exist before. */
  private readonly rowChanged = (response: HttpResponse<CollectionCardChangedDto>) => {
    const row = response.body;
    this.ownership.applyChanges(
      row && { rows: [row], removedIds: row.removedIds ?? [], summary: row.summary },
      response.status === 201,
    );
  };
  private readonly base = '/api/collections';

  constructor(private http: HttpClient) {}

  filterChoices(id: string, tagPrefix: string) {
    return this.http.post<CollectionChoices>(
      `${this.base}/${encodeURIComponent(id)}/filter-choices`,
      { tagPrefix },
    );
  }

  /** Matches CSV or text rows without changing the collection. */
  previewImport(
    id: string,
    file: File,
    source: CollectionImportSource | null,
  ): Observable<CollectionImportPreviewDto> {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.post<CollectionImportPreviewDto>(
      `${this.base}/${encodeURIComponent(id)}/import/preview`,
      body,
      source ? { params: { source } } : {},
    );
  }

  /** Sets each line's printing, language and finish to its count, with an hour of Undo. */
  importCards(
    id: string,
    lines: CollectionImportLine[],
    undoLabel: string,
  ): Observable<CollectionImportResultDto> {
    return this.changed(
      this.http.post<CollectionImportResultDto>(
        `${this.base}/${encodeURIComponent(id)}/import`,
        { lines },
        { observe: 'response' },
      ),
      undoLabel,
    ).pipe(this.trackWrite(id));
  }

  /** The whole collection as a file in one format; the response's Content-Disposition names it. */
  exportCollection(id: string, format: CollectionExportFormat): Observable<HttpResponse<Blob>> {
    return this.http.get(this.base + '/' + encodeURIComponent(id) + '/export', {
      params: { format },
      responseType: 'blob',
      observe: 'response',
    });
  }

  /** What each app preset changes or leaves out of this collection (MtgEngine #329). */
  exportLimits(id: string): Observable<CollectionExportPresetLimits[]> {
    return this.http
      .get<{
        presets: CollectionExportPresetLimits[];
      }>(this.base + '/' + encodeURIComponent(id) + '/export/limits')
      .pipe(
        map((body) =>
          body.presets.map((preset) => ({
            ...preset,
            warnings: preset.warnings.map(readerFinishWords),
          })),
        ),
      );
  }

  getCollections(): Observable<CollectionDto[]> {
    return this.http.get<CollectionDto[]>(this.base);
  }

  /**
   * Every oracle id the user owns a copy of, across all collections. Decks are excluded
   * server-side: a card sitting in a deck list is not a card you own.
   */
  getOwnedOracleIds(): Observable<string[]> {
    return this.http.get<string[]>(`${this.base}/owned-oracle-ids`);
  }

  /**
   * Moves copies of a card row into another collection, folding into a matching printing there.
   * `undoLabel` is what the undo banner says, e.g. "Moved Lightning Bolt to Trades".
   */
  moveCard(
    collectionId: string,
    cardId: string,
    req: MoveCardRequest,
    undoLabel?: string,
  ): Observable<MoveCardResultDto> {
    return this.changed(
      this.http.post<MoveCardResultDto>(`${this.base}/${collectionId}/cards/${cardId}/move`, req, {
        observe: 'response',
      }),
      undoLabel,
      ({ body }) => {
        // Owned counts sum the account's collections and leave decks out. The move dialog
        // only offers collections, so copies from a collection change no count. A null
        // summary is a deck source, whose copies were not owned before; none is an older API.
        if (!body?.summary) return this.ownership.invalidate();
        const remainder = body.sourceRemainder;
        this.ownership.relocate(
          remainder ? [body.target, remainder] : [body.target],
          // mutation-gate equivalent `["Stryker was here"]`: relocate forgets the ids, then remembers the rows, so an id no row has changes nothing
          remainder ? [] : [cardId],
        );
      },
    );
  }

  /** Moves several whole rows at once; all-or-nothing on the server. */
  moveCards(
    collectionId: string,
    req: MoveCardsRequest,
    undoLabel?: string,
  ): Observable<MoveCardsResultDto> {
    return this.changed(
      this.http.post<MoveCardsResultDto>(`${this.base}/${collectionId}/cards/move`, req, {
        observe: 'response',
      }),
      undoLabel,
      // As after a single move (MtgEngine#339): copies between collections change no count.
      // mutation-gate equivalent `["Stryker was here"]`: a string has no id, so remembering it changes no count
      ({ body }) =>
        body?.summary
          ? this.ownership.relocate([], body.removedCardIds)
          : this.ownership.invalidate(),
    );
  }

  /** Folds every card of `req.sourceCollectionId` into `targetCollectionId`. */
  mergeCollections(
    targetCollectionId: string,
    req: MergeCollectionsRequest,
  ): Observable<MergeCollectionsResultDto> {
    return this.changed(
      this.http.post<MergeCollectionsResultDto>(`${this.base}/${targetCollectionId}/merge`, req, {
        observe: 'response',
      }),
    );
  }

  hasActiveFilters(id: string): boolean {
    const q = this.queries.get(id);
    return !!(
      q.colors?.length ||
      q.types?.length ||
      q.rarities?.length ||
      q.cmc ||
      q.set ||
      q.finish ||
      q.query ||
      q.location ||
      q.tag ||
      q.language ||
      q.condition ||
      q.duplicatesOnly
    );
  }
  /**
   * Whether the page on screen already says that this collection's refresh failed. With no
   * page to ask, a refused query is left to the filter bar that words it.
   */
  saysFailedRefresh({ id, queryNotice }: { id: string; queryNotice: string | null }): boolean {
    return this.queries.pageSaysFailure?.(id, !!queryNotice) ?? !!queryNotice;
  }

  /**
   * The saved copy of a binder's plain first page, which the offline read cache keeps from
   * every unfiltered open, or null. A filtered first read that fails falls back to it (#1081).
   */
  savedFirstPage(id: string): Observable<CollectionDetailDto | null> {
    // The page's account first, as the offline read cache keys it: another tab can replace the
    // stored one.
    const owner = this.store
      ? this.store.selectSignal(selectUsername)()
      : storedAuth('auth_username');
    if (!owner) return of(null);
    const plain: CollectionPageRequest = { page: 1, pageSize: COLLECTION_PAGE_SIZE };
    const request = new HttpRequest('POST', `${this.base}/${id}/query`, plain);
    return from(this.offlineReads.get(owner, request)).pipe(
      map((saved) => (saved?.body as CollectionDetailDto | undefined) ?? null),
      catchError(() => of(null)),
    );
  }

  getCollection(id: string): Observable<CollectionDetailDto> {
    // Unsubscribing at the limit cancels the request, so its late answer cannot land.
    return this.queryCollection(id, this.queries.get(id)).pipe(
      timeout({ first: PAGE_REQUEST_TIMEOUT_MS }),
    );
  }

  /** Daily totals for one of the caller's collections; empty until the worker first runs. */
  getValueHistory(id: string, days: number): Observable<CollectionValuePointDto[]> {
    return this.http.get<CollectionValuePointDto[]>(`${this.base}/${id}/value-history`, {
      params: { days },
    });
  }

  lookupRows(id: string, oracleIds: string[]): Observable<CollectionCardDto[]> {
    return this.http
      .post<CollectionCardDto[]>(this.base + '/' + id + '/rows', oracleIds)
      .pipe(tap((rows) => this.ownership.remember(rows)));
  }

  queryCollection(id: string, request: CollectionPageRequest): Observable<CollectionDetailDto> {
    // mutation-gate equivalent `["Stryker was here"]`: a string has no id, so remembering it changes no count
    return this.http
      .post<CollectionDetailDto>(this.base + '/' + id + '/query', request)
      .pipe(tap((detail) => this.ownership.remember(detail?.cards ?? [], true)));
  }

  createCollection(req: CreateCollectionRequest): Observable<CollectionDetailDto> {
    return this.changed(
      this.http.post<CollectionDetailDto>(this.base, req, { observe: 'response' }),
    );
  }

  updateCollection(id: string, req: UpdateCollectionRequest): Observable<CollectionDetailDto> {
    return this.changed(
      this.http.put<CollectionDetailDto>(`${this.base}/${id}`, req, { observe: 'response' }),
    );
  }

  /** The server hides the collection and answers with an undo offer, shown with `undoLabel`. */
  deleteCollection(id: string, undoLabel?: string): Observable<void> {
    return this.changed(
      this.http.delete<void>(`${this.base}/${id}`, { observe: 'response' }),
      undoLabel,
    );
  }

  /** The row, with the collection's new totals (MtgEngine#115). */
  addCard(
    collectionId: string,
    req: AddCardToCollectionRequest,
  ): Observable<CollectionCardChangedDto> {
    return this.changed(
      this.http.post<CollectionCardChangedDto>(`${this.base}/${collectionId}/cards`, req, {
        observe: 'response',
      }),
      undefined,
      this.rowChanged,
      (row) => row?.id,
    );
  }

  /** Filters can hide the survivor and a server sort or grouping can move it off this page. */
  private canFoldInPlace(id: string): boolean {
    const q = this.queries.get(id);
    return (
      !this.hasActiveFilters(id) &&
      !q.groupSameCard &&
      (!q.group || q.group === 'none') &&
      (!q.sort || q.sort === 'name')
    );
  }

  /** The row and totals (MtgEngine#115), or the survivor and removed ids (MtgEngine#902). */
  updateCard(collectionId: string, cardId: string, req: UpdateCollectionCardRequest) {
    return this.changed(
      this.http.put<CollectionCardChangedDto>(`${this.base}/${collectionId}/cards/${cardId}`, req, {
        observe: 'response',
      }),
      undefined,
      this.rowChanged,
      cardId,
    ).pipe(
      map(({ summary, removedIds, ...card }) => ({
        collectionId,
        card,
        summary: summary ?? null,
        ...(removedIds?.length && {
          cardId,
          removedIds,
          reload: !this.canFoldInPlace(collectionId),
        }),
      })),
    );
  }

  /** The removed id, with the collection's new totals (MtgEngine#115). */
  removeCard(
    collectionId: string,
    cardId: string,
    seen?: SeenCard,
  ): Observable<CollectionCardsChangedDto> {
    return this.changed(
      this.http.delete<CollectionCardsChangedDto>(`${this.base}/${collectionId}/cards/${cardId}`, {
        params: seenParams(seen),
        observe: 'response',
      }),
      undefined,
      (response) => this.ownership.applyChanges(response.body),
      cardId,
    );
  }

  // Printings loading lives in PrintingsService — one cache, one endpoint owner.
}
