import { Injectable, Injector, computed, inject, signal } from '@angular/core';
import { CollectionCardDto } from '../models/collection.models';
import { CardGroupMode, CardSection, bucket, section } from './card-grid-filter.service';
import { StorageLocationsService } from './storage-locations.service';

export type BinderGroup = CardGroupMode | 'location';

const ANY = { value: '', label: 'Any location' };
const NONE = { value: 'none', label: 'No location' };
const UNKNOWN = 'Location unavailable';

/** Private to the binder page. Decks, public lists and wishlists never request location names. */
@Injectable()
export class BinderLocations {
  private readonly injector = inject(Injector);
  readonly enabled = signal(false);
  readonly catalog = signal<StorageLocationsService | null>(null);
  readonly options = computed(() => {
    const boxes = this.catalog()?.list() ?? [];
    return [
      ANY,
      NONE,
      ...boxes.map(({ id, name }) => ({
        value: id,
        label: [ANY.label, NONE.label, UNKNOWN].includes(name) ? name + ' (saved)' : name,
      })),
    ];
  });
  private memo?: {
    rows: CollectionCardDto[];
    choices: ReadonlyArray<{ value: string; label: string }>;
    groups: CardSection[];
  };

  load(...loaded: [(() => void)?]) {
    if (!this.enabled()) return;
    const catalog = this.injector.get(StorageLocationsService);
    this.catalog.set(catalog);
    catalog.load(true, ...loaded);
  }

  label(id: string) {
    return this.options().find((item) => item.value === id)?.label ?? UNKNOWN;
  }

  sections(rows: CollectionCardDto[]) {
    const choices = this.options();
    if (this.memo?.rows === rows && this.memo.choices === choices) return this.memo.groups;
    const byId = bucket(rows, (item) => item.storageLocationId ?? NONE.value);
    const unfiled = byId.get(NONE.value);
    byId.delete(NONE.value);
    const groups: CardSection[] = [];
    // The API orders the catalog by location name. Keep rows in their existing sort order.
    for (const { value, label } of choices) {
      const cards = byId.get(value);
      if (cards) {
        groups.push(section(label, value, cards));
        byId.delete(value);
      }
    }
    // A stale id must never become unfiled, merge with a different box, or lose its cards.
    for (const [id, cards] of byId) groups.push(section(UNKNOWN, id, cards));
    if (unfiled) groups.push(section(NONE.label, NONE.value, unfiled));
    this.memo = { rows, choices, groups };
    return groups;
  }
}
