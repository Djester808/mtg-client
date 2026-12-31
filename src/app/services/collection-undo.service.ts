import { countDeadline, CountWrites } from './count-writes.service';
import { injectCollectionWrite } from '../store/collection/collection-write';
import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { catchError, defer, finalize, Observable, of, Subject, switchMap, take, tap } from 'rxjs';
import { storedAuth } from './auth-storage';
import { CollectionOwnershipService } from './collection-ownership.service';
import { describeHttpError } from '../utils/http-error.utils';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { AppState } from '../store';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { sessionChanges } from '../store/session-boundary';
export interface CollectionUndoOffer {
  token: string;
  deckRowId?: string;
  rowId?: string;
  expires: number;
  collections: string[];
  kind: string;
  owner: string;
  /** What the banner says instead of the generic sentence, e.g. which collection was deleted. */
  label?: string;
  /** What the banner says once the undo lands, instead of the sentence for its kind. */
  undoneLabel?: string;
}
@Injectable({ providedIn: 'root' })
export class CollectionUndoService {
  private readonly trackWrite = injectCollectionWrite();
  private readonly store = inject(Store<AppState>, { optional: true });
  private readonly writes = inject(CountWrites);
  private readonly http = inject(HttpClient);
  private readonly ownership = inject(CollectionOwnershipService);
  readonly offer = signal<CollectionUndoOffer | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  /** What the banner says for a moment after an undo lands, e.g. "Bulk edit undone." */
  readonly notice = signal('');
  /** DeckEffects subscribes to the cold restore in the same lane as the row writes. */
  readonly deckUndos = new Subject<{
    deckId: string;
    restore: Observable<void>;
    rowId?: string;
  }>();
  readonly completed = new Subject<string[]>();
  private readonly additions = signal<CollectionUndoOffer[]>([]);
  private waiting = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly lastAdds = computed(() => {
    const map = new Map<string, CollectionUndoOffer>();
    for (const offer of this.additions()) map.set(offer.owner + '|' + offer.collections[0], offer);
    return map;
  });
  constructor() {
    // A session change drops a restore still waiting in its lane, so nothing else frees it.
    const actions = inject(ScannedActionsSubject, { optional: true });
    if (actions)
      sessionChanges(actions)
        .pipe(takeUntilDestroyed())
        .subscribe(() => {
          this.writes.resetSession();
          if (!this.waiting) return;
          this.waiting = false;
          this.busy.set(false);
        });
  }
  accept(
    headers: HttpHeaders,
    owner: string | null,
    label?: string,
    deckRowId?: string,
    rowId?: string,
  ): void {
    const token = headers.get('X-Compleat-Undo'),
      expires = Date.parse(headers.get('X-Compleat-Undo-Expires') ?? '');
    if (
      !owner ||
      owner !== storedAuth('auth_username') ||
      !token ||
      !Number.isFinite(expires) ||
      expires <= Date.now()
    )
      return;
    const offer = {
      token,
      expires,
      collections: (headers.get('X-Compleat-Undo-Collections') ?? '').split(',').filter(Boolean),
      kind: headers.get('X-Compleat-Undo-Kind') ?? 'edit',
      owner,
      label,
      deckRowId,
      ...(rowId && { rowId }),
    };
    if (!offer.collections.length) return;
    this.show(offer);
    if (offer.kind === 'add')
      this.additions.update((rows) =>
        [...rows.filter((r) => r.owner === owner && r.expires > Date.now()), offer].slice(-100),
      );
  }
  /** Shows the banner for an offer, for at most five seconds. */
  show(offer: CollectionUndoOffer): void {
    if (offer.expires <= Date.now()) return;
    this.error.set('');
    this.clearNotice();
    this.offer.set(offer);
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => {
        if (this.offer()?.token === offer.token) this.offer.set(null);
      },
      Math.min(5000, offer.expires - Date.now()),
    );
  }
  /** Hides the banner; for a surface that offers the same Undo itself (the import sheet). */
  hide(): void {
    clearTimeout(this.timer);
    this.offer.set(null);
    this.clearNotice();
  }
  private clearNotice(): void {
    clearTimeout(this.noticeTimer);
    this.notice.set('');
  }
  /** Says what the undo put back, for four seconds, in the banner that offered it. */
  private announce(offer: CollectionUndoOffer): void {
    const kinds: Record<string, string> = { move: 'Move undone.', remove: 'Removal undone.' };
    this.notice.set(offer.undoneLabel ?? kinds[offer.kind] ?? 'Change undone.');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 4000);
  }
  lastAdd(collection: string): CollectionUndoOffer | null {
    const offer = this.lastAdds().get(storedAuth('auth_username') + '|' + collection);
    return offer && offer.expires > Date.now() ? offer : null;
  }
  /** `settled` hears whether this undo landed, for a caller that keeps its own offer. */
  undo(offer: CollectionUndoOffer, settled?: (undone: boolean) => void): void {
    if (this.busy() || offer.owner !== storedAuth('auth_username')) return;
    this.busy.set(true);
    this.error.set('');
    clearTimeout(this.timer);
    if (offer.rowId || (offer.deckRowId && this.deckUndos.observed)) {
      const restore = defer(() => {
        this.waiting = false;
        // A second edit can finish while Undo waits. Only its own row can
        // supersede this token: the server rejects an older after-image.
        const latest = this.offer();
        const target =
          latest &&
          latest.deckRowId === offer.deckRowId &&
          latest.rowId === offer.rowId &&
          latest.owner === offer.owner &&
          latest.collections[0] === offer.collections[0]
            ? latest
            : offer;
        return this.restore(target, settled);
      });
      this.waiting = true;
      if (offer.rowId)
        this.writes.undo(offer.collections[0], () => restore, offer.rowId).subscribe();
      else this.deckUndos.next({ deckId: offer.collections[0], restore, rowId: offer.deckRowId });
      return;
    }
    this.restore(offer, settled).subscribe();
  }

  private restore(offer: CollectionUndoOffer, settled?: (undone: boolean) => void) {
    const rowId = offer.rowId ?? offer.deckRowId;
    const request = this.http.post<void>(
      '/api/collections/undo/' + encodeURIComponent(offer.token),
      {},
    );
    const name =
      rowId && this.store
        ? this.store.select((state: AppState) => {
            const page = offer.deckRowId
              ? state.deck?.activeDeck
              : state.collection?.activeCollection;
            return page?.cards?.find((row) => row.id === rowId)?.cardDetails?.name;
          })
        : of(undefined);
    return name.pipe(
      take(1),
      switchMap((cardName) => (rowId ? request.pipe(countDeadline<void>(cardName)) : request)),
      this.trackWrite(...offer.collections),
      finalize(() => this.busy.set(false)),
      tap({
        next: () => {
          this.offer.set(null);
          this.additions.update((rows) => rows.filter((r) => r.token !== offer.token));
          this.ownership.invalidate();
          this.announce(offer);
          this.completed.next(offer.collections);
          settled?.(true);
        },
        error: (e) => {
          this.offer.set(null);
          this.additions.update((rows) => rows.filter((r) => r.token !== offer.token));
          this.error.set(describeHttpError(e, 'Undo could not be completed safely.'));
          if (rowId && (e.status === 504 || e.status === 0)) this.completed.next(offer.collections);
          settled?.(false);
        },
      }),
      // The banner reports the error. Read again even after a lost response.
      catchError(() => of(undefined)),
    );
  }
}
