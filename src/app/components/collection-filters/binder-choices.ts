import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, of, switchMap, timer } from 'rxjs';
import { CollectionApiService } from '../../services/collection-api.service';
import { SEARCH_TYPE_CHIPS } from '../filter-chips/filter-chip-sets';
import { FilterChip } from '../filter-chips/filter-chips.component';

/** One panel lifetime. No query or page response can populate another binder's choices. */
@Injectable()
export class BinderChoices {
  private readonly api = inject(CollectionApiService);
  private work?: Subscription;
  private id = '';
  readonly tags = signal<string[]>([]);
  readonly types = signal<FilterChip[]>([]);
  readonly unavailable = signal(false);

  open(id: string, prefix: string): void {
    this.close();
    this.id = id;
    this.lookup(prefix, of(0));
  }

  prefix(prefix: string): void {
    if (this.id) this.lookup(prefix, timer(200));
  }

  close(): void {
    this.work?.unsubscribe();
    this.id = '';
    this.tags.set([]);
    this.types.set([]);
    this.unavailable.set(false);
  }

  private lookup(prefix: string, start: Observable<number>): void {
    this.work?.unsubscribe();
    this.tags.set([]);
    this.unavailable.set(false);
    this.work = start.pipe(switchMap(() => this.api.filterChoices(this.id, prefix))).subscribe({
      next: ({ types, tags }) => {
        // Keep familiar chips in shared order without dropping server types such as Battle.
        const extra = new Set(types);
        const known = SEARCH_TYPE_CHIPS.filter((chip) => extra.delete(chip.code));
        this.types.set([...known, ...Array.from(extra, (code) => ({ code, label: code }))]);
        this.tags.set(tags);
      },
      error: () => this.unavailable.set(true),
    });
  }
}
