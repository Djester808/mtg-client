import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { Subject, takeUntil, tap } from 'rxjs';
import { selectUsername } from '../store/auth/auth.selectors';
import { describeHttpError } from '../utils/http-error.utils';

export interface StorageLocation {
  id: string;
  name: string;
}

/**
 * Private to one signed-in account. An old list or create response must not reach a new account.
 * Keyed on the user, not the token: a silent refresh swaps the token every 15 minutes for the
 * same account, and must not drop the list, close an open picker or cancel its create (#430).
 */
@Injectable({ providedIn: 'root' })
export class StorageLocationsService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = '/api/storage-locations';
  private readonly changed = new Subject<void>();
  readonly sessionChanged = this.changed.asObservable();
  readonly list = signal<StorageLocation[] | null>(null);
  readonly error = signal('');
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

  load(force = false) {
    if (this.loading() || (!force && this.list())) return;
    this.loading.set(true);
    this.error.set('');
    this.http
      .get<StorageLocation[]>(this.endpoint)
      .pipe(takeUntil(this.changed))
      .subscribe({
        next: (items) => {
          this.list.set(items);
          this.loading.set(false);
        },
        error: (error) => {
          this.list.set(null);
          this.error.set(describeHttpError(error, 'Locations could not load.'));
          this.loading.set(false);
        },
      });
  }

  create(name: string) {
    return this.http.post<StorageLocation>(this.endpoint, { name }).pipe(
      takeUntil(this.changed),
      tap((item) =>
        this.list.update((list) =>
          [...(list ?? []).filter((x) => x.id !== item.id), item].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        ),
      ),
    );
  }
}
