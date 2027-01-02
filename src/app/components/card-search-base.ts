import { refusedQuery, searchPause, LoadFailure, loadFailure } from '../utils/http-error.utils';
import { FormControl } from '@angular/forms';
import {
  BehaviorSubject,
  merge,
  skip,
  concat,
  NEVER,
  finalize,
  Subject,
  Observable,
  catchError,
  EMPTY,
  exhaustMap,
  of,
  takeUntil,
  tap,
  filter,
  map,
} from 'rxjs';
import { CardDto, SetSummaryDto } from '../models/card.models';
import { CardFilters } from '../models/card-filters';
import {
  CMC_CHIPS,
  CMC_VALUES,
  SEARCH_CARD_TYPES,
  SEARCH_TYPE_CHIPS,
  SORT_CHIPS,
} from './filter-chips/filter-chip-sets';

export type { RarityCode } from './filter-chips/filter-chip-sets';
import type { RarityCode } from './filter-chips/filter-chip-sets';
import { colorSelectionToken } from '../utils/color-filter';
export type CmcOption = (typeof CMC_VALUES)[number] | '6+';
export type SortBy = 'name' | 'cmc';
export type SortDir = 'asc' | 'desc';

/**
 * The shared filter / query / paging surface behind the two card-search screens
 * (HomeComponent and CardSearchPanelComponent). Both templates bind the same controls to
 * these members; the two components previously carried byte-identical copies of all of it,
 * which had already drifted (filteredSets was memoized in one and not the other).
 *
 * Subclasses supply only what genuinely differs: the search-execution pipeline (their
 * ngOnInit), PAGE_SIZE, the display option arrays (colorOptions / rarityOptions), their
 * flip/image helpers, and buildQuery (the panel appends a commander-only token). Kept as a
 * base class rather than a composable so the existing template bindings need no rewrite.
 */
export abstract class CardSearchBase {
  // ---- Search & filter state ----
  searchText = new FormControl('');

  /**
   * One shared vocabulary with the collection grid (models/card-filters.ts). The public
   * names below are unchanged and forward onto it, so this class's subclasses and their
   * templates are untouched — the point is that there is now a single definition of what
   * a colour chip or a sort direction *is*, not two that drift.
   */
  readonly filters = new CardFilters();

  get selectedColors(): Set<string> {
    return this.filters.colors;
  }
  get selectedTypes(): Set<string> {
    return this.filters.types;
  }
  get selectedRarities(): Set<string> {
    return this.filters.rarities;
  }
  get selectedCmc(): CmcOption | null {
    return this.filters.cmc as CmcOption | null;
  }
  set selectedCmc(v: CmcOption | null) {
    this.filters.cmc = v;
  }
  get activeSet(): string | null {
    return this.filters.set;
  }
  set activeSet(v: string | null) {
    this.filters.set = v;
  }
  get sortBy(): SortBy {
    return this.filters.sort as SortBy;
  }
  set sortBy(v: SortBy) {
    this.filters.sort = v;
  }
  get sortDir(): SortDir {
    return this.filters.sortDir;
  }
  set sortDir(v: SortDir) {
    this.filters.sortDir = v;
  }
  matchCase = false;
  matchWord = false;
  useRegex = false;

  // ---- Results state ----
  results: CardDto[] = [];
  loading = false;
  loadingMore = false;
  /** A search ran since the field last stood empty. */
  protected hadAnswer = false;
  private _searched = false;
  get searched(): boolean {
    return this._searched;
  }
  set searched(value: boolean) {
    this._searched = value;
    this.hadAnswer = value || (this.hadAnswer && !!this.searchText.value?.trim());
  }
  hasMore = false;
  flippedIds = new Set<string>();
  /** Replay only the failed request, after distinctUntilChanged and independent of the other search. */
  readonly retrySets$ = new BehaviorSubject<void>(undefined);
  readonly retrySearch$ = new BehaviorSubject<void>(undefined);
  setsFailed: LoadFailure | null = null;
  setsLoading = false;
  pageFailed: LoadFailure | null = null;
  refused = false;
  /** A refusal was dropped by an edit, so the same words must be asked again. */
  protected askAgain = false;

  // Capture the complete initial request so a retry (including during a filter debounce)
  // always asks for the same page with the same sort and matching rules.
  private pageOffset = 0;
  protected fetchPage?: (offset: number) => Observable<CardDto[]>;
  protected nextPages(size: number, mark: () => void): Observable<CardDto[]> {
    return this.loadMore$.pipe(
      exhaustMap(() => {
        if (!this.fetchPage || this.loading) return EMPTY;
        this.loadingMore = true;
        mark();
        return this.fetchPage(this.pageOffset + size).pipe(
          catchError((err) =>
            this.failedPage(err, (problem) => {
              // Not a new search: a reader who scrolled on while it loaded stays there (#1189).
              this.pageFailed =
                problem === null ? null : { ...loadFailure(problem, 'search'), search: undefined };
              if (problem === null) mark();
            }),
          ),
          takeUntil(this.pageReset$),
          tap((page) => {
            if (page) this.pageFailed = null;
            this.loadingMore = false;
            if (page) {
              this.pageOffset += size;
              this.results = [...this.results, ...page];
              this.hasMore = page.length === size;
            }
            mark();
          }),
          // A failed page has no new rows to fetch printings for.
          filter((page): page is CardDto[] => page !== null),
        );
      }),
    );
  }

  protected readSets(
    request: Observable<SetSummaryDto[]>,
    mark: () => void,
  ): Observable<SetSummaryDto[]> {
    this.setsLoading = true;
    mark();
    return request.pipe(
      catchError((err) => {
        this.setsFailed = loadFailure(err);
        return of(null);
      }),
      map((sets) => {
        if (sets) this.setsFailed = null;
        this.setsLoading = false;
        return sets ?? [];
      }),
    );
  }

  // ---- Set dropdown ----
  allSets: SetSummaryDto[] = [];
  setQuery = '';
  private static nextSetDropId = 0;
  // mutation-gate equivalent `CardSearchBase.nextSetDropId--`: Counting either way keeps each list ID unique.
  readonly setDropId = 'set-dropdown-' + CardSearchBase.nextSetDropId++;
  setDropOpen = false;

  // ---- Filter option lists shared verbatim (colorOptions/rarityOptions differ per view) ----
  // Derived from the shared vocabulary rather than re-listed — see filter-chip-sets.ts.
  readonly typeOptions = SEARCH_CARD_TYPES;
  readonly cmcOptions = CMC_VALUES as readonly CmcOption[];

  // The same chip rows the card grids render — see components/filter-chips.
  readonly typeChips = SEARCH_TYPE_CHIPS;
  readonly cmcChips = CMC_CHIPS;
  readonly sortChips = SORT_CHIPS;
  /** Chips that act as buttons rather than toggles never read as active. */
  readonly noneActive: ReadonlySet<string> = new Set<string>();

  get sortDirChips() {
    return [{ code: 'dir', label: this.sortDir === 'asc' ? '▲' : '▼' }];
  }

  /** Single-select facets read as one-entry sets, which is what a chip row expects. */
  get activeCmc(): ReadonlySet<string> {
    return this.filters.activeAsSet(this.filters.cmc);
  }

  get activeSort(): ReadonlySet<string> {
    return this.filters.activeAsSet(this.filters.sort);
  }

  // A new filter emits here; the subclass pipeline re-runs the search. BehaviorSubject so
  // the pipeline fires an initial load on subscribe.
  protected filterChange$ = new BehaviorSubject<void>(undefined);
  protected loadMore$ = new Subject<void>();
  protected readonly pageReset$ = new Subject<void>();

  protected firstPage(request: Observable<CardDto[]>, showError: (err: unknown) => void) {
    return request.pipe(
      tap(() => showError(null)),
      catchError((err) => this.failedPage(err, showError).pipe(map((): CardDto[] => []))),
      takeUntil(this.pageReset$),
    );
  }

  /** Listen from the refusal until the next edit, including the interval when
   * the sentence is visible. Even an edit back to the same words must search again. */
  private failedPage(err: unknown, showError: (err: unknown) => void) {
    if (!refusedQuery(err)) {
      showError(err);
      return of(null);
    }
    const edits = merge(this.searchText.valueChanges, this.filterChange$.pipe(skip(1)));
    return concat(searchPause(), NEVER).pipe(
      tap(() => {
        this.refused = true;
        showError(err);
      }),
      map(() => null),
      takeUntil(
        edits.pipe(
          tap(() => {
            this.askAgain = true;
            // Rows on screen stay. With none, "nothing found" would be a claim nobody made.
            if (!this.results.length) this.searched = false;
            this.loading = false;
            this.loadingMore = false;
            this.hasMore = false;
            showError(null);
          }),
        ),
      ),
      finalize(() => (this.refused = false)),
    );
  }

  /** A new query owns all following pages; cancel work from the previous query. */
  protected resetPageRequests(): void {
    this.askAgain = false;
    this.pageOffset = 0;
    this.pageFailed = null;
    this.fetchPage = undefined;
    this.pageReset$.next();
    this.loadingMore = false;
  }

  // Memoized: read on every change-detection pass while the dropdown is open, but the
  // filtered list only changes with the sets or the query.
  private filteredSetsMemo: { sets: SetSummaryDto[]; q: string; value: SetSummaryDto[] } | null =
    null;

  get filteredSets(): SetSummaryDto[] {
    const q = this.setQuery.trim().toLowerCase();
    const m = this.filteredSetsMemo;
    if (m && m.sets === this.allSets && m.q === q) return m.value;
    const value = !q
      ? this.allSets
      : this.allSets.filter(
          (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q),
        );
    this.filteredSetsMemo = { sets: this.allSets, q, value };
    return value;
  }

  get activeSetName(): string {
    return (
      this.allSets.find((s) => s.code.toLowerCase() === this.activeSet?.toLowerCase())?.name ?? ''
    );
  }

  get hasFilters(): boolean {
    return (
      this.selectedColors.size > 0 ||
      this.selectedTypes.size > 0 ||
      this.selectedRarities.size > 0 ||
      this.selectedCmc !== null ||
      this.activeSet !== null ||
      this.sortBy !== 'name' ||
      this.sortDir !== 'asc'
    );
  }

  // ---- Filter toggles ----

  toggleColor(code: string): void {
    this.filters.toggleColor(code);
    this.filterChange$.next();
  }

  toggleType(type: string): void {
    this.selectedTypes.has(type) ? this.selectedTypes.delete(type) : this.selectedTypes.add(type);
    this.filterChange$.next();
  }

  toggleRarity(code: RarityCode): void {
    this.selectedRarities.has(code)
      ? this.selectedRarities.delete(code)
      : this.selectedRarities.add(code);
    this.filterChange$.next();
  }

  toggleCmc(opt: CmcOption): void {
    this.selectedCmc = this.selectedCmc === opt ? null : opt;
    this.filterChange$.next();
  }

  selectSet(code: string): void {
    this.activeSet = this.activeSet === code ? null : code;
    this.filterChange$.next();
  }

  toggleSetDrop(): void {
    if (this.setDropOpen) this.setDropOpen = false;
    else this.openSetDrop();
  }

  openSetDrop(): void {
    this.setQuery = '';
    this.setDropOpen = true;
  }

  selectSetFromDrop(code: string): void {
    this.activeSet = this.activeSet === code ? null : code;
    this.setDropOpen = false;
    this.filterChange$.next();
  }

  clearSet(): void {
    this.activeSet = null;
    this.setDropOpen = false;
    this.filterChange$.next();
  }

  setSortBy(field: SortBy): void {
    this.sortBy = field;
    this.filterChange$.next();
  }

  toggleSortDir(): void {
    this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    this.filterChange$.next();
  }

  toggleMatchCase(): void {
    this.matchCase = !this.matchCase;
    this.filterChange$.next();
  }
  toggleMatchWord(): void {
    this.matchWord = !this.matchWord;
    this.filterChange$.next();
  }
  toggleUseRegex(): void {
    this.useRegex = !this.useRegex;
    this.filterChange$.next();
  }

  clearFilters(): void {
    this.filters.clear();
    this.setDropOpen = false;
    this.matchCase = false;
    this.matchWord = false;
    this.useRegex = false;
    // Emits: the pipelines keep the last words they heard, and would search them again.
    this.searchText.setValue('');
    this.results = [];
    this.searched = false;
    this.flippedIds.clear();
    this.filterChange$.next();
  }

  loadMore(): void {
    this.loadMore$.next();
  }

  /** The filter half of the Scryfall-style query, shared verbatim. buildQuery (which adds
   *  the set token, and on the panel a commander token) stays in each subclass. */
  protected buildNonSetQuery(text: string): string {
    const parts: string[] = [];
    if (text.trim().length >= 2) parts.push(`(name:"${text.trim()}" or o:"${text.trim()}")`);

    // The pips share one token. Add Cards passes the comparison separately.
    const colorToken = colorSelectionToken(this.selectedColors);
    if (colorToken) parts.push(colorToken);

    if (this.selectedTypes.size > 0) {
      const t = [...this.selectedTypes].map((x) => x.toLowerCase());
      parts.push(t.length === 1 ? `t:${t[0]}` : `(${t.map((x) => `t:${x}`).join(' or ')})`);
    }

    if (this.selectedRarities.size > 0) {
      const r = [...this.selectedRarities];
      parts.push(r.length === 1 ? `r:${r[0]}` : `(${r.map((x) => `r:${x}`).join(' or ')})`);
    }

    if (this.selectedCmc !== null) {
      if (this.selectedCmc === '7+') parts.push('cmc>=7');
      else if (this.selectedCmc === '6+') parts.push('cmc>=6');
      else parts.push(`cmc=${this.selectedCmc}`);
    }

    return parts.join(' ');
  }
}
