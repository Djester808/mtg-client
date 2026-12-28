import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { Observable, switchMap, of } from 'rxjs';
import { DeckApiService, DeckDto, DeckFolder } from '../../services/deck-api.service';
import { AppState } from '../../store';
import { DeckActions } from '../../store/deck/deck.actions';
import { selectDecks } from '../../store/deck/deck.selectors';
import { describeHttpError } from '../../utils/http-error.utils';

const sorts = [
  { value: 'edited', label: 'Last edited' },
  { value: 'name', label: 'Name' },
  { value: 'high', label: 'Price: high to low', buttonLabel: 'Price (high)' },
  { value: 'low', label: 'Price: low to high', buttonLabel: 'Price (low)' },
  { value: 'manual', label: 'My order' },
];

function compare(a: DeckDto, b: DeckDto, sort: string): number {
  switch (sort) {
    case 'name':
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    case 'low':
    case 'high':
      if (a.priceUsd == null) return b.priceUsd == null ? 0 : 1;
      if (b.priceUsd == null) return -1;
      return sort === 'high' ? b.priceUsd - a.priceUsd : a.priceUsd - b.priceUsd;
    default:
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  }
}

/** Filtering always makes a copy. The store retains the server order for the next write. */
function visible(decks: DeckDto[], folder: string, query: string, sort: string) {
  const term = query.trim().toLowerCase();
  const matches = decks.filter(
    (d) =>
      (!folder || d.folderId === folder) &&
      (!term ||
        [d.name, d.commanderName, d.secondaryCommanderName, d.format].some((s) =>
          s?.toLowerCase().includes(term),
        )),
  );
  return sort === 'manual' ? matches : matches.sort((a, b) => compare(a, b, sort));
}

function moved<T>(items: T[], from: number, to: number) {
  const result = items.slice();
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

/** Scoped to the list. Only the view choices survive navigation on this device. */
@Injectable()
export class DeckListService {
  private readonly api = inject(DeckApiService);
  private readonly store = inject(Store<AppState>);
  private readonly destroy = inject(DestroyRef);
  readonly decks = this.store.selectSignal(selectDecks);
  readonly sorts = sorts;
  readonly sort = signal(
    sorts.find((o) => o.value === localStorage.getItem('deck-sort'))?.value ?? 'edited',
  );
  readonly query = signal('');
  readonly folders = signal<DeckFolder[]>([]);
  readonly folder = signal('');
  readonly selected = computed(() => this.folders().find((f) => f.id === this.folder()));
  readonly choices = computed(() => [{ id: '', name: 'All' }, ...this.folders()]);
  readonly shown = computed(() => visible(this.decks(), this.folder(), this.query(), this.sort()));
  readonly manual = computed(() => this.sort() === 'manual' && !this.query().trim());
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly find = signal('');
  readonly results = computed(() =>
    this.folders().filter((f) => f.name.toLowerCase().includes(this.find().trim().toLowerCase())),
  );

  loadFolders() {
    this.failed.set(false);
    this.api
      .deckFolders()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (folders) => {
          this.folders.set(folders);
          const saved = localStorage.getItem('deck-folder');
          this.choose(folders.find((f) => f.id === saved)?.id ?? '');
        },
        error: () => this.failed.set(true),
      });
  }

  choose(id: string) {
    this.folder.set(id);
    localStorage.setItem('deck-folder', id);
  }

  sortBy(sort: string) {
    this.sort.set(sort);
    localStorage.setItem('deck-sort', sort);
  }

  private write<T>(request: Observable<T>, done: (value: T) => void, conflict = false) {
    if (this.busy()) return;
    this.message.set('');
    this.error.set('');
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (value) => {
        this.busy.set(false);
        done(value);
      },
      error: (err) => {
        this.busy.set(false);
        if (conflict && err.status === 409) {
          this.reload('The decks changed.');
        } else this.error.set(describeHttpError(err, 'Could not save. Try again.'));
      },
    });
  }

  private reload(message: string) {
    this.message.set(message);
    this.store.dispatch(DeckActions.loadDecks());
  }

  duplicate(deck: DeckDto) {
    this.write(this.api.duplicateDeck(deck.id), (copy) =>
      this.reload('Created ' + copy.name + '.'),
    );
  }

  reorder(deck: DeckDto, to: number, afterMove?: () => void) {
    const items = this.shown();
    const from = items.indexOf(deck);
    if (!this.manual() || from < 0 || to < 0 || to >= items.length || to === from) return;
    const folder = this.folder();
    const next = moved(items, from, to);
    const all = this.decks();
    this.write(
      this.api.orderDecks(
        next.map((d) => d.id),
        items.map((d) => d.id),
        folder || null,
      ),
      () => {
        const message = deck.name + ' moved to position ' + (to + 1) + ' of ' + items.length + '.';
        // A concurrent delete or edit invalidates the captured summaries.
        if (this.decks() !== all) return this.reload(message);
        let index = 0;
        const decks = all.map((d) => (!folder || d.folderId === folder ? next[index++] : d));
        this.store.dispatch(DeckActions.loadDecksSuccess({ decks }));
        this.message.set(message);
        afterMove?.();
      },
      true,
    );
  }

  orderFolder(delta: number) {
    const folders = this.folders();
    const from = folders.findIndex((f) => f.id === this.folder());
    const to = from + delta;
    if (from < 0 || to < 0 || to >= folders.length) return;
    const next = moved(folders, from, to);
    this.write(this.api.orderFolders(next.map((f) => f.id)), () => this.folders.set(next));
  }

  move(deck: DeckDto, id: string, close: () => void) {
    this.write(this.api.updateDeck(deck.id, { folderId: id || null }), () => {
      close();
      this.reload('Moved ' + deck.name + '.');
    });
  }

  saveFolder(name: string, rename: boolean, deck: DeckDto | null, done: () => void) {
    const id = rename ? this.folder() : '';
    const save = this.api.saveFolder(name.trim(), id).pipe(
      switchMap((folder) => {
        if (id)
          this.folders.update((rows) =>
            rows.map((f) => (f.id === id ? { id, name: name.trim() } : f)),
          );
        else this.folders.update((rows) => [...rows, folder]);
        return deck ? this.api.updateDeck(deck.id, { folderId: folder.id }) : of(null);
      }),
    );
    this.write(save, () => {
      done();
      if (deck) this.reload('Moved ' + deck.name + '.');
    });
  }

  deleteFolder(done: () => void) {
    const id = this.folder();
    this.write(this.api.deleteFolder(id), () => {
      this.folders.update((rows) => rows.filter((f) => f.id !== id));
      this.choose('');
      done();
      this.reload('Folder deleted. Your decks are still in All.');
    });
  }
}
