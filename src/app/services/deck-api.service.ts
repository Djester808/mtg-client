import { formatCount } from '../utils/format-count';
import { SeenCard, seenParams } from '../utils/seen-cards';
import { finishTotal } from '../models/card-finishes';
import { CollectionUndoService } from './collection-undo.service';
import { inject } from '@angular/core';
import { map, tap } from 'rxjs';
import { ownerOf, storedAuth } from './auth-storage';
import { sseErrorMessage, streamBroke, streamFailure } from '../utils/sse';
import { OwnerDraftsService } from './owner-drafts.service';
import { Injectable, NgZone } from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Store } from '@ngrx/store';
import { Observable, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AppState } from '../store';
import { AuthActions } from '../store/auth/auth.actions';
import {
  CollectionCardDto,
  AddCardToCollectionRequest,
  UpdateCollectionCardRequest,
  CardDto,
  SynergyScore,
} from '../models/card.models';
import { ManaColor } from '../models/enums';

export interface DeckFolder {
  id: string;
  name: string;
}

export interface DeckDto {
  folderId?: string | null;
  commanderName?: string | null;
  secondaryCommanderName?: string | null;
  priceUsd?: number | null;
  unpricedCount?: number;
  brokenRuleCount?: number | null;
  /** Set by the store only: a format change is saving and its verdict is not in yet. */
  legalityChecking?: boolean;
  /** Carried by both list rows and detail responses. */
  legalityComplete?: boolean;
  id: string;
  name: string;
  coverUri: string | null;
  /** Display only, supplied by GET /api/decks. Never use it as a saved choice. */
  autoCoverUri?: string | null;
  format: string | null;
  commanderOracleId: string | null;
  secondaryCommanderOracleId?: string | null;
  cardCount: number;
  sideboardCount?: number;
  maybeboardCount?: number;
  /** The deck has a forum post; deleting the deck removes the post and its comments. */
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Why a whole deck is not a legal Commander deck (server rules, CR 903 / 702.124). */
export type DeckLegalityIssue =
  | 'DeckSize'
  | 'SideboardSize'
  | 'NoCommander'
  | 'CommanderNotInDeck'
  | 'IneligibleCommander'
  | 'IncompatiblePair';

/** Why a card or its copy count is illegal in this format. */
export type CardLegalityIssue =
  | 'NotLegal'
  | 'Banned'
  | 'TooManyCopies'
  | 'Restricted'
  | 'ColorIdentity';

export interface DeckLegalityCardDto {
  oracleId: string;
  name: string;
  copies: number;
  issues: CardLegalityIssue[];
  /** Colours outside the commanders' combined identity, WUBRG order; empty unless ColorIdentity. */
  outsideColors: ManaColor[];
  /** Copies allowed, for TooManyCopies or Restricted; absent from an older server. */
  limit?: number | null;
}

/** The server's format verdict; the client renders it and never re-derives the rules. */
export interface DeckLegalityDto {
  isComplete?: boolean;
  unreadCopies?: number;
  isLegal: boolean;
  cardCount: number;
  issues: DeckLegalityIssue[];
  cards: DeckLegalityCardDto[];
  /** The main board's bounds in this format; null when unlimited or unchecked. */
  minCards?: number | null;
  maxCards?: number | null;
}

export interface DeckDetailDto {
  folderId?: string | null;
  id: string;
  name: string;
  coverUri: string | null;
  format: string | null;
  commanderOracleId: string | null;
  secondaryCommanderOracleId?: string | null;
  tags: string[];
  notes: string | null;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  cards: CollectionCardDto[];
  /** Absent for an unsupported or unset format. */
  legality?: DeckLegalityDto | null;
  /** Set by the store only: the verdict is being asked for again, or that request failed. */
  legalityCheck?: 'pending' | 'failed';
  /** Why the check failed, in words. */
  legalityError?: string;
  /** Present when the check needs a session: its panel offers Sign in. */
  legalityKind?: 'sign-in';
}

export interface CreateDeckRequest {
  folderId?: string | null;
  name: string;
  coverUri?: string | null;
  format?: string | null;
  commanderOracleId?: string | null;
  secondaryCommanderOracleId?: string | null;
}

/**
 * Body of PUT /api/decks/{id}, a merge patch: a field left out (undefined) keeps the
 * deck's value, a field sent as null clears it. The name cannot be cleared, and the
 * server drops the partner commander when the format is not commander.
 */
export interface UpdateDeckRequest {
  folderId?: string | null;
  name?: string;
  coverUri?: string | null;
  format?: string | null;
  commanderOracleId?: string | null;
  secondaryCommanderOracleId?: string | null;
  tags?: string[];
  notes?: string | null;
}

/** The list formats `GET /api/decks/{id}/export` writes (MtgEngine CARD_COLLECTION_FEATURE.md, "Deck export"). */
export type DeckExportFormat = 'text' | 'arena' | 'moxfield' | 'mtgo' | 'csv';

export type ImportDeckRequest = { name?: string; format?: string } & (
  | { text: string; file?: never }
  | { file: File; text?: never }
);

export interface DeckImportIssue {
  line: number;
  text: string;
  reason: string;
  /** The nearest card name, on an `unmatched` line (MtgEngine#1120). */
  suggestion?: string | null;
}

export interface ImportDeckResult {
  deck: DeckDetailDto;
  cardsResolved: number;
  cardsTotal: number;
  unresolvedCards: string[];
  issues: DeckImportIssue[];
}

export interface SynergyRequest {
  commanderOracleId: string;
  commanderName: string;
  commanderText: string;
  cardOracleId: string;
  cardName: string;
  cardText: string;
  deckCardNames?: string[];
}

export interface ScoredCardDto {
  oracleId: string;
  name: string;
  score: number;
  reason: string;
}

export interface SuggestedCardDto {
  name: string;
  reason: string;
  score: number;
  scryfallId: string | null;
  card: import('../models/card.models').CardDto | null;
}

export interface RecentSetDto {
  code: string;
  name: string;
  releasedAt: string;
  legalCardCount: number;
}

export interface DeckSuggestionsDto {
  latestSet: SuggestedCardDto[];
  topSynergy: SuggestedCardDto[];
  gameChangers: SuggestedCardDto[];
  /** Which sets latestSet was actually drawn from, so the label can name them. */
  latestSetSources?: RecentSetDto[];
}

export interface DeckSuggestionsRequest {
  commanderOracleId: string;
  commanderName: string;
  commanderText: string;
  deckCardNames: string[];
  deckTags?: string[];
  suggestionTags?: string[];
}

/**
 * Events streamed from the suggestions SSE endpoint.
 * - `stage`: a coarse progress step to show under the spinner.
 * - `cards`: the provisional (pre-judge) lists — render them right away.
 * - `final`: the validated result; replaces whatever `cards` showed.
 * - `error`: generation failed.
 */
export type SuggestionStreamEvent =
  | { type: 'stage'; label: string; step: number; total: number }
  | { type: 'cards'; data: DeckSuggestionsDto }
  | { type: 'final'; data: DeckSuggestionsDto }
  | { type: 'error'; message: string };

export interface ManaFineTuneRequest {
  format: string;
  deckCardNames: string[];
  currentLands: number;
  recommendedLands: number;
  avgCmc: number;
  activeColors: string[];
}

export interface ManaLandSuggestion {
  name: string;
  reason: string;
  /** Newest printing, preselected server-side so the card can be added directly. */
  scryfallId: string | null;
  /** Resolved card data; the server drops suggestions it cannot resolve. */
  card: CardDto | null;
}

export interface ManaFineTuneDto {
  advice: string[];
  landSuggestions: ManaLandSuggestion[];
}

@Injectable({ providedIn: 'root' })
export class DeckApiService {
  private readonly base = '/api/decks';
  private readonly undo = inject(CollectionUndoService);
  readonly cardUndos = this.undo.deckUndos;
  private readonly page = inject(OwnerDraftsService);

  constructor(
    private http: HttpClient,
    private zone: NgZone,
    private store: Store<AppState>,
  ) {}

  getDecks(): Observable<DeckDto[]> {
    return this.http.get<DeckDto[]>(this.base);
  }

  deckFolders() {
    return this.http.get<DeckFolder[]>(this.base + '/folders');
  }
  saveFolder(name: string, id: string) {
    return id
      ? this.http.put<DeckFolder>(this.base + '/folders/' + id, { name })
      : this.http.post<DeckFolder>(this.base + '/folders', { name });
  }
  deleteFolder(id: string) {
    return this.http.delete<void>(this.base + '/folders/' + id);
  }
  orderFolders(folderIds: string[]) {
    return this.http.put<void>(this.base + '/folders/order', { folderIds });
  }
  orderDecks(deckIds: string[], seen: string[], folderId: string | null) {
    return this.http.put<void>(this.base + '/order', { deckIds, seen, folderId });
  }
  duplicateDeck(id: string) {
    return this.http.post<Pick<DeckDto, 'id' | 'name' | 'folderId'>>(
      this.base + '/' + id + '/duplicate',
      {},
    );
  }

  getDeck(id: string): Observable<DeckDetailDto> {
    return this.http.get<DeckDetailDto>(`${this.base}/${id}`);
  }

  /** Commander legality alone, to recheck after a card edit; null (204) outside Commander. */
  getDeckLegality(id: string): Observable<DeckLegalityDto | null> {
    return this.http.get<DeckLegalityDto | null>(`${this.base}/${id}/legality`);
  }

  createDeck(req: CreateDeckRequest): Observable<DeckDetailDto> {
    return this.http.post<DeckDetailDto>(this.base, req);
  }

  /** One request; the server applies it as a merge patch (see UpdateDeckRequest). */
  updateDeck(id: string, req: UpdateDeckRequest): Observable<DeckDetailDto> {
    return this.http.put<DeckDetailDto>(`${this.base}/${id}`, req);
  }

  /**
   * The server hides the deck and answers with an undo offer. Pass `undoLabel` to show that
   * offer with this sentence (the deck list does); the AI builder's own clean-up deletes pass
   * nothing, so they never offer Undo for a deck the user did not delete.
   */
  deleteDeck(id: string, undoLabel?: string): Observable<void> {
    const owner = storedAuth('auth_username');
    return this.http.delete<void>(`${this.base}/${id}`, { observe: 'response' }).pipe(
      tap((response) => {
        if (undoLabel !== undefined) this.undo.accept(response.headers, owner, undoLabel);
      }),
      map(() => undefined),
    );
  }

  addCard(deckId: string, req: AddCardToCollectionRequest): Observable<CollectionCardDto> {
    const owner = storedAuth('auth_username');
    return this.http
      .post<CollectionCardDto>(`${this.base}/${deckId}/cards`, req, { observe: 'response' })
      .pipe(
        tap((response) =>
          this.undo.accept(
            response.headers,
            owner,
            (response.body?.cardDetails?.name ?? 'Card') + ' added',
            response.body?.id,
          ),
        ),
        map((response) => response.body!),
      );
  }

  updateCard(
    deckId: string,
    cardId: string,
    req: UpdateCollectionCardRequest,
  ): Observable<CollectionCardDto> {
    const owner = storedAuth('auth_username');
    return this.http
      .put<CollectionCardDto>(`${this.base}/${deckId}/cards/${cardId}`, req, {
        observe: 'response',
      })
      .pipe(
        tap((r) => {
          const count = finishTotal(r.body!);
          const name = r.body!.cardDetails?.name ?? 'Card';
          this.undo.accept(
            r.headers,
            owner,
            name + ': ' + formatCount(count) + (count === 1 ? ' copy' : ' copies'),
            cardId,
          );
        }),
        map((r) => r.body!),
      );
  }

  removeCard(deckId: string, cardId: string, name = 'Card', seen?: SeenCard): Observable<void> {
    const owner = storedAuth('auth_username');
    return this.http
      .delete<void>(`${this.base}/${deckId}/cards/${cardId}`, {
        params: seenParams(seen),
        observe: 'response',
      })
      .pipe(
        tap((r) => this.undo.accept(r.headers, owner, name + ' removed', cardId)),
        map(() => undefined),
      );
  }

  /** The deck as a file in one list format; the response's Content-Disposition names it. */
  exportDeck(id: string, format: DeckExportFormat): Observable<HttpResponse<Blob>> {
    return this.http.get(`${this.base}/${encodeURIComponent(id)}/export`, {
      params: { format },
      responseType: 'blob',
      observe: 'response',
    });
  }

  importDeck(req: ImportDeckRequest): Observable<ImportDeckResult> {
    if (req.file) {
      const body = new FormData();
      body.append('file', req.file);
      const params: Record<string, string> = {};
      if (req.name) params['name'] = req.name;
      if (req.format) params['format'] = req.format;
      return this.http.post<ImportDeckResult>(this.base + '/import/file', body, { params });
    }
    return this.http.post<ImportDeckResult>(`${this.base}/import`, req);
  }

  analyzeSynergy(req: SynergyRequest): Observable<SynergyScore> {
    return this.http.post<SynergyScore>(`${this.base}/synergy`, req);
  }

  /** Scores a page of cards in one request instead of one per row. */
  /**
   * @param focus Themes the player asked to build around. Scoring without them answers a
   * different question, so the same card comes back with a different percentage than the
   * suggestion lists show — which is exactly what happened before this was passed through.
   */
  analyzeSynergyBatch(
    commanderOracleId: string,
    cardOracleIds: string[],
    focus: string[] = [],
  ): Observable<ScoredCardDto[]> {
    return this.http.post<ScoredCardDto[]>(`${this.base}/synergy/batch`, {
      commanderOracleId,
      cardOracleIds,
      focus,
    });
  }

  /**
   * Streams suggestion progress over Server-Sent Events so the panel can show stages and
   * reveal cards before the (slow) reason-grounding finishes. Uses `fetch` rather than
   * HttpClient because we need to read the response body incrementally; the JWT is attached
   * manually since the HttpClient interceptor does not run here. Emissions are marshalled
   * back into Angular's zone so OnPush change detection fires. Unsubscribe aborts the request.
   */
  getSuggestionsStream(req: DeckSuggestionsRequest): Observable<SuggestionStreamEvent> {
    return new Observable<SuggestionStreamEvent>((subscriber) => {
      const controller = new AbortController();
      // Never another tab's account: this stream is signed by hand.
      const { token, username: account } = this.page.session();

      const emit = (ev: SuggestionStreamEvent) => this.zone.run(() => subscriber.next(ev));

      const parseFrame = (frame: string): SuggestionStreamEvent | null => {
        let event = 'message';
        const dataLines: string[] = [];
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) return null;
        let payload: unknown;
        try {
          payload = JSON.parse(dataLines.join('\n'));
        } catch {
          return null;
        }
        if (event === 'stage') {
          const p = payload as { label: string; step: number; total: number };
          return { type: 'stage', label: p.label, step: p.step, total: p.total };
        }
        if (event === 'cards') return { type: 'cards', data: payload as DeckSuggestionsDto };
        if (event === 'final') return { type: 'final', data: payload as DeckSuggestionsDto };
        if (event === 'error')
          return { type: 'error', message: sseErrorMessage(payload, 'Failed') };
        return null;
      };

      (async () => {
        try {
          const resp = await fetch(`${this.base}/suggestions/stream`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'text/event-stream',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(req),
            signal: controller.signal,
          });

          if (!resp.ok || !resp.body) {
            // This path uses fetch, so the auth interceptor never runs — mirror its
            // behaviour and log out on an expired session instead of a silent inline error.
            // Not where the page has since signed out, or shows another account.
            if (resp.status === 401 && token && this.page.owner() === ownerOf(() => token)) {
              this.zone.run(() =>
                this.store.dispatch(AuthActions.logout(true, account ?? undefined)),
              );
            }
            emit({ type: 'error', message: await streamFailure(resp, 'Request failed') });
            this.zone.run(() => subscriber.complete());
            return;
          }

          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          // Normalize CRLF/CR to LF: a proxy that rewrites line endings would otherwise
          // make the \n\n frame separator never match and no event would ever be delivered.
          const consumeFrames = (final: boolean) => {
            buffer = buffer.replace(/\r\n?/g, '\n');
            let sep: number;
            while ((sep = buffer.indexOf('\n\n')) >= 0) {
              const parsed = parseFrame(buffer.slice(0, sep));
              buffer = buffer.slice(sep + 2);
              if (parsed) emit(parsed);
            }
            // On close, flush a trailing frame the server didn't terminate with a blank
            // line — otherwise the last event (often the `final` result) is dropped.
            if (final && buffer.trim()) {
              const parsed = parseFrame(buffer);
              if (parsed) emit(parsed);
              buffer = '';
            }
          };
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            consumeFrames(false);
          }
          buffer += decoder.decode(); // flush any bytes held by the streaming decoder
          consumeFrames(true);
          this.zone.run(() => subscriber.complete());
        } catch (err) {
          if (controller.signal.aborted) {
            this.zone.run(() => subscriber.complete());
            return;
          }
          emit({ type: 'error', message: streamBroke(err, 'Stream failed') });
          this.zone.run(() => subscriber.complete());
        }
      })();

      return () => controller.abort();
    });
  }

  getManaFineTune(req: ManaFineTuneRequest): Observable<ManaFineTuneDto> {
    return this.http.post<ManaFineTuneDto>(`${this.base}/mana-tune`, req);
  }

  // Printings loading lives in PrintingsService — one cache, one endpoint owner.

  getCardByName(name: string): Observable<CardDto | null> {
    const n = encodeURIComponent(name);
    return this.http.get<CardDto>(`/api/cards/by-name?name=${n}`).pipe(catchError(() => of(null)));
  }

  aiBuildDeck(
    deckId: string,
    commanderOracleId: string,
    bracket: number = 3,
    priceRange: string = 'any',
    includeSideboard: boolean = false,
    includeMaybeboard: boolean = false,
  ): Observable<{
    cardsAdded: number;
    sideboardAdded: number;
    maybeboardAdded: number;
    cardsSkipped: number;
  }> {
    return this.http.post<{
      cardsAdded: number;
      sideboardAdded: number;
      maybeboardAdded: number;
      cardsSkipped: number;
    }>(`${this.base}/${deckId}/ai-build`, {
      commanderOracleId,
      bracket,
      priceRange,
      includeSideboard,
      includeMaybeboard,
    });
  }
}
