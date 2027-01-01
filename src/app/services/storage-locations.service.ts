import { injectCollectionWrite } from '../store/collection/collection-write';
import { ALL_COLLECTIONS } from '../store/collection/collection.actions';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { Subject, takeUntil, tap } from 'rxjs';
import { selectUsername } from '../store/auth/auth.selectors';
import { loadFailure, LoadFailure } from '../utils/http-error.utils';

export interface StorageLocation {
  id: string;
  name: string;
}

/** Copies of every finish filed in one location (`GET /api/storage-locations/{id}/usage`). */
export interface StorageLocationUsage {
  cards: number;
}

/** A user keeps at most this many locations (`StorageLocation.MaxPerUser` in the API). */
export const LOCATION_CAP = 200;

/**
 * Private to one signed-in account. An old list or create response must not reach a new account.
 * Keyed on the user, not the token: a silent refresh swaps the token every 15 minutes for the
 * same account, and must not drop the list, close an open picker or cancel its create (#430).
 */
@Injectable({ providedIn: 'root' })
export class StorageLocationsService {
  private readonly trackWrite = injectCollectionWrite();
  private readonly http = inject(HttpClient);
  private readonly endpoint = '/api/storage-locations';
  private readonly changed = new Subject<void>();
  readonly sessionChanged = this.changed.asObservable();
  private readonly deleted = new Subject<string>();
  /** The id of each location this account deleted; its cards now have no location. */
  readonly removed = this.deleted.asObservable();
  readonly list = signal<StorageLocation[] | null>(null);
  readonly error = signal('');
  /** The last failure's reason alone, for a panel whose heading already says what failed. */
  readonly reason = signal('');
  /** The kind of the failed load `reason` words. */
  readonly failure = signal<LoadFailure | null>(null);
  readonly loading = signal(false);

  constructor() {
    inject(Store)
      .select(selectUsername)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.changed.next();
        this.loading.set(false);
        this.error.set('');
        this.list.set(null);
      });
  }

  /** `loaded` runs when the list arrives, for a Try again that has to place focus. */
  load(force = false, loaded?: () => void) {
    if (this.loading() || (!force && this.list())) return;
    this.loading.set(true);
    // The error stays until the answer: its panel stays up, so focus stays on its button.
    this.http
      .get<StorageLocation[]>(this.endpoint)
      .pipe(takeUntil(this.changed))
      .subscribe({
        next: (items) => {
          this.list.set(items);
          this.error.set('');
          this.loading.set(false);
          loaded?.();
        },
        error: (error) => {
          this.list.set(null);
          const failure = loadFailure(error);
          this.failure.set(failure);
          this.reason.set(failure.message);
          this.error.set(['Locations could not load.', this.reason()].join(' ').trim());
          this.loading.set(false);
        },
      });
  }

  create(name: string) {
    return this.http
      .post<StorageLocation>(this.endpoint, { name })
      .pipe(takeUntil(this.changed), tap(this.keep));
  }

  rename(id: string, name: string) {
    return this.http
      .put<StorageLocation>(`${this.endpoint}/${id}`, { name })
      .pipe(takeUntil(this.changed), tap(this.keep));
  }

  /** The cards a delete would clear the location from, read fresh for the confirm (MtgEngine#440). */
  usage(id: string) {
    return this.http
      .get<StorageLocationUsage>(`${this.endpoint}/${id}/usage`)
      .pipe(takeUntil(this.changed));
  }

  /** The server clears the location from every card row that named it, so pages showing it refetch. */
  remove(id: string) {
    return this.http.delete<void>(`${this.endpoint}/${id}`).pipe(
      this.trackWrite(ALL_COLLECTIONS),
      takeUntil(this.changed),
      tap(() => {
        this.list.update((list) => list && list.filter((x) => x.id !== id));
        this.deleted.next(id);
      }),
    );
  }

  /** Adds or replaces one location, keeping the list in name order. */
  private readonly keep = (item: StorageLocation) =>
    this.list.update((list) =>
      [...(list ?? []).filter((x) => x.id !== item.id), item].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    );
}
