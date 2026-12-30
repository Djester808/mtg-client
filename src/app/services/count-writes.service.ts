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
  timeout,
} from 'rxjs';
import {
  AddCardToCollectionRequest,
  CollectionCardDto,
  CollectionSummary,
  UpdateCollectionCardRequest,
} from '../models/card.models';
import { finishTotal } from '../models/card-finishes';
import { seenCard, SeenCard } from '../utils/seen-cards';
import { neverReachedApi } from '../utils/http-error.utils';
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

/** 20 s for one request, counted from subscription, so a wait in the queue is free.
 * Each request has its own: a slow server is not cut off halfway through an edit. */
function deadline<T>(detail: string) {
  return timeout<T, Observable<never>>({
    first: 20_000,
    with: () => throwError(() => new HttpErrorResponse({ status: 504, error: { detail } })),
  });
}

/** For a request that writes: it may have arrived. */
export function countDeadline<T>(name = 'The card') {
  return deadline<T>(name + ' may have changed. The server did not reply.');
}

function sameCounts(a: SeenCard, b: SeenCard) {
  return (
    a.quantity === b.quantity &&
    a.quantityFoil === b.quantityFoil &&
    a.quantityEtched === b.quantityEtched
  );
}

const gone = 'Card removed on another device.';
// The reader's own queued removal or move took the row.
const taken = 'Card is no longer here. Change not saved.';
const refused = 'Count changed again on another device. Change not saved.';
function failure(detail: string) {
  return throwError(() => new HttpErrorResponse({ status: 409, error: { detail } }));
}

/** Row writes and Undo share one order per collection. Confirmed rows live only
 * until the queue drains. An uncertain result requires a read even after that. */
@Injectable({ providedIn: 'root' })
export class CountWrites {
  private readonly queues = new Map<string, Queue>();

  // An Undo returns 204. A lost response may mean either the old counts or the
  // requested counts. Remember those possibilities even if the queue drains.
  private readonly uncertain = new Map<string, SeenCard[]>();

  resetSession() {
    this.uncertain.clear();
  }

  /** A page read settles a lost write, unless the row still has the counts from before it:
   * the write may yet arrive. An entry whose row is never read or pressed again costs nothing. */
  reloaded(id: string, rows: readonly CollectionCardDto[] = []) {
    if (this.queues.has(id)) return;
    for (const row of rows) {
      const before = this.uncertain.get(row.id)?.[0];
      if (!before || !sameCounts(before, seenCard(row))) this.uncertain.delete(row.id);
    }
  }

  /** `possible` is the counts before the write, then the counts it asked for. */
  private lost(queue: Queue, cardId: string, error: unknown, possible: SeenCard[] = []) {
    if (error instanceof HttpErrorResponse && (error.status === 504 || neverReachedApi(error))) {
      queue.rows.delete(cardId);
      const earlier = this.uncertain.get(cardId) ?? [];
      this.uncertain.set(cardId, possible.length ? [...earlier, ...possible] : []);
    }
  }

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

  undo(id: string, restore: () => Observable<void>, rowId?: string) {
    return this.run(id, (q) =>
      restore().pipe(
        tap(() => {
          q.rows.clear();
          if (rowId) this.uncertain.set(rowId, []);
          q.restored = true;
        }),
      ),
    );
  }

  /** Adding copies is already relative on the server. Order it with replacements. */
  add<T extends CollectionCardDto>(
    id: string,
    save: () => Observable<T>,
    request: AddCardToCollectionRequest,
    rows: readonly CollectionCardDto[] = [],
  ) {
    const before = rows.find(
      (row) =>
        row.oracleId === request.oracleId &&
        row.scryfallId === request.scryfallId &&
        (row.board ?? 'main') === (request.board ?? 'main') &&
        (row.language ?? 'en') === (request.language ?? 'en'),
    );
    return this.run(id, (q) =>
      save().pipe(
        countDeadline<T>(before?.cardDetails?.name),
        tap({
          next: (row) => {
            q.rows.set(row.id, row);
            this.uncertain.delete(row.id);
          },
          error: (error) => {
            if (before) this.lost(q, before.id, error);
          },
        }),
      ),
    );
  }

  /** Keep a bulk confirmation tied to the exact rows shown when it opened. */
  bulk<T>(id: string, save: () => Observable<T>) {
    return this.run(id, () => save().pipe(countDeadline<T>('The selection')));
  }

  /** A move is absolute. Never replay it on a refusal or move a different row after a fold. */
  move<T>(
    id: string,
    cardId: string,
    name: string,
    save: (confirmed?: SeenCard) => Observable<T>,
    remaining: (reply: T) => CollectionCardDto | null,
  ) {
    return this.run(id, (queue) => {
      const row = queue.rows.get(cardId);
      if (row === null) return failure(name + ' is no longer here. Nothing moved.');
      return save(row ? seenCard(row) : undefined).pipe(
        countDeadline<T>(name),
        tap({
          error: (error) => this.lost(queue, cardId, error),
          next: (reply) => {
            const after = remaining(reply);
            this.uncertain.delete(cardId);
            queue.rows.set(cardId, after?.id === cardId ? after : null);
            if (after) queue.rows.set(after.id, after);
            if (after?.id !== cardId) queue.removed.add(cardId);
          },
        }),
      );
    });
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
      const unknown = this.uncertain.get(before.id);
      const name = before.cardDetails?.name;
      const unsent = `The change to ${name ?? 'the card'} was not saved. The server did not reply.`;
      const read = (source: Observable<CollectionCardDto | undefined>) =>
        source.pipe(deadline<CollectionCardDto | undefined>(unsent));
      const send = (
        row: CollectionCardDto | undefined | null,
        retry = false,
        external = false,
      ): Observable<Saved> => {
        // After a lost write or an Undo the reader may have taken the row away themselves.
        if (!row) return failure(unknown ? taken : gone);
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
          toast.show(
            external
              ? 'Count changed on another device. No copies left in this finish.'
              : 'No copies left in this finish.',
          );
          return of({ card: row });
        }
        const update = {
          ...request,
          quantity,
          quantityFoil,
          ...(etched || request?.quantityEtched != null ? { quantityEtched } : {}),
          seen,
        };
        const possible = [seen, { ...seen, quantity, quantityFoil, quantityEtched }];
        const write = finishTotal({ quantity, quantityFoil, quantityEtched })
          ? writer.put(update)
          : writer.remove(seen);
        return write.pipe(
          countDeadline<Saved>(name),
          tap({ error: (error) => this.lost(queue, row.id, error, possible) }),
          tap(({ card, removedIds }) => {
            for (const id of removedIds ?? []) queue.rows.set(id, null);
            if (card) queue.rows.set(card.id, card);
            else {
              queue.rows.set(row.id, null);
              queue.removed.add(row.id);
            }
            if (external) toast.show('Count changed on another device.');
          }),
          catchError((err: HttpErrorResponse) => {
            if (err.status === 404) return failure(gone);
            if (
              err.status !== 409 ||
              err.error?.detail !== 'This card changed. Reload and try again.'
            )
              return throwError(() => err);
            if (retry) return failure(refused);
            return read(writer.read()).pipe(
              switchMap((fresh) =>
                send(
                  fresh,
                  true,
                  !sameCounts(seen, seenCard(fresh)) &&
                    !unknown?.some((s) => sameCounts(s, seenCard(fresh))),
                ),
              ),
            );
          }),
        );
      };
      const confirmed = queue.rows.get(before.id);
      // A prior fold or removal retired this id. Never transfer its edit to a survivor.
      // A copy added to a removed card is said to be lost, never dropped quietly.
      if (confirmed === null)
        return queue.removed.has(before.id) && (normal > 0 || foil > 0 || etched > 0)
          ? failure(taken)
          : EMPTY;
      const start = confirmed
        ? send(confirmed)
        : unknown || queue.restored
          ? read(writer.read()).pipe(
              switchMap((row) => {
                const external =
                  !!unknown?.length && !unknown.some((s) => sameCounts(s, seenCard(row)));
                return send(row, false, external);
              }),
            )
          : send(before);
      return start.pipe(tap(() => this.uncertain.delete(before.id)));
    });
  }
}
