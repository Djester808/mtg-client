import { formatCount } from '../../utils/format-count';
import { BoardKey } from '../board-switch/board-switch.component';
import { CardActionsComponent } from '../card-actions/card-actions.component';
import { BuildSearchToolsComponent } from './build-search-tools.component';
import { DeckBuildRowComponent } from '../../deck/deck-build/deck-build-row.component';
import { DeckCommanders } from '../../deck/deck-commanders';
import { commanderPages } from './commander-pages';
import { ColorModeComponent } from '../filter-facets/color-mode.component';
import { TileArtComponent } from '../tile-art/tile-art.component';
import { ColorMode } from '../../utils/color-filter';
import { setOption } from '../collection-filters/filter-rows';
import type { SetSummaryDto } from '../../models/card.models';
import { CollectionApiService } from '../../services/collection-api.service';
import { CopyLanguagePickerComponent } from '../copy-language-picker/copy-language-picker.component';
import { CardGridFilterService } from '../../services/card-grid-filter.service';
import { CollectionUndoComponent } from '../collection-undo/collection-undo.component';
import { OwnedCardBadgeComponent } from '../owned-card-badge/owned-card-badge.component';
import {
  Component,
  inject,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnInit,
  OnDestroy,
  Input,
  Output,
  EventEmitter,
  HostBinding,
  HostListener,
  ElementRef,
  Injector,
  NgZone,
  ViewChild,
  TemplateRef,
  afterNextRender,
} from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { largeText } from '../../shared/large-text';
import { isTouchTap } from '../../shared/touch-tap';
import { CardOpenDirective } from '../../shared/card-open.directive';
import { TileQtySheetComponent } from '../tile-qty-sheet/tile-qty-sheet.component';
import { SearchClearComponent } from '../search-clear/search-clear.component';
import { SearchTogglesComponent } from '../search-toggles/search-toggles.component';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { escapeRegExp } from '../../utils/regex.utils';
import { Subject, combineLatest, forkJoin } from 'rxjs';
import {
  debounceTime,
  distinctUntilChanged,
  switchMap,
  startWith,
  map,
  takeUntil,
  of,
  combineLatestWith,
  filter,
} from 'rxjs';
import { CardDto, CollectionCardDto, PrintingDto, SynergyScore } from '../../models/card.models';
import { searchWarnings, SearchDeck } from '../../deck/card-rules';
import { RuleWordsComponent } from '../../deck/rule-words.component';
import { buildTypeLine } from '../../utils/card.utils';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { FinishChange, FinishCounterComponent } from '../finish-counter/finish-counter.component';
import { Actions, ofType } from '@ngrx/effects';
import { CollectionActions } from '../../store/collection/collection.actions';
import { CardFinish } from '../../models/collection.models';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { isDefaultPrinting, shownPrintingId } from '../card-modal/card-modal-price.pipe';
import { CardModalComponent } from '../card-modal/card-modal.component';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { FilterFacetsComponent } from '../filter-facets/filter-facets.component';
import { FilterChipsComponent } from '../filter-chips/filter-chips.component';
import { CountTabComponent } from '../count-tab/count-tab.component';
import { FinishCounts, finishTotal, withFinishQuantity } from '../../models/card-finishes';
import { printingOptions as buildPrintingOptions } from '../../utils/printing-options';
import { FlightSource } from '../../shared/fly-card';
import { CardSearchBase, SortBy } from '../card-search-base';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { LoadMoreDirective } from '../load-error/load-more.directive';
import { HttpErrorResponse } from '@angular/common/http';
import { loadFailure, neverReachedApi } from '../../utils/http-error.utils';
import { COLOR_CHIPS, RARITY_CHIPS } from '../filter-chips/filter-chip-sets';

/** An add this panel sent, waiting for the server's answer. */
interface PanelAdd {
  oracleId: string;
  scryfallId: string;
  language: string;
  finish: CardFinish;
}

const NOT_BUSY: readonly CardFinish[] = [];
const NO_COPIES: FinishCounts = { quantity: 0, quantityFoil: 0, quantityEtched: 0 };

const BUILD_SORT_CHIPS = [
  { code: 'popular', label: 'Popular' },
  { code: 'name', label: 'Name' },
  { code: 'cmc', label: 'Mana value' },
];
const directions = {
  popular: ['', ' (reverse)'],
  name: [' (A-Z)', ' (Z-A)'],
  cmc: [' (low first)', ' (high first)'],
};

/** Gap kept between the set menu and the edge of the panel that clips it. */
/** What a failed card search says, in place of "No cards found". */
export interface SearchFailure {
  heading: string;
  message: string;
  /** Present when the search needs a session: the panel offers Sign in. */
  kind?: 'sign-in';
  search?: true;
}

/**
 * A search that never reached the server says it needs a connection (MtgEngine#443): "No
 * cards found" there told the user a card does not exist. Any other failure says it failed,
 * with the API's own `detail` when it sent one: a problem's title ("An error occurred while
 * processing your request.") is not written for the reader.
 */
export function searchFailure(err: unknown): SearchFailure {
  const response = err instanceof HttpErrorResponse ? err : null;
  const { kind, message: advice } = loadFailure(err, 'query');
  // A gateway's own 502 or 504 did reach a server, so it keeps the search heading.
  return response && neverReachedApi(response) && ![502, 504].includes(response.status)
    ? { heading: 'Search needs a connection', message: 'Check your connection and try again.' }
    : {
        heading: "Search didn't work",
        message: advice || response?.error?.detail || 'Try again in a moment.',
        ...(kind === 'sign-in' && { kind, search: true as const }),
      };
}

const SET_MENU_MARGIN = 8;
/** Below this there is not enough menu left below the trigger to be worth opening into. */
const SET_MENU_MIN = 180;

/**
 * Where the set menu fits inside the panel: how tall it may be, and whether it belongs
 * above the trigger rather than below. The panel clips its overflow, so the room it leaves
 * is all the menu has — see the `.set-dropdown` note in global.scss. Pure, so the
 * arithmetic is tested without a layout.
 */
export function setMenuPlacement(
  panel: { top: number; bottom: number },
  trigger: { top: number; bottom: number },
): { up: boolean; max: number } {
  const below = panel.bottom - trigger.bottom - SET_MENU_MARGIN;
  const above = trigger.top - panel.top - SET_MENU_MARGIN;
  const up = below < SET_MENU_MIN && above > below;
  return { up, max: Math.max(0, Math.round(up ? above : below)) };
}

@Component({
  selector: 'app-card-search-panel',
  standalone: true,
  imports: [
    CopyLanguagePickerComponent,
    CollectionUndoComponent,
    OwnedCardBadgeComponent,
    CountTabComponent,
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    ManaCostComponent,
    CardModalComponent,
    CardActionsComponent,
    SelectMenuComponent,
    SetIconComponent,
    FilterChipsComponent,
    FilterFacetsComponent,
    ColorModeComponent,
    TileArtComponent,
    RuleWordsComponent,
    OracleSymbolsPipe,
    FinishCounterComponent,
    TileQtySheetComponent,
    CardOpenDirective,
    LoadErrorComponent,
    BuildSearchToolsComponent,
    DeckBuildRowComponent,
    LoadMoreDirective,
    SearchClearComponent,
    SearchTogglesComponent,
  ],
  templateUrl: './card-search-panel.component.html',
  styleUrls: ['./card-search-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardSearchPanelComponent extends CardSearchBase implements OnInit, OnDestroy {
  @Input() set collectionId(id: string | null) {
    this.currentCollectionId = id;
    if (id && !this.hearingAnswers) {
      this.hearingAnswers = true;
      this.listenForAnswers();
    }
  }
  get collectionId(): string | null {
    return this.currentCollectionId;
  }
  private currentCollectionId: string | null = null;
  private hearingAnswers = false;
  private readonly injector = inject(Injector);
  private readonly gridRules = inject(CardGridFilterService);
  addLanguage = 'en';
  /** A `−` on a result's finish counter: one copy of that finish, of the printing and language on view. */
  @Output() copyDecrement = new EventEmitter<{
    oracleId: string;
    scryfallId?: string | null;
    language: string;
    finish: CardFinish;
  }>();
  private currentOwnedCards: CollectionCardDto[] = [];
  /**
   * The page's rows changed. When every row is still there, an add or an edit answered with
   * its row (MtgEngine#115), which is the server's word on it: take it without re-reading the
   * results. A row that left may have left the collection or only the page, so that re-reads.
   * So does any change before a read of the results has landed: one still out could land
   * after it and undo it, and with none (a deck has no collection to read) the tiles fall
   * back to the page's rows, which a partial patch would hide.
   */
  @Input() set ownedCards(rows: CollectionCardDto[]) {
    const before = this.currentOwnedCards;
    if (rows === before) return;
    this.currentOwnedCards = rows;
    const ids = new Set(rows.map((r) => r.id));
    if (!this.resultsRead || before.some((r) => !ids.has(r.id))) {
      this.loadResultOwnership(this.results.map((c) => c.oracleId));
      return;
    }
    // mutation-gate equivalent `rows`: an unchanged row is the same row the read answered, so putting it back changes nothing
    const changed = rows.filter((r) => !before.includes(r));
    const changedIds = new Set(changed.map((r) => r.id));
    this.resultOwned = [...this.resultOwned.filter((r) => !changedIds.has(r.id)), ...changed];
  }
  get ownedCards(): CollectionCardDto[] {
    return this.currentOwnedCards;
  }
  private readonly collectionApi = inject(CollectionApiService);
  private resultOwned: CollectionCardDto[] = [];
  private ownershipVersion = 0;
  /** `resultOwned` is a landed read of the current results, so a changed row can be patched in. */
  private resultsRead = false;
  private loadResultOwnership(oracleIds: string[]): void {
    const version = ++this.ownershipVersion;
    this.resultsRead = false;
    if (!this.collectionId || !oracleIds.length) {
      this.resultOwned = [];
      return;
    }
    const requests = Array.from({ length: Math.ceil(oracleIds.length / 100) }, (_, i) =>
      this.collectionApi.lookupRows(this.collectionId!, oracleIds.slice(i * 100, (i + 1) * 100)),
    );
    forkJoin(requests)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (rows) => {
          if (this.ownershipVersion === version) {
            this.resultsRead = true;
            this.resultOwned = rows.flat();
            this.cdr.markForCheck();
          }
        },
        error: () => {
          if (this.ownershipVersion !== version) return;
          this.resultOwned = [];
          this.cdr.markForCheck();
        },
      });
  }
  @Input() deckCards: CollectionCardDto[] = [];
  @Input() isDeckContext = false;
  private format: string | null = null;
  get deckFormat() {
    return this.format;
  }
  @Input() set deckFormat(value: string | null) {
    this.format = value;
    if (this.commanderFilter) this.refreshCommanderSearch();
  }

  /** Pass the commander's CardDto to enable the "Fit?" analysis button. */
  @Input() commanderCard: CardDto | null = null;

  @Output() fitRequested = new EventEmitter<{ card: CardDto; commanderCard: CardDto }>();
  @Output() cardRemove = new EventEmitter<string>(); // emits oracleId

  // ---- Synergy scores per oracle ID --------------------------------
  synergyScores = new Map<string, SynergyScore | 'loading'>();

  requestFit(card: CardDto, e: MouseEvent): void {
    e.stopPropagation();
    if (!this.commanderCard) return;
    this.synergyScores.set(card.oracleId, 'loading');
    this.cdr.markForCheck();
    this.fitRequested.emit({ card, commanderCard: this.commanderCard });
  }

  @ViewChild('fitResult') private fitResult?: ElementRef<HTMLElement>;

  setSynergyScore(oracleId: string, result: SynergyScore): void {
    this.synergyScores.set(oracleId, result);
    this.cdr.markForCheck();
    // Keep the title action focused. A short phone can put the answer below the fold.
    const answer = this.fitResult?.nativeElement;
    if (answer && this.previewCard?.oracleId === oracleId)
      requestAnimationFrame(() => {
        if (answer.isConnected && this.previewCard?.oracleId === oracleId)
          answer.scrollIntoView({ block: 'nearest' });
      });
  }

  /** A score to draw, or null when there is none: not asked, loading or failed. */
  scoredFit(oracleId: string): (SynergyScore & { score: number }) | null {
    const fit = this.getSynergyScore(oracleId);
    return fit && fit.score !== null ? { ...fit, score: fit.score } : null;
  }

  fitFailed(oracleId: string): boolean {
    return this.getSynergyScore(oracleId)?.score === null;
  }

  isSynergyLoading(oracleId: string): boolean {
    return this.synergyScores.get(oracleId) === 'loading';
  }

  getSynergyScore(oracleId: string): SynergyScore | null {
    const s = this.synergyScores.get(oracleId);
    return s && s !== 'loading' ? s : null;
  }

  private _commanderFilter = false;
  get commanderFilter(): boolean {
    return this._commanderFilter;
  }
  @Input() set commanderFilter(v: boolean) {
    if (this._commanderFilter !== v) {
      this.commanderSheet = null;
      // Vehicle and Spacecraft are specific to this picker. Never leave a hidden type active.
      if (v) this.selectedTypes.clear();
      else this.clearFilters();
    }
    this._commanderFilter = v;
    this.refreshCommanderSearch();
  }

  private refreshCommanderSearch() {
    this.resetPageRequests();
    this.hasMore = false;
    this.results = [];
    this.searched = false;
    this.searchError = null;
    this.filterChange$.next();
  }

  @Input()
  set isOpen(value: boolean) {
    // Closed by the reader, not merely not open yet: commander search sets its filter first.
    this.closedByReader = !value && (this.closedByReader || this._isOpen);
    this._isOpen = value;
    if (!value) this.resetPanel();
  }
  get isOpen(): boolean {
    return this._isOpen;
  }
  private _isOpen = false;
  /** Closing empties the field, which must not then search the filters left on. */
  private closedByReader = false;

  @HostBinding('class.is-open') get openClass() {
    return this._isOpen;
  }

  /** A search is running or answered: the panel makes room for it (MtgEngine#1111), and keeps
   * the room while the field holds words, so no pane jumps at the key after a refusal. */
  @HostBinding('class.has-answer') get hasAnswer() {
    return this.searched || (this.hadAnswer && !!this.searchText.value?.trim());
  }

  /** The last answer is not the typed one being brought into view: its count shows beside Filters. */
  answeredByFilter = false;

  get filterCount(): string {
    if (!this.answeredByFilter || !this.searched || this.loading) return '';
    if (this.searchError) return 'Search failed';
    const noun = this.results.length === 1 ? ' result' : ' results';
    return formatCount(this.results.length) + (this.hasMore ? '+' : '') + noun;
  }

  /** The pending search was typed, and the reader has not turned to anything else since. */
  private typedAsk = false;
  private turnWatch?: AbortController;
  private readonly zone = inject(NgZone);

  /**
   * Notes a typed search as pending, and listens for the reader turning away until it is
   * answered. Outside Angular: a wheel or a touch move must not run change detection.
   */
  private awaitTyped(typed: boolean): void {
    this.turnWatch?.abort();
    this.typedAsk = typed;
    if (!typed) return;
    const watch = (this.turnWatch = new AbortController());
    const field = this.elRef.nativeElement.querySelector('.search-input');
    const turned = (e: Event) => {
      if (e.target === field) return;
      this.typedAsk = false;
      watch.abort();
    };
    this.zone.runOutsideAngular(() => {
      for (const type of ['focusin', 'wheel', 'touchmove'])
        document.addEventListener(type, turned, { passive: true, signal: watch.signal });
    });
  }

  /**
   * Brings a typed search's answer up under the field, in binder Build where the panel
   * scrolls. A filter's answer moves nothing: the filter stays under the finger.
   */
  private showAnswer(): void {
    if (!this.collectionId || !this.boardMode) return;
    const host: HTMLElement = this.elRef.nativeElement;
    this.answeredByFilter = !this.typedAsk;
    this.awaitTyped(false);
    if (this.answeredByFilter) return;
    afterNextRender(
      () => {
        const wrap = host.querySelector<HTMLElement>('.search-wrap');
        const body = host.querySelector('.panel-body');
        const answer = host.querySelector('.results-count, .search-empty, app-load-error');
        if (!wrap || !body || !answer) return;
        const end = host.querySelector('.results-list .result-row') ?? answer;
        const pane = host.getBoundingClientRect();
        const start = answer.getBoundingClientRect().top;
        const floor = Math.min(pane.bottom, body.getBoundingClientRect().bottom);
        if (
          start >= wrap.getBoundingClientRect().bottom &&
          end.getBoundingClientRect().bottom <= floor
        )
          return;
        host.scrollTop += start - pane.top - wrap.offsetHeight;
      },
      { injector: this.injector },
    );
  }

  /**
   * Swap mode: the panel takes over the board area (flex: 1) instead of sliding in
   * as a fixed-width drawer, and the results tile into a responsive grid.
   */
  @Input() boardMode = false;

  /** Optional deck workspace around this same search, filter block and preview. */
  @Input() workspace: TemplateRef<unknown> | null = null;
  @HostBinding('class.workspace-panel') get customLayout() {
    return !!this.workspace;
  }

  /** The workspace's search while nothing is typed or filtered; every card when unset. */
  @Input() set startQuery(query: string | null) {
    this.unaskedQuery = query;
    this.filterChange$.next();
  }
  private unaskedQuery: string | null = null;
  /** Added to a search that has filters but no typed name. Changes with `startQuery`. */
  @Input() browseTerm: string | null = null;
  /** Build offers the card data's play rank as a Sort, and opens an untyped list on it. */
  @Input() offersPopular = false;
  /** Whether the reader tapped Popular (true) or another Sort (false); null until they tap. */
  private pickedPopular: boolean | null = null;

  /** The order the search asks for, which is also the Sort chip shown as on. */
  private get askedSort(): SortBy | 'popular' {
    // One letter is not a search yet, so the list is still the untyped one.
    const untyped = (this.searchText.value ?? '').trim().length < 2;
    return this.offersPopular && (this.pickedPopular ?? untyped) ? 'popular' : this.sortBy;
  }
  readonly buildOrders = BUILD_SORT_CHIPS.flatMap(({ code, label }) =>
    directions[code as keyof typeof directions].map((suffix, i) => ({
      value: code + '-' + (i ? 'desc' : 'asc'),
      label: code === 'popular' && i ? 'Least popular' : label + suffix,
      buttonPrefix: 'Sort:',
      buttonLabel: code === 'popular' && i ? 'Least popular' : label + (i ? ' ↓' : ''),
    })),
  );
  readonly commanderOrders = this.buildOrders.filter(
    (option) => !option.value.startsWith('popular-'),
  );
  readonly commanderTypes = ['Creature', 'Planeswalker', 'Vehicle', 'Spacecraft'].map((label) => ({
    code: label,
    label,
  }));
  commanderSheet: 'Filters' | 'Rules' | null = null;
  readonly noWarnings: string[] = [];
  get order() {
    return this.askedSort + '-' + this.sortDir;
  }
  chooseOrder(order: string) {
    const [field, direction] = order.split('-');
    this.sortDir = direction === 'desc' ? 'desc' : 'asc';
    this.setSortBy(field as SortBy | 'popular');
  }
  get offeredSorts() {
    return this.offersPopular ? BUILD_SORT_CHIPS : this.sortChips;
  }
  get shownSort(): ReadonlySet<string> {
    return new Set([this.askedSort]);
  }
  override setSortBy(field: SortBy | 'popular'): void {
    this.pickedPopular = field === 'popular';
    super.setSortBy(field === 'popular' ? 'name' : field);
  }
  override get hasFilters(): boolean {
    // Choosing Name in Build changes the list, so Clear is offered to go back.
    return super.hasFilters || (this.offersPopular && this.pickedPopular === false);
  }
  override clearFilters(): void {
    this.pickedPopular = null;
    super.clearFilters();
  }
  /** What narrows the cards themselves. A sort and the match switches do not. */
  get hasNarrowing(): boolean {
    return !!(
      this.selectedColors.size ||
      this.selectedTypes.size ||
      this.selectedRarities.size ||
      this.selectedCmc !== null ||
      this.activeSet !== null
    );
  }
  /** Everything a phone's Filters holds that differs from how Build opens. */
  get hasChanges(): boolean {
    return (
      this.hasNarrowing ||
      this.pickedPopular === false ||
      this.sortDir === 'desc' ||
      this.matchCase ||
      this.matchWord ||
      this.useRegex
    );
  }
  /** Build's Set menu, which its Back closes first. */
  @ViewChild('setChoice') setChoice?: SelectMenuComponent;
  private setMemo?: { sets: SetSummaryDto[]; options: SelectMenuOption[] };
  /** Build's Set list: the shared select menu's rows. Empty after a failure, to offer a retry. */
  get setOptions(): SelectMenuOption[] {
    if (this.setsFailed) return [];
    if (this.setMemo?.sets !== this.allSets)
      this.setMemo = {
        sets: this.allSets,
        options: [
          { value: '', label: 'All sets' },
          ...this.allSets.map((s) => ({ ...setOption(s.code, s.name), detail: s.cardCount })),
        ],
      };
    return this.setMemo.options;
  }
  /** The closed button's words, also while the list is loading or does not hold the set. */
  get chosenSet(): SelectMenuOption {
    const code = this.activeSet;
    if (!code) return { value: '', label: 'All sets' };
    return setOption(code, this.activeSetName);
  }
  chooseSet(code: string): void {
    this.activeSet = code || null;
    this.filterChange$.next();
    this.cdr.markForCheck();
  }

  @HostBinding('class.is-board') get boardClass() {
    return this.boardMode;
  }

  @Output() cardAdd = new EventEmitter<{
    oracleId: string;
    scryfallId: string;
    isCommanderEligible: boolean;
    foil?: boolean;
    etched?: boolean;
    language?: string;
    /** Where the add was clicked, so a deck-context parent can fly the card into its deck. */
    flight?: FlightSource;
  }>();
  @Output() panelClose = new EventEmitter<void>();
  /** A first page is on its way: a host that draws the rows starts again at their top. */
  @Output() newSearch = new EventEmitter<void>();

  // Filter/query/paging state and toggles live in CardSearchBase.
  readonly PAGE_SIZE = 20;

  /** Why the last search failed, or null: the panel says so instead of "No cards found". */
  searchError: SearchFailure | null = null;

  // ---- Filter option lists (colorOptions/rarityOptions differ per view) -------------

  readonly colorOptions = COLOR_CHIPS;

  readonly rarityOptions = RARITY_CHIPS;

  // ---- Search history -----------------------------------------------

  searchHistory: string[] = [];

  private loadSearchHistory(): void {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem('mtg-search-history') || '[]');
      this.searchHistory = Array.isArray(parsed) ? parsed.filter((t) => typeof t === 'string') : [];
    } catch {
      this.searchHistory = [];
    }
  }

  saveSearchTerm(name: string): void {
    if (!name) return;
    this.searchHistory = [...new Set([name, ...this.searchHistory])].slice(0, 200);
    localStorage.setItem('mtg-search-history', JSON.stringify(this.searchHistory));
  }

  // ---- Per-result state ---------------------------------------------

  searchSelectedScryfallId = new Map<string, string>();
  addErrors = new Set<string>();

  // ---- Preview modal ------------------------------------------------

  previewCard: CardDto | null = null;
  previewPrintings: PrintingDto[] = [];
  previewScryfallId: string | null = null;
  previewFlipped = false;
  /** The window was opened on a named printing, which the list may leave out. */
  private previewPinned = false;

  // ---- Internal -----------------------------------------------------

  private destroy$ = new Subject<void>();

  readonly breakpoints = inject(BreakpointsService);
  private readonly largeText = largeText();

  /** A collapsed-navbar screen at large text: the fit answer would lie below the picture and
   * the controls, too far down to see beside its button, so it goes under the title bar. */
  get fitOnTop(): boolean {
    return this.largeText() && this.breakpoints.isNavCollapsed();
  }

  constructor(
    private api: CardApiService,
    protected readonly printings: PrintingsService,
    private cdr: ChangeDetectorRef,
    private elRef: ElementRef,
  ) {
    super();
  }

  /** Cards whose printings are being asked for again, so their Try again shows it. */
  readonly retryingPrintings = new Set<string>();

  /** Why a result's printings did not load, as the card window says it (MtgEngine#1080). */
  printingsFailure(oracleId: string): { message: string } | null {
    return this.printings.failure(oracleId);
  }

  /** What an open picker with no printings says: not "Loading…" once the load has failed. */
  printingsEmptyLabel(oracleId: string): string {
    if (this.printings.has(oracleId)) return 'No printings found';
    return this.printingsFailure(oracleId) ? "Printings didn't load" : 'Loading…';
  }

  retryPrintings(oracleId: string): void {
    this.retryingPrintings.add(oracleId);
    this.loadPrintings(oracleId);
  }

  /** Loads printings through the shared cache and applies this panel's post-load hooks. */
  private loadPrintings(oracleId: string): void {
    this.printings
      .get(oracleId)
      .pipe(takeUntil(this.destroy$))
      .subscribe((printings) => {
        this.retryingPrintings.delete(oracleId);
        if (this.previewCard?.oracleId === oracleId) {
          this.previewPrintings = printings;
          // Build may have opened a saved deck copy outside the returned list.
          if (!this.previewPinned)
            this.previewScryfallId = shownPrintingId(
              printings,
              this.previewCard,
              this.previewScryfallId,
            );
        }
        const row = this.results.find((c) => c.oracleId === oracleId);
        if (row) this.applyDefaultPrinting(row, printings);
        this.cdr.markForCheck();
      });
  }

  // ---- Set menu placement -------------------------------------------

  /** Height cap for the open set menu, px. `null` before the first open. */
  setDropMax: number | null = null;
  /** The menu opens upward when the room below the trigger is not worth using. */
  setDropUp = false;

  /**
   * Measured on open, while the trigger is on screen and the menu is not yet: the panel
   * clips its overflow, so a menu that ignores the panel's bottom edge is simply cut.
   */
  override openSetDrop(): void {
    super.openSetDrop();
    const host = this.elRef.nativeElement as HTMLElement;
    const trigger = host.querySelector('.set-trigger');
    if (trigger) {
      const { up, max } = setMenuPlacement(
        (trigger.closest('.shade') ?? host).getBoundingClientRect(),
        trigger.getBoundingClientRect(),
      );
      this.setDropUp = up;
      // Build's fixed list needs room at the viewport edge as well as at the trigger.
      this.setDropMax = this.workspace ? Math.max(0, max - SET_MENU_MARGIN) : max;
    }
    this.cdr.markForCheck();
  }

  // Keep the picker in the dialog's focus trap, above its clipping and sticky header.
  // The shade spans the viewport. Include the outer margin in the offset so the
  // trigger gap stays the same even when the list is shorter than its cap.
  @ViewChild('setMenu') set setMenu(ref: ElementRef<HTMLElement> | undefined) {
    const menu = ref?.nativeElement;
    if (!menu || !this.workspace) return;
    const room = this.setDropMax! + SET_MENU_MARGIN;
    menu.style[this.setDropUp ? 'bottom' : 'top'] = `calc(100% - ${room}px)`;
    if (menu.showPopover) {
      menu.popover = 'manual';
      menu.showPopover();
    }
    // mutation-gate equivalent `menu.querySelector('input').focus`: The Set menu template always creates its search input with the menu.
    menu.querySelector('input')?.focus({ preventScroll: true });
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (
      this.setDropOpen &&
      !this.elRef.nativeElement.querySelector('.set-dropdown-wrap')?.contains(e.target)
    )
      this.setDropOpen = false;
    if (this.previewCard && !this.elRef.nativeElement.contains(e.target as Node))
      this.closePreview();
  }

  closeSetDrop() {
    this.setDropOpen = false;
    this.elRef.nativeElement.querySelector('.set-trigger')?.focus({ preventScroll: true });
    this.cdr.markForCheck();
  }

  private get searchColorMode(): ColorMode | undefined {
    return this.commanderFilter || !this.selectedColors.size ? undefined : this.filters.colorMode;
  }

  setColorMode(mode: ColorMode): void {
    this.filters.colorMode = mode;
    this.filterChange$.next();
    this.cdr.markForCheck();
  }

  ngOnInit(): void {
    this.loadSearchHistory();
    // Load sets (filtered by current non-set query)
    combineLatest([this.searchText.valueChanges.pipe(startWith('')), this.filterChange$])
      .pipe(
        debounceTime(350),
        filter(() => !this.closedByReader),
        map(([text]) => ({
          q: this.buildNonSetQuery(text ?? ''),
          colorMode: this.searchColorMode,
        })),
        distinctUntilChanged((a, b) => a.q === b.q && a.colorMode === b.colorMode),
        combineLatestWith(this.retrySets$),
        switchMap(([{ q, colorMode }]) =>
          this.readSets(this.api.getSets(q || undefined, colorMode), () => this.cdr.markForCheck()),
        ),
        takeUntil(this.destroy$),
      )
      .subscribe((sets) => {
        this.allSets = sets;
        this.cdr.markForCheck();
      });

    this.searchText.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe((text) => this.awaitTyped(!!text && !!this.collectionId && this.boardMode));
    this.filterChange$.pipe(takeUntil(this.destroy$)).subscribe(() => this.awaitTyped(false));

    // Main search pipeline
    combineLatest([this.searchText.valueChanges.pipe(startWith('')), this.filterChange$])
      .pipe(
        debounceTime(350),
        filter(() => !this.closedByReader),
        map(([text]) => ({
          ...this.askedQuery(text ?? ''),
          sortBy: this.askedSort,
          sortDir: this.sortDir,
          matchCase: this.matchCase,
          matchWord: this.matchWord,
          useRegex: this.useRegex,
        })),
        distinctUntilChanged(
          (a, b) =>
            // Closing clears the results even if the debounce never sees the intervening blank.
            this.searched &&
            !this.askAgain &&
            a.query === b.query &&
            a.colorMode === b.colorMode &&
            a.sortBy === b.sortBy &&
            a.sortDir === b.sortDir &&
            a.matchCase === b.matchCase &&
            a.matchWord === b.matchWord &&
            a.useRegex === b.useRegex,
        ),
        combineLatestWith(this.retrySearch$),
        switchMap(([{ query, sortBy, sortDir, matchCase, matchWord, useRegex, colorMode }]) => {
          this.resetPageRequests();
          this.newSearch.emit();
          if (!query.trim() && !this.workspace) {
            this.searchError = null;
            this.loading = false;
            this.searched = false;
            this.results = [];
            this.hasMore = false;
            this.cdr.markForCheck();
            return of(null);
          }
          if (!query.trim()) query = 'cmc>=0';
          this.loading = true;
          this.searched = true;
          this.cdr.markForCheck();
          const fetch = (offset: number) =>
            this.api.searchCards(
              query,
              this.PAGE_SIZE,
              offset,
              sortBy,
              sortDir,
              matchCase,
              matchWord,
              useRegex,
              colorMode,
            );
          this.fetchPage = this.commanderFilter
            ? commanderPages(fetch, this.deckFormat, this.PAGE_SIZE)
            : fetch;
          return this.firstPage(this.fetchPage(0), (err) => {
            this.searchError = err === null ? null : searchFailure(err);
            this.cdr.markForCheck();
          });
        }),
        takeUntil(this.destroy$),
      )
      .subscribe((res) => {
        if (res !== null) {
          this.results = res;
          this.loadResultOwnership(res.map((c) => c.oracleId));
          this.hasMore = res.length === this.PAGE_SIZE;
          this.loading = false;
          this.flippedIds.clear();
          this.searchSelectedScryfallId.clear();
          this.rowPrintings.clear();
          this.addErrors.clear();
          res.forEach((c) => this.loadResult(c));
          this.showAnswer();
        }
        this.cdr.markForCheck();
      });

    // Load more
    this.nextPages(this.PAGE_SIZE, () => this.cdr.markForCheck())
      .pipe(takeUntil(this.destroy$))
      .subscribe((res) => {
        this.loadResultOwnership(this.results.map((c) => c.oracleId));
        res.forEach((c) => this.loadResult(c));
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.turnWatch?.abort();
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ---- Result helpers -----------------------------------------------

  toggleFlip(oracleId: string, event: MouseEvent): void {
    event.stopPropagation();
    if (this.flippedIds.has(oracleId)) this.flippedIds.delete(oracleId);
    else this.flippedIds.add(oracleId);
    this.cdr.markForCheck();
  }

  /**
   * The printing chosen in a result's set picker, if any. Search results carry the
   * default printing's art, so without this the picture stayed on that printing no
   * matter which set you picked — the art has to follow the choice you just made.
   */
  selectedPrinting(oracleId: string, pinned?: string | null): PrintingDto | null {
    const id = pinned ?? this.searchSelectedScryfallId.get(oracleId);
    if (!id) return null;
    return this.availablePrintings(oracleId).find((p) => p.scryfallId === id) ?? null;
  }

  cardImage(card: CardDto): string | null {
    const p = this.selectedPrinting(card.oracleId);
    if (this.flippedIds.has(card.oracleId)) {
      const back = p?.imageUriNormalBack ?? card.imageUriNormalBack;
      if (back) return back;
    }
    return p?.imageUriSmall ?? card.imageUriSmall;
  }

  /** Full-resolution art for the board-mode tiles; the small image is thumbnail-only. */
  tileImage(card: CardDto): string | null {
    const p = this.selectedPrinting(card.oracleId);
    if (this.flippedIds.has(card.oracleId)) {
      const back = p?.imageUriNormalBack ?? card.imageUriNormalBack;
      if (back) return back;
    }
    return p?.imageUriNormal ?? p?.imageUriSmall ?? card.imageUriNormal ?? card.imageUriSmall;
  }

  /** Stable identity so appended pages never replay the earlier tiles' entrances. */
  trackResult(_i: number, card: CardDto): string {
    return card.oracleId;
  }

  // ---- Board-mode tile clicks -------------------------------------
  //
  // The same click language as the deck and collection grids: a single click toggles
  // the card's description overlay, a quick second click opens the preview modal.

  tileInfoId: string | null = null;
  private lastTileClick: { id: string; time: number } | null = null;

  /** The result whose quantity sheet a touch tap opened (MtgEngine#244). */
  qtySheetCard: CardDto | null = null;

  onTileClick(card: CardDto, e: MouseEvent): void {
    e.stopPropagation();
    // A finger cannot hover, so the strip never appears for it: one tap raises the
    // result's controls in the quantity sheet, as on the deck and collection grids.
    if (isTouchTap(e, this.breakpoints.isTouch)) {
      this.lastTileClick = null;
      this.tileInfoId = null;
      this.qtySheetCard = card;
      this.cdr.markForCheck();
      return;
    }
    const now = performance.now();
    if (this.lastTileClick?.id === card.oracleId && now - this.lastTileClick.time < 350) {
      this.lastTileClick = null;
      this.tileInfoId = null;
      this.openPreview(card);
      return;
    }
    this.lastTileClick = { id: card.oracleId, time: now };
    this.tileInfoId = this.tileInfoId === card.oracleId ? null : card.oracleId;
    this.cdr.markForCheck();
  }

  closeQtySheet(): void {
    this.qtySheetCard = null;
    this.cdr.markForCheck();
  }

  openPreviewFromSheet(card: CardDto): void {
    this.closeQtySheet();
    this.openPreview(card);
  }

  typeLine(card: CardDto): string {
    return buildTypeLine(card);
  }

  /** Until the list arrives the result itself supplies the option, picture and finishes. */
  private readonly rowPrintings = new Map<string, PrintingDto[]>();

  private loadResult(card: CardDto): void {
    const { oracleId, scryfallId, setCode } = card;
    if (scryfallId && setCode && !this.printings.has(oracleId)) {
      this.rowPrintings.set(oracleId, [
        {
          ...card,
          scryfallId,
          setCode,
          setName: setCode.toUpperCase(),
          collectorNumber: card.collectorNumber ?? null,
        },
      ]);
    }
    this.applyDefaultPrinting(card, []);
    this.loadPrintings(oracleId);
  }

  private availablePrintings(oracleId: string): PrintingDto[] {
    const list = this.printings.cached(oracleId);
    return list?.length ? list : (this.rowPrintings.get(oracleId) ?? []);
  }

  /** Keep the reader's pick or the row's printing. Only a list missing it needs a stand-in. */
  private applyDefaultPrinting(card: CardDto, printings: PrintingDto[]): void {
    const id = shownPrintingId(printings, card, this.searchSelectedScryfallId.get(card.oracleId));
    if (id) this.searchSelectedScryfallId.set(card.oracleId, id);
  }

  onSelectFocus(oracleId: string): void {
    if (!this.printings.has(oracleId)) this.loadPrintings(oracleId);
  }

  /**
   * Printings mapped to select-menu options, memoized per cached printings array so
   * change detection reuses the same reference instead of rebuilding every pass.
   */
  private printingOptionsCache = new Map<
    string,
    { src: PrintingDto[]; opts: SelectMenuOption[] }
  >();

  printingOptions(oracleId: string): SelectMenuOption[] {
    const printings = this.availablePrintings(oracleId);
    const hit = this.printingOptionsCache.get(oracleId);
    if (hit && hit.src === printings) return hit.opts;
    const opts = buildPrintingOptions(printings);
    this.printingOptionsCache.set(oracleId, { src: printings, opts });
    return opts;
  }

  // ---- Search history suggestions ------------------------------------

  histOpen = false;

  dismissHistory(event: Event) {
    if (this.histOpen && this.histSuggestions.length) event.preventDefault();
    this.histOpen = false;
  }

  get histSuggestions(): string[] {
    const q = (this.searchText.value ?? '').trim().toLowerCase();
    return this.searchHistory.filter((h) => !q || h.toLowerCase().includes(q)).slice(0, 8);
  }

  pickHistory(h: string): void {
    this.searchText.setValue(h);
    this.histOpen = false;
    this.cdr.markForCheck();
  }

  closeHistSoon(): void {
    setTimeout(() => {
      this.histOpen = false;
      this.cdr.markForCheck();
    }, 120);
  }

  onSetChange(oracleId: string, scryfallId: string): void {
    this.searchSelectedScryfallId.set(oracleId, scryfallId);
    this.addErrors.delete(oracleId);
    // The art is derived from this selection, so the view has to be repainted.
    this.cdr.markForCheck();
  }

  ownedEntry(oracleId: string, printing?: string | null): CollectionCardDto | undefined {
    return (
      this.gridRules.ownedEntry(
        this.resultOwned.length ? this.resultOwned : this.ownedCards,
        oracleId,
        printing ?? this.searchSelectedScryfallId.get(oracleId),
        this.addLanguage,
      ) ?? undefined
    );
  }
  decrementOwned(oracleId: string, finish: CardFinish, printing?: string | null): void {
    this.copyDecrement.emit({
      oracleId,
      scryfallId: printing ?? this.searchSelectedScryfallId.get(oracleId),
      language: this.addLanguage,
      finish,
    });
  }

  // ---- Finish counters (MtgEngine#637) ------------------------------
  //
  // Each result's strip, its touch sheet and the preview modal carry the collection card
  // modal's finish counter. A `+` goes out as an add (a delta, so it is right whatever the
  // panel last read), a `−` as the host's copy change. An add is not shown until the server
  // answers: a first copy waits busy on a stand-in row, then takes the answered row.

  /** The copies the collection holds of the printing on view, or the stand-in of a first add. */
  counterRow(oracleId: string, printing?: string | null): FinishCounts | null {
    return this.ownedEntry(oracleId, printing) ?? this.pendingAdd(oracleId, printing)?.row ?? null;
  }

  /** A first copy has no row to show until the server answers: its finish waits busy. */
  counterBusy(oracleId: string, printing?: string | null): readonly CardFinish[] {
    return (
      (!this.ownedEntry(oracleId, printing) && this.pendingAdd(oracleId, printing)?.busy) ||
      NOT_BUSY
    );
  }

  /** The finishes the printing on view comes in; null offers all three when unknown. */
  counterFinishes(oracleId: string, printing?: string | null): readonly CardFinish[] | null {
    const id = printing ?? this.addPrintingId(oracleId);
    return this.selectedPrinting(oracleId, id)?.finishes ?? null;
  }

  changeFinish(card: CardDto, change: FinishChange): void {
    if (change.delta > 0) this.addCard(card, undefined, change.finish);
    else this.decrementOwned(card.oracleId, change.finish);
  }

  changePreviewFinish(change: FinishChange): void {
    if (!this.previewCard) return;
    if (change.delta > 0) this.addPreviewCard(change.finish);
    else this.decrementOwned(this.previewCard.oracleId, change.finish, this.previewScryfallId);
  }

  /** The adds this panel has sent and the server has not answered, oldest first. */
  private addsInFlight: PanelAdd[] = [];

  private pendingAdd(
    oracleId: string,
    printing?: string | null,
  ): { row: FinishCounts; busy: CardFinish[] } | null {
    const scryfallId = printing ?? this.addPrintingId(oracleId);
    const finishes = this.addsInFlight
      .filter(
        (a) =>
          a.oracleId === oracleId && a.scryfallId === scryfallId && a.language === this.addLanguage,
      )
      .map((a) => a.finish);
    if (!finishes.length) return null;
    const key = `${oracleId}|${scryfallId}|${this.addLanguage}|${finishes.join()}`;
    let hit = this.standIns.get(key);
    if (!hit) {
      const row = finishes.reduce((r, f) => withFinishQuantity(r, f, 1), NO_COPIES as FinishCounts);
      hit = { row, busy: finishes };
      this.standIns.set(key, hit);
    }
    return hit;
  }

  /** One stand-in per pending set, so a counter sees no change between checks. */
  private standIns = new Map<string, { row: FinishCounts; busy: CardFinish[] }>();

  private trackAdd(oracleId: string, scryfallId: string, finish: CardFinish): void {
    if (!this.collectionId) return;
    this.addsInFlight = [
      ...this.addsInFlight,
      { oracleId, scryfallId, language: this.addLanguage, finish },
    ];
  }

  /**
   * The server's answers, heard from the first collection on (a deck has none to hear). An
   * add's answer ends its wait (the answered row reaches the page through `ownedCards`). A
   * row the page does not hold changes only here: the store patches the rows on the page,
   * and the panel reads rows from every page.
   */
  private listenForAnswers(): void {
    this.injector
      .get(Actions)
      .pipe(
        ofType(
          CollectionActions.addCardSuccess,
          CollectionActions.addCardFailure,
          CollectionActions.updateCardSuccess,
          CollectionActions.removeCardSuccess,
        ),
        takeUntil(this.destroy$),
      )
      .subscribe((action) => {
        if (action.collectionId !== this.collectionId) return;
        if (action.type === CollectionActions.removeCardSuccess.type)
          this.resultOwned = this.resultOwned.filter((r) => r.id !== action.cardId);
        else if (action.type === CollectionActions.updateCardSuccess.type) {
          if (!this.ownedCards.some((r) => r.id === action.card.id))
            this.resultOwned = this.resultOwned.map((r) =>
              r.id === action.card.id ? action.card : r,
            );
        } else {
          const answered =
            action.type === CollectionActions.addCardSuccess.type
              ? this.addsInFlight.findIndex(
                  (a) =>
                    a.oracleId === action.card.oracleId && a.scryfallId === action.card.scryfallId,
                )
              : 0;
          this.addsInFlight = this.addsInFlight.filter((_, i) => i !== Math.max(answered, 0));
        }
        this.cdr.markForCheck();
      });
  }

  isInDeck(card: CardDto): boolean {
    return this.deckCards.some((c) => c.oracleId === card.oracleId);
  }

  deckCount(oracleId: string): number {
    return finishTotal(this.deckRow(oracleId));
  }

  /** The deck's copies of a card, per finish, across every board it is on. */
  deckRow(oracleId: string): FinishCounts {
    // Every result's tab reads it on every check: one object per card while the deck stands,
    // so the tab sees no change and nothing is summed again.
    if (this.deckRows.cards !== this.deckCards)
      this.deckRows = { cards: this.deckCards, rows: new Map() };
    let row = this.deckRows.rows.get(oracleId);
    if (!row) {
      const rows = this.deckCards.filter((c) => c.oracleId === oracleId);
      row = {
        quantity: rows.reduce((n, c) => n + c.quantity, 0),
        quantityFoil: rows.reduce((n, c) => n + c.quantityFoil, 0),
        quantityEtched: rows.reduce((n, c) => n + (c.quantityEtched ?? 0), 0),
      };
      this.deckRows.rows.set(oracleId, row);
    }
    return row;
  }

  /** deckRow's answers for the deck they were summed from. */
  private deckRows: { cards: CollectionCardDto[]; rows: Map<string, FinishCounts> } = {
    cards: [],
    rows: new Map(),
  };

  /**
   * The copies a result's count tab shows (MtgEngine#635): in the deck, or owned in the
   * collection. None while picking a commander, where the deck's count only crowds the row.
   */
  countRow(oracleId: string): FinishCounts | null {
    if (!this.isDeckContext) return this.ownedEntry(oracleId) ?? null;
    return this.commanderFilter ? null : this.deckRow(oracleId);
  }

  removeFromDeck(card: CardDto): void {
    this.cardRemove.emit(card.oracleId);
  }

  @Input() ruleDeck: SearchDeck | null = null;
  @Input() ruleBoard: BoardKey = 'main';
  @Input() deckId = '';
  @Output() boardChange = new EventEmitter<BoardKey>();
  private prediction?: {
    deck: SearchDeck;
    board: string;
    warnings: ReturnType<typeof searchWarnings>;
  };
  /** Proposed additions use the full deck, even when the results show counts on just one board. */
  resultWarnings(card: CardDto) {
    const deck = this.ruleDeck;
    if (!deck || this.commanderFilter) return [];
    if (this.prediction?.deck !== deck || this.prediction.board !== this.ruleBoard)
      this.prediction = {
        deck,
        board: this.ruleBoard,
        warnings: searchWarnings(deck, this.ruleBoard),
      };
    return this.prediction.warnings(card);
  }

  /** The row default or reader's choice, with the single known printing for an unselected card. */
  private addPrintingId(oracleId: string): string | undefined {
    const picked = this.searchSelectedScryfallId.get(oracleId);
    if (picked) return picked;
    const printings = this.printings.cached(oracleId);
    return printings?.length === 1 ? printings[0].scryfallId : undefined;
  }

  /**
   * The API lists available finishes in regular, foil, etched order. The card's own finishes
   * speak for its own printing only; another one gets a regular copy until its list tells.
   */
  defaultFinish(card: CardDto, id?: string | null): CardFinish {
    const listed = this.counterFinishes(card.oracleId, id)?.[0];
    if (listed) return listed;
    const used = id === undefined ? (this.addPrintingId(card.oracleId) ?? card.scryfallId) : id;
    return (used && used === card.scryfallId ? card.finishes?.[0] : undefined) ?? 'nonfoil';
  }

  addCard(card: CardDto, e?: Event, finish: CardFinish = this.defaultFinish(card)): void {
    const scryfallId = this.addPrintingId(card.oracleId) ?? card.scryfallId;
    if (!scryfallId) {
      this.addErrors.add(card.oracleId);
      this.cdr.markForCheck();
      return;
    }
    this.addErrors.delete(card.oracleId);
    this.cardAdd.emit({
      oracleId: card.oracleId,
      scryfallId,
      isCommanderEligible: DeckCommanders.eligible(card, this.deckFormat),
      foil: finish === 'foil',
      ...(finish === 'etched' ? { etched: true } : {}),
      ...(this.addLanguage === 'en' ? {} : { language: this.addLanguage }),
      flight: this.rowFlight(e, card),
    });
    this.trackAdd(card.oracleId, scryfallId, finish);
    if (card.name) this.saveSearchTerm(card.name);
  }

  /** The clicked row's or tile's art, carried on the add event as the flight source. */
  private rowFlight(e: Event | undefined, card: CardDto): FlightSource | undefined {
    const row = (e?.currentTarget as HTMLElement | null)?.closest(
      '.result-row, .result-tile, app-deck-build-row',
    );
    const from = row
      ?.querySelector('.result-art, .tile-art, app-tile-art')
      ?.getBoundingClientRect();
    if (!from) return undefined;
    const chosen = this.selectedPrinting(card.oracleId);
    const imageUrl =
      chosen && chosen.scryfallId !== card.scryfallId && !isDefaultPrinting(chosen, card)
        ? (chosen.imageUriSmall ?? chosen.imageUriNormal)
        : card.imageUriArtCrop || card.imageUriSmall || card.imageUriNormal || null;
    return { from, imageUrl };
  }

  /** With a single known printing there is nothing to choose — show it as plain text. */
  singlePrintingLabel(oracleId: string): string | null {
    return this.singlePrintingOption(oracleId)?.label ?? null;
  }

  /** The same lone printing, as the option, so the text can carry its set symbol too. */
  singlePrintingOption(oracleId: string): SelectMenuOption | null {
    if (!this.printings.has(oracleId)) return null;
    const opts = this.printingOptions(oracleId);
    return opts.length === 1 ? opts[0] : null;
  }

  onDragStart(card: CardDto, event: DragEvent): void {
    const scryfallId = this.addPrintingId(card.oracleId) ?? card.scryfallId;
    if (!scryfallId) {
      event.preventDefault();
      return;
    }
    this.addErrors.delete(card.oracleId);
    if (event.dataTransfer) {
      const finish = this.defaultFinish(card);
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData(
        'application/x-search-card',
        JSON.stringify({
          oracleId: card.oracleId,
          scryfallId,
          language: this.addLanguage,
          foil: finish === 'foil',
          etched: finish === 'etched',
        }),
      );
      if (DeckCommanders.eligible(card, this.deckFormat)) {
        event.dataTransfer.setData('application/x-commander-card', '1');
      }
      const artEl = (event.target as HTMLElement)
        .closest('.result-row')
        ?.querySelector('.result-art') as HTMLElement | null;
      if (artEl)
        event.dataTransfer.setDragImage(artEl, artEl.offsetWidth / 2, artEl.offsetHeight / 2);
    }
  }

  highlightParts(text: string): { text: string; match: boolean }[] {
    const q = (this.searchText.value ?? '').trim();
    if (!q) return [{ text, match: false }];
    const escaped = escapeRegExp(q);
    const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
    const testRe = new RegExp(`^${escaped}$`, 'i');
    return parts.filter((p) => p.length > 0).map((p) => ({ text: p, match: testRe.test(p) }));
  }

  // ---- Preview modal ------------------------------------------------

  @ViewChild(CardModalComponent) private previewModal?: CardModalComponent;

  /** `printing` is null for a deck row that saved none: its own card's picture is on the row. */
  openPreview(card: CardDto, printing?: string | null): void {
    this.previewCard = card;
    this.previewFlipped = false;
    const cached = this.printings.cached(card.oracleId);
    this.previewPrintings = cached ?? [];
    const named = printing === null ? card.scryfallId : printing;
    this.previewPinned = !!named;
    this.previewScryfallId =
      named ||
      shownPrintingId(
        this.previewPrintings,
        card,
        printing === null ? undefined : this.searchSelectedScryfallId.get(card.oracleId),
      );
    if (!cached) this.loadPrintings(card.oracleId);
    this.cdr.markForCheck();
  }

  closePreview(): void {
    this.previewCard = null;
    this.cdr.markForCheck();
  }

  addPreviewCard(finish?: CardFinish): void {
    if (!this.previewCard) return;
    const scryfallId =
      this.previewScryfallId ??
      this.addPrintingId(this.previewCard.oracleId) ??
      this.previewCard.scryfallId;
    if (!scryfallId) return;
    finish ??= this.defaultFinish(this.previewCard, scryfallId);
    const from = this.previewModal?.artRect();
    this.cardAdd.emit({
      oracleId: this.previewCard.oracleId,
      scryfallId,
      isCommanderEligible: DeckCommanders.eligible(this.previewCard, this.deckFormat),
      foil: finish === 'foil',
      ...(finish === 'etched' ? { etched: true } : {}),
      ...(this.addLanguage === 'en' ? {} : { language: this.addLanguage }),
      flight: from ? { from, imageUrl: this.previewModal?.artImageUrl ?? null } : undefined,
    });
    this.trackAdd(this.previewCard.oracleId, scryfallId, finish);
  }

  /** Only a row on the viewed board and printing may supply editable counts.
   * As in Build, an unpinned row is a fallback after an exact printing. */
  previewRow(card: CardDto): CollectionCardDto | null {
    if (this.commanderFilter) return null;
    const matches = (row: CollectionCardDto) =>
      row.oracleId === card.oracleId && (row.board ?? 'main') === this.ruleBoard;
    return (
      this.deckCards.find((row) => matches(row) && row.scryfallId === this.previewScryfallId) ??
      this.deckCards.find((row) => matches(row) && !row.scryfallId) ??
      null
    );
  }

  close(): void {
    this.panelClose.emit();
  }

  // ---- Internals ----------------------------------------------------

  private resetPanel(): void {
    this.commanderSheet = null;
    this.resetPageRequests();
    if (this.searchText.value) this.searchText.setValue('');
    this.hasMore = false;
    this.results = [];
    this.searched = false;
    this.searchError = null;
    this.loading = false;
    this.flippedIds.clear();
    this.searchSelectedScryfallId.clear();
    this.rowPrintings.clear();
    this.addErrors.clear();
    this.previewCard = null;
    this.tileInfoId = null;
    this.qtySheetCard = null;
  }

  private askedQuery(text: string) {
    const query = this.buildQuery(text);
    // One letter is not searched (buildNonSetQuery), so it is not a typed name yet.
    const typed = text.trim().length >= 2;
    // The start query is its own color rule, so a mode left on the pips must not change it.
    if (!query && !typed && this.unaskedQuery)
      return { query: this.unaskedQuery, colorMode: undefined };
    // Filters alone still browse the pool. A typed name or a picked set finds any card.
    const pool = !typed && !this.activeSet ? this.browseTerm : null;
    return {
      query: [query, pool].filter(Boolean).join(' '),
      colorMode: this.searchColorMode,
    };
  }

  private buildQuery(text: string): string {
    const base = this.buildNonSetQuery(text);
    const setToken = this.activeSet ? `s:${this.activeSet}` : '';
    const cmdrToken = this.commanderFilter
      ? 't:legendary f:' + (this.deckFormat ?? 'commander')
      : '';
    return [base, setToken, cmdrToken].filter(Boolean).join(' ');
  }
}
