import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ScannedActionsSubject, Store } from '@ngrx/store';
import { ofType } from '@ngrx/effects';
import { Observable, Subscription, switchMap, of } from 'rxjs';
import { DeckApiService, DeckDto, DeckFolder } from '../../services/deck-api.service';
import { AppState } from '../../store';
import { DeckActions } from '../../store/deck/deck.actions';
import { ToastService } from '../../services/toast.service';
import { selectDeckLoading, selectDecks } from '../../store/deck/deck.selectors';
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
function visible(
  decks: DeckDto[],
  folder: string,
  query: string,
  sort: string,
  folders: DeckFolder[],
) {
  const term = query.trim().toLowerCase();
  const matches = decks.filter(
    (d) =>
      (!folder || d.folderId === folder) &&
      (!term ||
        [d.name, d.commanderName, d.secondaryCommanderName, d.format].some((s) =>
          s?.toLowerCase().includes(term),
        )),
  );
  if (sort !== 'manual') return matches.sort((a, b) => compare(a, b, sort));
  if (folder || !folders.length) return matches;
  // A newly created deck may be its folder's first row. Keep the server order
  // within groups and use the folder list to place even a previously empty group.
  const positions = new Map(folders.map((f, i) => [f.id, i]));
  const position = (deck: DeckDto) => positions.get(deck.folderId ?? '') ?? -1;
  return matches.sort((a, b) => position(a) - position(b));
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
  private readonly toast = inject(ToastService);
  private readonly loading = this.store.selectSignal(selectDeckLoading);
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
  readonly shown = computed(() =>
    visible(this.decks(), this.folder(), this.query(), this.sort(), this.folders()),
  );
  readonly manual = computed(() => this.sort() === 'manual' && !this.query().trim());
  // One order per folder, including the unfiled group. Index once per list change.
  private readonly groups = computed(() => {
    const byFolder = new Map<string | null, DeckDto[]>();
    const byId = new Map<string, DeckDto[]>();
    if (this.manual())
      for (const deck of this.shown()) {
        const folder = deck.folderId ?? null;
        const group = byFolder.get(folder) ?? [];
        group.push(deck);
        byFolder.set(folder, group);
        byId.set(deck.id, group);
      }
    return byId;
  });

  group(id: string): DeckDto[] {
    return this.groups().get(id) ?? [];
  }

  readonly busy = signal(false);
  readonly failed = signal(false);
  /** A folder read is in flight: the failure panel stays up, busy, until it settles. */
  readonly reading = signal(false);
  readonly message = signal('');
  readonly error = signal('');
  readonly find = signal('');
  readonly results = computed(() =>
    this.folders().filter((f) => f.name.toLowerCase().includes(this.find().trim().toLowerCase())),
  );

  private folderRead?: Subscription;
  private destroyed = false;

  constructor() {
    this.destroy.onDestroy(() => (this.destroyed = true));
    const actions = inject(ScannedActionsSubject, { optional: true });
    // Only the server knows where the unranked decks sorted by updatedAt end
    // and saved positions begin. DeckEffects already restarts an active read.
    actions?.pipe(ofType(DeckActions.updateDeckMetaSuccess), takeUntilDestroyed()).subscribe(() => {
      if (!this.loading()) this.store.dispatch(DeckActions.loadDecks());
    });
    actions
      ?.pipe(
        ofType(DeckActions.createDeckSuccess, DeckActions.createDeckFailure),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if ('deck' in result) this.search('');
        else if (result.error === 'Folder not found') this.loadFolders();
      });
  }

  // A write supersedes any older snapshot, even if a following deck move fails.
  private foldersChanged(folders: DeckFolder[]) {
    this.folders.set(folders);
    if (this.folderRead && !this.folderRead.closed) this.loadFolders();
  }

  loadFolders() {
    this.folderRead?.unsubscribe();
    this.reading.set(true);
    this.folderRead = this.api
      .deckFolders()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (folders) => {
          this.reading.set(false);
          this.failed.set(false);
          this.folders.set(folders);
          const saved = localStorage.getItem('deck-folder');
          // A refresh can invalidate the selection while explaining why the save failed.
          this.setFolder(folders.find((f) => f.id === saved)?.id ?? '');
        },
        error: () => {
          this.reading.set(false);
          this.failed.set(true);
        },
      });
  }

  /** A line about the last write or drop belongs to the view it was said in. */
  private clearNotice() {
    this.message.set('');
    this.error.set('');
  }

  search(query: string) {
    if (query !== this.query()) this.clearNotice();
    this.query.set(query);
  }

  choose(id: string) {
    if (id !== this.folder()) this.clearNotice();
    this.setFolder(id);
  }

  private setFolder(id: string) {
    this.folder.set(id);
    localStorage.setItem('deck-folder', id);
  }

  sortBy(sort: string) {
    this.clearNotice();
    this.sort.set(sort);
    localStorage.setItem('deck-sort', sort);
  }

  private write<T>(
    request: Observable<T>,
    done: (value: T) => void,
    options: {
      toastError?: boolean;
      order?: 'deck' | 'folder';
      failed?: (missing: boolean) => void;
    } = {},
  ) {
    if (this.busy()) return;
    this.clearNotice();
    this.busy.set(true);
    // Navigation ends the view's lifetime, but the server still needs the write.
    request.subscribe({
      next: (value) => {
        if (this.destroyed) return;
        this.busy.set(false);
        done(value);
      },
      error: (err) => {
        if (this.destroyed) return;
        this.busy.set(false);
        const conflict = err.status === 409;
        const message = describeHttpError(err, 'Could not save. Try again.');
        const missing = err.status === 404 && message === 'Folder not found';
        const stale = conflict && options.order === 'folder';
        if (missing || stale) this.loadFolders();
        const orderConflict = conflict && options.order === 'deck';
        if (orderConflict || missing) this.store.dispatch(DeckActions.loadDecks());
        options.failed?.(missing);
        const text = orderConflict
          ? 'Your decks changed, so the move was not saved. Try again.'
          : stale
            ? 'Your folders changed. Try again.'
            : message;
        if (options.toastError) this.toast.error(text);
        else this.error.set(text);
      },
    });
  }

  private reload(message: string) {
    this.toast.show(message, 'success');
    this.store.dispatch(DeckActions.loadDecks());
  }

  duplicate(deck: DeckDto) {
    this.write(
      this.api.duplicateDeck(deck.id),
      (copy) => this.reload('Created ' + copy.name + '.'),
      { toastError: true },
    );
  }

  reorder(deck: DeckDto, to: number, afterMove?: () => void) {
    const items = this.group(deck.id);
    const from = items.indexOf(deck);
    if (from < 0 || to < 0 || to >= items.length || to === from) return;
    const folder = deck.folderId ?? null;
    const next = moved(items, from, to);
    const all = this.decks();
    this.write(
      this.api.orderDecks(
        next.map((d) => d.id),
        items.map((d) => d.id),
        folder,
      ),
      () => {
        const message = deck.name + ' moved to position ' + (to + 1) + ' of ' + items.length + '.';
        this.message.set(message);
        // Cancel an older GET through the load effect's switchMap. Never replay stale summaries.
        if (this.loading() || this.decks() !== all) this.store.dispatch(DeckActions.loadDecks());
        else {
          let index = 0;
          const decks = all.map((d) => ((d.folderId ?? null) === folder ? next[index++] : d));
          this.store.dispatch(DeckActions.loadDecksSuccess({ decks }));
        }
        afterMove?.();
      },
      { order: 'deck', failed: afterMove, toastError: true },
    );
  }

  orderFolder(delta: number) {
    const folders = this.folders();
    const from = folders.findIndex((f) => f.id === this.folder());
    const to = from + delta;
    if (from < 0 || to < 0 || to >= folders.length) return;
    const next = moved(folders, from, to);
    this.write(
      this.api.orderFolders(next.map((f) => f.id)),
      () => {
        this.foldersChanged(next);
        this.reload('Folder order saved.');
      },
      { order: 'folder' },
    );
  }

  move(deck: DeckDto, id: string, close: () => void) {
    this.write(this.api.updateDeck(deck.id, { folderId: id || null }), () => {
      this.reload('Moved ' + deck.name + '.');
      close();
    });
  }

  saveFolder(name: string, rename: boolean, deck: DeckDto | null, done: (retry: boolean) => void) {
    const id = rename ? this.folder() : '';
    let created = false;
    const save = this.api.saveFolder(name.trim(), id).pipe(
      switchMap((folder) => {
        created = !id;
        if (!this.destroyed) {
          const rows = this.folders();
          this.foldersChanged(
            id
              ? rows.map((f) => (f.id === id ? folder : f))
              : [...rows.filter((f) => f.id !== folder.id), folder],
          );
        }
        return deck ? this.api.updateDeck(deck.id, { folderId: folder.id }) : of(null);
      }),
    );
    this.write(
      save,
      () => {
        if (deck) this.reload('Moved ' + deck.name + '.');
        else this.toast.show(id ? 'Folder renamed.' : 'Folder created.', 'success');
        done(false);
      },
      {
        failed: (missing) => {
          if (created || missing) done(true);
        },
      },
    );
  }

  deleteFolder(done: (retry: boolean) => void) {
    const id = this.folder();
    this.write(
      this.api.deleteFolder(id),
      () => {
        this.setFolder('');
        this.foldersChanged(this.folders().filter((f) => f.id !== id));
        this.reload('Folder deleted. Your decks are still in All.');
        done(false);
      },
      {
        failed: (missing) => {
          if (missing) done(true);
        },
      },
    );
  }
}
