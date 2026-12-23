import { injectCollectionWrite } from '../store/collection/collection-write';
import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { finalize, Subject } from 'rxjs';
import { storedAuth } from './auth-storage';
import { CollectionOwnershipService } from './collection-ownership.service';
import { describeHttpError } from '../utils/http-error.utils';
export interface CollectionUndoOffer {
  token: string;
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
  private readonly http = inject(HttpClient);
  private readonly ownership = inject(CollectionOwnershipService);
  readonly offer = signal<CollectionUndoOffer | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  /** What the banner says for a moment after an undo lands, e.g. "Bulk edit undone." */
  readonly notice = signal('');
  readonly completed = new Subject<string[]>();
  private readonly additions = signal<CollectionUndoOffer[]>([]);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly lastAdds = computed(() => {
    const map = new Map<string, CollectionUndoOffer>();
    for (const offer of this.additions()) map.set(offer.owner + '|' + offer.collections[0], offer);
    return map;
  });
  accept(headers: HttpHeaders, owner: string | null, label?: string): void {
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
    this.http
      .post<void>('/api/collections/undo/' + encodeURIComponent(offer.token), {})
      .pipe(
        this.trackWrite(...offer.collections),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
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
          settled?.(false);
        },
      });
  }
}
