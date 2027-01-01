import { formatCount } from '../utils/format-count';
import { moveThroughSuggestions, placeSuggestions, suggestionRows } from './explore-suggestions';
import { exploreSheet, exploreSorts } from './explore-sheet';
import { readExploreAddress } from './explore-address';
import { keptAddress } from './kept-address';
import { CollectionFiltersComponent } from '../components/collection-filters/collection-filters.component';
import { HostSheet } from '../components/collection-filters/filter-tokens';
import { BreakpointsService } from '../shared/breakpoints.service';
import { SelectMenuComponent } from '../components/select-menu/select-menu.component';
import { SearchInputComponent } from '../components/search-input/search-input.component';
import { SignInReturn } from '../services/sign-in-return.service';
import { OfflineNoticeService } from '../shared/offline-notice.service';
import { TileArtComponent } from '../components/tile-art/tile-art.component';
import { ExploreScrollDirective } from '../shared/explore-scroll.directive';
import { ExploreInsightsComponent } from './explore-insights/explore-insights.component';
import { CommanderDirectoryComponent } from './commander-directory/commander-directory.component';
import { ExploreHomeService } from '../services/explore-home.service';
import { ExploreVisitService } from '../services/explore-visit.service';
import { CollectionUndoComponent } from '../components/collection-undo/collection-undo.component';
import { ExploreQueryService, ExploreQuery } from '../services/explore-query.service';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Store } from '@ngrx/store';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, of, Subject, throwError, EMPTY, Subscription } from 'rxjs';
import {
  catchError,
  switchMap,
  tap,
  startWith,
  distinctUntilChanged,
  finalize,
  mergeMap,
  takeUntil,
} from 'rxjs/operators';
import { ExploreApiService, ExploreEntry, ExplorePage } from '../services/explore-api.service';
import { DeckApiService, DeckDto } from '../services/deck-api.service';
import { CardDto } from '../models/card.models';
import { selectIsLoggedIn } from '../store/auth/auth.selectors';
import { CardModalComponent } from '../components/card-modal/card-modal.component';
import { DialogFocusDirective } from '../shared/dialog-focus.directive';
import { SignInLinkDirective } from '../shared/sign-in-link.directive';
import {
  signInMessage,
  SIGN_IN_LIST,
  needsSignIn,
  LoadFailure,
  loadFailure,
  refusedQuery,
  searchPause,
} from '../utils/http-error.utils';
import { LoadErrorComponent } from '../components/load-error/load-error.component';

@Component({
  selector: 'app-explore',
  standalone: true,
  imports: [
    SelectMenuComponent,
    SearchInputComponent,
    TileArtComponent,
    ExploreScrollDirective,
    ExploreInsightsComponent,
    CommanderDirectoryComponent,
    CollectionUndoComponent,
    CollectionFiltersComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    CardModalComponent,
    DialogFocusDirective,
    LoadErrorComponent,
    SignInLinkDirective,
  ],
  templateUrl: './explore.component.html',
  styleUrls: ['./explore.component.fields.scss', './explore.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExploreComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ExploreApiService);
  private readonly deckApi = inject(DeckApiService);
  private readonly destroy = inject(DestroyRef);
  readonly loggedIn = inject(Store).selectSignal(selectIsLoggedIn);
  readonly page = signal<ExplorePage | null>(null);
  readonly directory = signal<ExploreEntry[]>([]);
  readonly directoryTitle = signal('Top commanders · past 2 years');
  private readonly reload = new Subject<number>();
  readonly loading = signal(true);
  /** The failed read's heading; its reason is under it. */
  readonly error = signal('');
  readonly errorReason = signal<LoadFailure | null>(null);
  readonly notice = signal('');
  /** The request an ended session refused: Sign in stands where its answer would. */
  readonly ended = signal<'' | 'decks' | 'add' | 'copy'>('');
  private readonly addOffer = needsSignIn('Sign in to add this card');
  private readonly decksOffer = needsSignIn(SIGN_IN_LIST);
  readonly copyOffer = needsSignIn('Sign in to copy this deck');
  readonly dialogOffer = computed(() =>
    this.ended() === 'decks' ? this.decksOffer : this.ended() === 'add' ? this.addOffer : null,
  );
  readonly query = signal('');
  readonly section = signal('');
  readonly sort = signal('decks');
  readonly view = signal('rows');
  readonly advanced = signal<Omit<ExploreQuery, 'q' | 'section' | 'sort'>>({
    dir: 'desc',
    group: 'category',
    color: '',
    type: '',
    rarity: '',
    with: '',
    without: '',
    limit: 40,
  });
  private readonly queryRules = inject(ExploreQueryService);
  readonly viewedCard = signal<CardDto | null>(null);
  readonly pending = signal<ExploreEntry | null>(null);
  readonly decks = signal<DeckDto[]>([]);
  readonly variant = signal('');
  readonly variants = computed(() =>
    (this.page()?.variants ?? []).map((v) => ({
      value: v.key,
      label: v.decks === null ? v.label : v.label + ' · ' + formatCount(v.decks) + ' decks',
    })),
  );
  readonly sections = computed(() => [
    { value: '', label: 'All sections' },
    ...(this.page()?.sections ?? []).map((s) => ({ value: s.tag, label: s.title })),
  ]);
  readonly destinations = computed(() => [
    { value: '', label: 'Choose a deck' },
    ...this.decks().map((d) => ({ value: d.id, label: d.name })),
  ]);
  readonly saving = signal(false);
  readonly home = inject(ExploreHomeService);
  readonly daily = computed(() => this.home.pick(this.directory()));
  readonly suggestions = signal<ExploreEntry[]>([]);
  private searchRequest?: Subscription;
  private readonly typedSearch = new Subject<string>();
  /** The reader left the list. Only the suggestions on their way are dropped. */
  private readonly listClosed = new Subject<void>();
  readonly refusal = signal<LoadFailure | null>(null);
  /** Open after a reload with its filter sheet open, so the sheet has a place to come back to. */
  directoryOpen = history.state?.filtersPanel === 'directory';
  searchText = '';
  searchKind = 'commander';
  readonly visit = inject(ExploreVisitService);
  destination = '';
  quantity = 1;
  private readonly listQuery = computed<ExploreQuery>(() => ({
    ...this.advanced(),
    q: this.query(),
    section: this.section(),
    sort: this.sort(),
  }));
  readonly visibleSections = computed(() => this.queryRules.run(this.source(), this.listQuery()));
  private readonly screen = inject(BreakpointsService);
  /** A phone, upright or on its side: search, Sort and Filters stand above the list. */
  readonly compact = computed(() => this.screen.isPhone() || this.screen.isShortLandscape());
  readonly sortOptions = computed(() => exploreSorts(this.compact()));
  readonly isHome = !this.route.snapshot.paramMap?.get('id');
  readonly sheet = computed<HostSheet>(() =>
    exploreSheet({
      query: this.listQuery(),
      sections: this.sections(),
      source: this.source(),
      visible: this.visibleSections(),
      noun: this.page() ? 'card' : 'result',
      rules: this.queryRules,
      change: (key, value) => this.changeState(key, value),
      write: (keys) => this.navigate(keys),
      keepAddress: () => keptAddress(this.router, this.route),
    }),
  );
  private readonly source = computed(
    () =>
      this.page()?.sections ?? [
        { tag: 'directory', title: this.directoryTitle(), cards: this.directory() },
      ],
  );
  readonly totalCards = computed(
    () =>
      this.page()?.sections.reduce((n, s) => n + s.cards.reduce((q, c) => q + c.quantity, 0), 0) ??
      0,
  );

  constructor() {
    this.visit.restore();
    const saved = inject(SignInReturn).keep(this, () => ({
      searchText: this.searchText,
      searchKind: this.searchKind,
      directoryOpen: this.directoryOpen,
      // Words only typed on a page are not a search to run when the person comes back.
      asked: this.refusal()?.kind === 'sign-in' || this.directoryTitle() === 'Search results',
    }));
    if (saved) {
      this.searchText = saved.searchText;
      this.searchKind = saved.searchKind;
      this.directoryOpen = saved.directoryOpen;
    }
    inject(OfflineNoticeService)
      .restored.pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (this.pending()) this.readDestinations();
      });
    suggestionRows(
      this.typedSearch,
      this.listClosed,
      (q) => this.api.search(q, this.searchKind),
      (failure) => {
        // One message at a time: an older failed search gives way.
        if (this.failedSearch) this.clearFailure();
        this.refusal.set(failure);
      },
    )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((rows) => this.suggestions.set(rows.slice(0, 6)));
    const route = inject(ActivatedRoute);
    let resume = !!saved?.asked;
    combineLatest([route.paramMap, route.queryParamMap, this.reload.pipe(startWith(0))])
      .pipe(
        tap(([, query]) => {
          const address = readExploreAddress(query);
          this.sort.set(address.sort);
          this.advanced.set(address.advanced);
          this.query.set(address.q);
          this.section.set(address.section);
          this.view.set(address.view);
        }),
        distinctUntilChanged(
          ([oldParams, oldQuery, oldReload], [params, query, reload]) =>
            oldParams.get('id') === params.get('id') &&
            oldQuery.get('variant') === query.get('variant') &&
            oldReload === reload,
        ),
        tap(([params, query]) => {
          this.variant.set(query.get('variant') ?? '');
          this.ended.set('');
          // A change of variant keeps the trigger mounted, including keyboard focus.
          if (params.get('id') !== this.page()?.subject.oracleId) this.page.set(null);
          this.loading.set(true);
          if (!this.retrying) {
            this.failedSearch = undefined;
            this.error.set('');
            this.errorReason.set(null);
          }
          this.retrying = false;
        }),
        switchMap(([params, query]) => {
          if (resume) {
            resume = false;
            this.search();
            return EMPTY;
          }
          const id = params.get('id');
          return (
            id
              ? this.api.page(id, route.snapshot.data['kind'], query.get('variant') ?? '')
              : this.api.directory()
          ).pipe(
            catchError((err) => {
              this.page.set(null);
              this.error.set("Community data didn't load");
              this.errorReason.set(loadFailure(err));
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((result) => {
        if (result) this.error.set('');
        if (result && 'subject' in result) this.page.set(result as ExplorePage);
        else if (result) this.directory.set(result.commanders);
        this.loading.set(false);
      });
  }
  changeState(key: string, value: string): void {
    this.navigate({ [key]: value || null });
  }
  private navigate(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
      // The open filter sheet marks its history entry here; a replaced address keeps the mark.
      state: { ...history.state },
    });
  }
  /** The search that failed, which Try again repeats. */
  private failedSearch?: { query: string; kind: string };
  /** A retry keeps its panel, busy, so focus stays on the button. */
  private retrying = false;
  retry(): void {
    if (this.failedSearch) {
      this.runSearch(this.failedSearch.query, this.failedSearch.kind, true);
      return;
    }
    this.retrying = true;
    this.reload.next(Date.now());
  }
  private clearFailure(): void {
    this.failedSearch = undefined;
    this.error.set('');
    this.errorReason.set(null);
  }
  onSearchInput(value: string): void {
    this.refusal.set(null);
    this.searchText = value;
    this.typedSearch.next(value);
  }
  /** The words stay; nothing is asked until the reader types or searches. */
  changeKind(kind: string): void {
    this.searchKind = kind;
    this.refusal.set(null);
    this.typedSearch.next('');
  }
  @ViewChild('suggestionsList')
  set suggestionsList(ref: ElementRef<HTMLElement> | undefined) {
    if (ref) placeSuggestions(ref.nativeElement);
  }
  readonly moveSuggestion = moveThroughSuggestions;

  dismissSuggestions(event?: Event): void {
    if (event)
      (event.currentTarget as HTMLElement).querySelector('input')!.focus({ preventScroll: true });
    this.listClosed.next();
    this.suggestions.set([]);
  }
  leaveSearch(event: FocusEvent): void {
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
      this.dismissSuggestions();
  }
  search(): void {
    if (!this.searchText.trim()) return;
    this.runSearch(this.searchText.trim(), this.searchKind);
  }
  private runSearch(query: string, kind: string, retrying = false): void {
    this.typedSearch.next('');
    this.refusal.set(null);
    this.searchRequest?.unsubscribe();
    const directoryError = this.error();
    const directoryReason = this.errorReason();
    this.loading.set(true);
    if (!retrying) {
      this.error.set('');
      this.errorReason.set(null);
    }
    // A directory that failed to load stays failed unless this search brings an answer.
    const directory =
      !retrying && !this.failedSearch && directoryError
        ? { heading: directoryError, reason: directoryReason }
        : undefined;
    let answered = false;
    this.failedSearch = undefined;
    if (retrying) this.failedSearch = { query, kind };
    this.searchRequest = this.api
      .search(query, kind)
      .pipe(
        // A refusal is about the words as they were asked: an edit drops it, held or not.
        catchError((err) => {
          if (!refusedQuery(err)) return throwError(() => err);
          // These words will fail again, so no older failure offers to retry them.
          this.clearFailure();
          if (query !== this.searchText.trim() || kind !== this.searchKind) return EMPTY;
          return searchPause().pipe(
            takeUntil(this.typedSearch),
            mergeMap(() => throwError(() => err)),
          );
        }),
        finalize(() => {
          this.loading.set(false);
          if (directory && !answered && !this.error()) {
            this.error.set(directory.heading);
            this.errorReason.set(directory.reason);
          }
        }),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (cards) => {
          answered = true;
          this.home.remember(query, kind);
          this.suggestions.set([]);
          this.directoryTitle.set('Search results');
          this.directory.set(cards);
          this.failedSearch = undefined;
          this.error.set('');
        },
        error: (err) => {
          const failure = loadFailure(err, 'search');
          if (failure.kind === 'sign-in') {
            this.clearFailure();
            if (query === this.searchText.trim() && kind === this.searchKind)
              this.refusal.set(failure);
            return;
          }
          if (failure.kind === 'refused') {
            this.refusal.set(failure);
            return;
          }
          this.failedSearch = { query, kind };
          this.error.set("Search didn't work");
          this.errorReason.set(failure);
        },
      });
  }
  copyAverage(): void {
    const page = this.page();
    if (!page || this.saving()) return;
    this.saving.set(true);
    this.notice.set('');
    this.ended.set('');
    this.api
      .copyAverage(page.subject.oracleId, page.variant)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (deck) => {
          this.saving.set(false);
          void this.router.navigate(['/deck', deck.id]);
        },
        error: (err) => {
          this.saving.set(false);
          if (signInMessage(err)) this.ended.set('copy');
          else
            this.notice.set(
              'The average deck could not be copied. No partial deck was saved. Please retry.',
            );
        },
      });
  }
  changeVariant(variant: string): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { variant } });
  }
  link(entry: ExploreEntry): string[] {
    return [
      '/explore',
      entry.kind === 'commander'
        ? 'commanders'
        : entry.kind === 'card' || this.page() || this.searchKind === 'card'
          ? 'cards'
          : 'commanders',
      entry.card?.oracleId ?? '',
    ];
  }
  openAdd(entry: ExploreEntry): void {
    this.pending.set(entry);
    this.quantity = entry.quantity;
    this.destination = this.visit.deck();
    this.notice.set('');
    this.ended.set('');
    this.decks.set([]);
    this.readDestinations();
  }

  private readDestinations(): void {
    this.deckApi
      .getDecks()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (d) => {
          if (this.ended() === 'decks') this.ended.set('');
          this.decks.set(d);
        },
        error: (err) => {
          if (signInMessage(err)) this.ended.set('decks');
          else
            this.notice.set(
              `Your decks could not be loaded. ${loadFailure(err).message || 'Please retry.'}`,
            );
        },
      });
  }
  add(): void {
    const entry = this.pending();
    if (
      !entry?.card ||
      !this.destination ||
      this.saving() ||
      !Number.isInteger(this.quantity) ||
      this.quantity < 1 ||
      this.quantity > 999
    )
      return;
    this.saving.set(true);
    const destination = this.destination,
      quantity = this.quantity;
    this.deckApi
      .addCard(destination, {
        oracleId: entry.card.oracleId,
        quantity,
        quantityFoil: 0,
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.visit.added(destination, entry.name, quantity);
          this.notice.set(`Added ${quantity} × ${entry.name}.`);
          this.pending.set(null);
          this.saving.set(false);
        },
        error: (err) => {
          if (signInMessage(err)) this.ended.set('add');
          else this.notice.set('The card could not be added. Please retry.');
          this.saving.set(false);
        },
      });
  }
}
