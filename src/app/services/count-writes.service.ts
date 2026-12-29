import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Observable,
  BehaviorSubject,
  map,
  distinctUntilChanged,
  EMPTY,
  ReplaySubject,
  catchError,
  defer,
  finalize,
  of,
  switchMap,
  take,
  tap,
  throwError,
} from 'rxjs';
import {
  CollectionCardDto,
  CollectionSummary,
  UpdateCollectionCardRequest,
} from '../models/card.models';
import { finishTotal } from '../models/card-finishes';
import { seenCard, SeenCard } from '../utils/seen-cards';
import { ToastService } from './toast.service';

interface Saved {
  card: CollectionCardDto | null;
  summary?: CollectionSummary | null;
  removedIds?: string[];
  reload?: boolean;
  cardId?: string;
}
interface Writer {
  read: () => Observable<CollectionCardDto | undefined>;
  put: (request: UpdateCollectionCardRequest) => Observable<Saved>;
  remove: (seen: SeenCard) => Observable<Saved>;
}

interface Queue {
  tail: ReplaySubject<void>;
  rows: Map<string, CollectionCardDto | null>;
  restored: boolean;
  /** Ids a queued DELETE removed. An id folded into another row is not one. */
  removed: Set<string>;
}

const gone = 'Card removed on another device.';
const refused = 'Count changed again on another device. Change not saved.';
function failure(detail: string) {
  return throwError(() => new HttpErrorResponse({ status: 409, error: { detail } }));
}

/** PUT, DELETE and Undo share the same order. Keep replies only while another
 * edit is waiting. The first edit after the queue drains starts from its own page. */
@Injectable({ providedIn: 'root' })
export class CountWrites {
  private readonly queues = new Map<string, Queue>();

  private readonly changes = new BehaviorSubject<void>(undefined);
  /** A reload started before an edit cannot overwrite its answer. */
  busy(id: string) {
    return this.changes.pipe(
      map(() => this.queues.has(id)),
      distinctUntilChanged(),
    );
  }

  private run<T>(id: string, work: (queue: Queue) => Observable<T>): Observable<T> {
    return defer(() => {
      const previous = this.queues.get(id);
      const done = new ReplaySubject<void>(1);
      const queue = previous ?? {
        tail: done,
        rows: new Map<string, CollectionCardDto | null>(),
        restored: false,
        removed: new Set<string>(),
      };
      let started = false;
      let settled = false;
      const ready: Observable<void> = previous?.tail ?? of(undefined);
      queue.tail = done;
      this.queues.set(id, queue);
      if (!previous) this.changes.next();
      return ready.pipe(
        take(1),
        switchMap(() => {
          started = true;
          return work(queue);
        }),
        tap({ complete: () => (settled = true), error: () => (settled = true) }),
        finalize(() => {
          if (queue.tail === done) {
            this.queues.delete(id);
            this.changes.next();
          }
          // Cancellation (including logout) must not start the next queued request. A request
          // that never had its turn settles empty when the one ahead is cancelled.
          if (started && settled) done.next();
          done.complete();
        }),
      );
    });
  }

  undo(id: string, restore: () => Observable<void>) {
    return this.run(id, (q) =>
      restore().pipe(
        tap(() => {
          q.rows.clear();
          q.restored = true;
        }),
      ),
    );
  }

  /** Adding copies is already relative on the server. Order it with replacements. */
  add<T extends CollectionCardDto>(id: string, save: () => Observable<T>) {
    return this.run(id, (q) => save().pipe(tap((row) => q.rows.set(row.id, row))));
  }

  /** The difference belongs to the press. The absolute values and snapshot belong
   * to the last answer, even when a queued DELETE has become a PUT or vice versa. */
  edit(
    id: string,
    before: CollectionCardDto,
    request: UpdateCollectionCardRequest | undefined,
    writer: Writer,
    toast: ToastService,
  ) {
    const was = seenCard(before);
    const normal = (request?.quantity ?? 0) - was.quantity;
    const foil = (request?.quantityFoil ?? 0) - was.quantityFoil;
    const etched =
      (request ? (request.quantityEtched ?? was.quantityEtched) : 0) - was.quantityEtched;
    return this.run(id, (queue) => {
      const send = (
        row: CollectionCardDto | undefined | null,
        retry = false,
      ): Observable<Saved> => {
        if (!row) return failure(gone);
        queue.rows.set(row.id, row);
        const seen = seenCard(row);
        const quantity = Math.max(0, seen.quantity + normal);
        const quantityFoil = Math.max(0, seen.quantityFoil + foil);
        const quantityEtched = Math.max(0, seen.quantityEtched + etched);
        if (
          (normal || foil || etched) &&
          quantity === seen.quantity &&
          quantityFoil === seen.quantityFoil &&
          quantityEtched === seen.quantityEtched
        ) {
          toast.show('Count changed on another device. No copies left in this finish.');
          return of({ card: row });
        }
        const update = {
          ...request,
          quantity,
          quantityFoil,
          ...(etched || request?.quantityEtched != null ? { quantityEtched } : {}),
          seen,
        };
        const write = finishTotal({ quantity, quantityFoil, quantityEtched })
          ? writer.put(update)
          : writer.remove(seen);
        return write.pipe(
          tap(({ card, removedIds }) => {
            for (const id of removedIds ?? []) queue.rows.set(id, null);
            if (card) queue.rows.set(card.id, card);
            else {
              queue.rows.set(row.id, null);
              queue.removed.add(row.id);
            }
            if (retry) toast.show('Count changed on another device.');
          }),
          catchError((err: HttpErrorResponse) => {
            if (err.status === 404) return failure(gone);
            if (
              err.status !== 409 ||
              err.error?.detail !== 'This card changed. Reload and try again.'
            )
              return throwError(() => err);
            if (retry) return failure(refused);
            return writer.read().pipe(switchMap((fresh) => send(fresh, true)));
          }),
        );
      };
      const confirmed = queue.rows.get(before.id);
      // A prior fold or removal retired this id. Never transfer its edit to a survivor.
      // A copy added to a removed card is said to be lost, never dropped quietly.
      if (confirmed === null)
        return queue.removed.has(before.id) && (normal > 0 || foil > 0 || etched > 0)
          ? failure(`${gone} Change not saved.`)
          : EMPTY;
      if (confirmed) return send(confirmed);
      return queue.restored ? writer.read().pipe(switchMap((row) => send(row))) : send(before);
    });
  }
}
