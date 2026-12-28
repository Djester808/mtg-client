import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, of, switchMap, timer } from 'rxjs';
import { CollectionApiService, CollectionChoices } from '../../services/collection-api.service';

/** One panel lifetime. No query or page response can populate another binder's choices. */
@Injectable()
export class BinderChoices {
  private readonly api = inject(CollectionApiService);
  private work?: Subscription;
  private id = '';
  private held = false;

  /** Keep the current form under an in-progress press. A late refresh populates
   * the cache for the next opening without replacing the pressed button. */
  hold(): void {
    this.held = true;
  }

  private last?: { id: string; data: CollectionChoices };
  readonly data = signal<CollectionChoices | undefined>(undefined);
  readonly tags = signal<string[]>([]);
  readonly unavailable = signal(false);

  open(id: string, prefix: string): void {
    this.close();
    this.id = id;
    this.data.set(this.last?.id === id ? this.last.data : undefined);
    this.lookup(prefix, of(0));
  }

  prefix(prefix: string): void {
    if (this.id) this.lookup(prefix, timer(200));
  }

  close(): void {
    this.work?.unsubscribe();
    this.id = '';
    this.held = false;
    this.data.set(undefined);
    this.tags.set([]);
    this.unavailable.set(false);
  }

  private lookup(prefix: string, start: Observable<number>): void {
    this.work?.unsubscribe();
    this.tags.set([]);
    this.unavailable.set(false);
    this.work = start.pipe(switchMap(() => this.api.filterChoices(this.id, prefix))).subscribe({
      next: (data) => {
        const { tags } = data;
        // Prefix responses are suggestions only. Never replace the complete tag list with a subset.
        if (!this.held && prefix && !this.data()) this.data.set({ ...data, tags: [] });
        if (!prefix) {
          this.last = { id: this.id, data };
          if (!this.held) this.data.set(data);
        }
        this.tags.set(tags);
      },
      error: () => {
        if (!prefix && !this.held) this.data.set(undefined);
        this.unavailable.set(true);
      },
    });
  }
}
