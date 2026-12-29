import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subscription, of, switchMap, timer } from 'rxjs';
import { CollectionApiService, CollectionChoices } from '../../services/collection-api.service';
import { loadFailure } from '../../utils/http-error.utils';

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
    if (!this.waiting()) this.held = true;
  }

  private last?: { id: string; data: CollectionChoices };
  readonly data = signal<CollectionChoices | undefined>(undefined);
  readonly tags = signal<string[]>([]);
  readonly unavailable = signal(false);
  /** Why the last lookup failed; empty when the server gave no general reason. */
  readonly reason = signal('');

  /** Only the uncached opening hides facets. A tag search never hides its own field. */
  readonly waiting = signal(false);
  readonly loading = signal(false);
  readonly tagStatus = computed(() => {
    if (this.loading()) return 'Loading tags…';
    if (this.unavailable()) return ['Could not load tags.', this.reason()].join(' ').trim();
    return this.tags().length === 8 ? 'Type to find more tags' : '';
  });
  readonly initialTags = signal<string[] | undefined>(undefined);

  open(id: string): void {
    this.close();
    this.id = id;
    this.data.set(this.last?.id === id ? this.last.data : undefined);
    this.waiting.set(!this.data());
    this.lookup('', of(0));
  }

  prefix(prefix: string): void {
    if (this.id) this.lookup(prefix, timer(200));
  }

  close(): void {
    this.work?.unsubscribe();
    this.id = '';
    this.held = false;
    this.waiting.set(false);
    this.data.set(undefined);
    this.initialTags.set(undefined);
    this.loading.set(false);
    this.tags.set([]);
    this.unavailable.set(false);
  }

  private lookup(prefix: string, start: Observable<number>): void {
    this.work?.unsubscribe();
    this.tags.set([]);
    this.unavailable.set(false);
    this.loading.set(true);
    this.work = start.pipe(switchMap(() => this.api.filterChoices(this.id, prefix))).subscribe({
      next: (data) => {
        this.waiting.set(false);
        const { tags } = data;
        this.loading.set(false);
        // Even the blank prefix returns at most eight tags. Refresh those suggestions
        // independently so a held form can still populate its Tag menu.
        if (!this.held && prefix && !this.data()) this.data.set({ ...data, tags: [] });
        if (!prefix) {
          this.initialTags.set(tags);
          this.last = { id: this.id, data };
          if (!this.held) this.data.set(data);
        }
        this.tags.set(tags);
      },
      error: (err) => {
        this.reason.set(loadFailure(err).message);
        this.waiting.set(false);
        this.loading.set(false);
        if (!prefix && !this.held) this.data.set(undefined);
        this.unavailable.set(true);
      },
    });
  }
}
