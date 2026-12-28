import { ColorMode } from '../../utils/color-filter';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  HostListener,
  Input,
  NgZone,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ownedPattern } from '../../utils/owned-query';
import { CardFilters, SortBy } from '../../models/card-filters';
import { CollectionCardDto } from '../../models/card.models';
import { CardLanguage } from '../../services/card-languages.service';
import {
  CollectionFiltersComponent,
  HostChoices,
} from '../collection-filters/collection-filters.component';
import { FilterChip, FilterChipsComponent } from '../filter-chips/filter-chips.component';
import { FilterFacetsComponent } from '../filter-facets/filter-facets.component';
import { navBarBottom } from '../../shared/shell-metrics';
import { AvailableFacets } from '../../services/card-grid-filter.service';
import {
  COLOR_CHIPS,
  TYPE_CHIPS,
  SEARCH_TYPE_CHIPS,
  CMC_CHIPS,
  RARITY_CHIPS,
  SORT_CHIPS,
  CLEAR_CHIPS,
} from '../filter-chips/filter-chip-sets';
import { SelectMenuComponent, SelectMenuOption } from '../select-menu/select-menu.component';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';

/**
 * The filter bar above a card grid: a name box with suggestions, the facet chips, and a
 * zoom stepper, with slots for whatever else the page keeps up there.
 *
 * The collection grid and the deck grid had a bar each — same name box, same suggestion
 * menu, same zoom stepper, same labelled-column chrome under two sets of class names
 * (`cbar-*` and `fbar-*`) that had already drifted apart in font size and spacing. This
 * is the one bar; the per-page controls arrive by projection, not by a copy of the
 * layout:
 *
 *   [cgfLeft]  — collection: the cover picker · deck: Group By and Layout
 *   [cgfRight] — collection: select / group / display · deck: the density pickers
 *
 * `filters` is the caller's own `CardFilters`, mutated in place. That is deliberate: the
 * page holds the filter state, this bar is only its controls, and `filtersChange` fires
 * after every mutation so an OnPush page can mark itself.
 */
@Component({
  selector: 'app-card-grid-filters',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    FilterChipsComponent,
    FilterFacetsComponent,
    DialogFocusDirective,
    SelectMenuComponent,
    CollectionFiltersComponent,
  ],
  templateUrl: './card-grid-filters.component.html',
  styleUrls: ['./card-grid-filters.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardGridFiltersComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) filters!: CardFilters;
  @Input() serverSearch = false;
  @Input() serverQueryError = '';
  get queryError(): string {
    if (this.serverSearch) return this.serverQueryError;
    return this.filters.regex
      ? ownedPattern(this.filters.query, this.filters.matchCase, this.filters.matchWord).error
      : '';
  }

  /** Card names offered under the box. Already narrowed by the caller. */
  @Input() suggestions: string[] = [];
  @Input() binderCards: CollectionCardDto[] = [];
  /** Empty takes each bar's own words. */
  @Input() placeholder = '';
  /**
   * The field's accessible name, for a host whose placeholder is shorter than what the box
   * does: the placeholder has to fit a phone's room, the name does not.
   */
  @Input() searchLabel = '';

  /**
   * Colour / type / CMC chips, the Set picker and the sort chips. All three deck
   * layouts offer facets and use Group By instead of sort chips.
   */
  @Input() @HostBinding('class.is-faceted') facets = false;

  /** Set picker options; omit for a grid with no set filter. */
  @Input() setOptions: SelectMenuOption[] | null = null;

  /**
   * The Name / CMC sort chips. Off for a grid that orders itself another way — the deck
   * grid's Group By already decides its order, and two controls claiming to sort the same
   * cards is worse than one.
   */
  @Input() sortControls = true;

  /**
   * Which facet values the page's cards actually contain, from
   * `CardGridFilterService.facetsPresent`. Chips outside this are dropped, so a mono-red
   * collection does not offer five colours it has none of.
   *
   * Null leaves every chip on — a page that cannot say what it holds gets the full set
   * rather than an empty bar.
   */
  @Input() available: AvailableFacets | null = null;

  @Input() zoomLabel = '';
  @Input() canZoomIn = true;
  @Input() canZoomOut = true;

  /** Any mutation of `filters` — the page re-reads its grid and marks for check. */
  @Output() filtersChange = new EventEmitter<void>();
  /** A suggestion was chosen; the query is already set to it. */
  @Output() suggestionPicked = new EventEmitter<string>();
  @Output() zoomIn = new EventEmitter<void>();
  @Output() zoomOut = new EventEmitter<void>();

  @Input() sharedDeck = false;
  @ViewChild(FilterFacetsComponent) facetPanel?: FilterFacetsComponent;
  @ViewChild('menuTrigger') private menuTrigger!: ElementRef<HTMLButtonElement>;

  /** The search and Filters of `panelBar`; the only bar `clearToSearch` serves. */
  @ViewChild(CollectionFiltersComponent) private collectionFilters!: CollectionFiltersComponent;

  private readonly allColorChips = COLOR_CHIPS;

  /**
   * The collection's bar: its search field, its Filters panel and its token row, laid out as
   * `:host(.has-owned)` in the stylesheet says. The deck wears it too.
   */
  @Input() @HostBinding('class.has-owned') panelBar = false;
  /** With `panelBar`: the page's own display controls ([cgfLeft], [cgfRight]), behind View. */
  @Input() @HostBinding('class.has-view-menu') viewMenu = false;
  /** `panelBar` choices a page makes from its own cards, in place of a binder's. */
  @Input() local: HostChoices | null = null;
  /** `panelBar`: what is shown of what, under the tokens. */
  @Input() countNote: string | null = null;
  @Input() languages: CardLanguage[] | null = null;
  @Input() binderId = '';
  @Input() offline = false;
  @Input() matchingCopies?: number | null;
  @Input() copies = 0;
  @Input() showColorMode = false;

  /**
   * The chips of the bar without `panelBar`. `Token` and `Other` join on a phone: the bar
   * sits one tap from the card search panel there, which always offers nine, and two blocks
   * disagreeing about what types exist is the drift the shared filter block exists to prevent.
   */
  private get allTypeChips(): readonly FilterChip[] {
    return this.isPhone ? SEARCH_TYPE_CHIPS : TYPE_CHIPS;
  }
  private readonly allCmcChips = CMC_CHIPS;
  private readonly allRarityChips = RARITY_CHIPS;
  readonly sortChips = SORT_CHIPS;
  readonly clearChips = CLEAR_CHIPS;
  /** Chips that act as buttons rather than toggles never read as active. */
  readonly none: ReadonlySet<string> = new Set<string>();

  suggOpen = false;

  /**
   * Phone width. Three things differ by breakpoint and need a template decision. They
   * cannot be expressed in the stylesheet:
   *
   *  - the Set picker sits in its own labelled column on the controls line at desktop
   *    (where it has always been), and rides the CMC line on a phone (where a sixth
   *    labelled column does not fit). CSS cannot move a node between two parents.
   *  - the type chip list — see `allTypeChips`.
   *  - the shared deck puts Clear in the menu footer above phone width.
   *
   * The width itself lives in BreakpointsService, with the others.
   */
  get isPhone(): boolean {
    return this.breakpoints.isPhone();
  }

  /**
   * The controls menu, which CSS shows only while the bar is too narrow to lay them out
   * on the line. Kept here rather than in each page because the bar owns the layout that
   * decides whether the menu exists at all.
   */
  menuOpen = false;
  menuOpensUp = false;

  @HostBinding('class.cgf-covering') get covering(): boolean {
    return this.menuOpen && this.coverForm;
  }

  /** Whether the open panel covers the page. Still true while it closes. */
  get coverForm(): boolean {
    return (
      this.sharedDeck &&
      this.facetPanel?.collapsed === false &&
      (this.isPhone || (this.breakpoints.isShortLandscape() && this.breakpoints.isNavCollapsed()))
    );
  }

  toggleMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.menuOpen = !this.menuOpen;
    this.placeMenu();
    // View sits before the token row, its menu after it: from the keyboard (`detail` 0) focus
    // goes into the menu rather than through the tokens first.
    if (!this.menuOpen || !this.viewMenu || event.detail) return;
    this.cdr.detectChanges();
    this.host.nativeElement
      .querySelector<HTMLElement>('.cgf-clusters :is(button, [tabindex="0"]):not(:disabled)')
      ?.focus({ preventScroll: true });
  }

  /** Filters is opening: one panel at a time. */
  closeForFilters(): void {
    this.suggOpen = false;
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.placeMenu();
  }

  closeFilters(): void {
    this.menuOpen = false;
    this.placeMenu();
    this.menuTrigger.nativeElement.focus({ preventScroll: true });
  }

  private board: Element | null = null;
  private readonly onBoardScroll = (event: Event) => {
    if (event.target !== this.board) return;
    // An absolute panel scrolls with the board, even when its button scrolls out of view.
    const panel = this.host.nativeElement.querySelector('.cgf-clusters');
    if (panel && getComputedStyle(panel).position === 'fixed') this.placeMenu(true);
  };

  private watchBoard(board: Element | null): void {
    if (board === this.board) return;
    this.board?.removeEventListener('scroll', this.onBoardScroll);
    this.board = board;
    board?.addEventListener('scroll', this.onBoardScroll, { passive: true });
  }

  /** A layout change or a board scroll can move the bar while its controls are still open. */
  placeMenu(scrolled = false): void {
    const bar = this.host.nativeElement;
    if (this.menuOpen) {
      const parent = bar.closest('.groups-area, .grid-area');
      const board = parent?.matches('.groups-area') ? parent : null;
      const trigger = board && this.menuTrigger ? this.menuTrigger.nativeElement : bar;
      const box = trigger.getBoundingClientRect();
      const viewport = bar.ownerDocument.defaultView?.innerHeight ?? 667;
      const bounds = parent?.getBoundingClientRect();
      const barBottom = navBarBottom(bar.ownerDocument);
      const boundary = Math.max(barBottom, bounds?.top ?? barBottom);
      // Filtering can shorten the board and scroll it back under a still-visible button.
      const visibleBottom = Math.min(viewport, bounds?.bottom ?? viewport);
      if (scrolled && (box.bottom <= boundary || box.top >= visibleBottom)) {
        this.menuOpen = false;
      } else {
        this.watchBoard(board);
        const place = gridMenuPlacement(box, viewport, boundary, board ? barBottom : boundary);
        const bottom = viewport - box.top + 8 + 'px';
        this.menuOpensUp = place.up;
        bar.classList.toggle('cgf-overlay', !!place.overlay);
        bar.style.setProperty('--cgf-overlay-bottom', place.overlay ? bottom : null);
        bar.style.setProperty('--cgf-menu-top', box.bottom + 8 + 'px');
        bar.style.setProperty('--cgf-menu-bottom', bottom);
        bar.style.setProperty('--cgf-menu-room', place.height + 'px');
      }
    }
    if (!this.menuOpen) {
      this.watchBoard(null);
      bar.classList.remove('cgf-overlay');
      bar.style.removeProperty('--cgf-overlay-bottom');
    }
    this.cdr.markForCheck();
  }

  /**
   * The width at which the stylesheet stops using the menu and lays the controls out on
   * the bar. Kept in step with the `@container` query in the stylesheet by hand — there
   * is no way to read a container query back from script.
   */
  private static readonly WIDE_AT = 1440;

  private resize?: ResizeObserver;

  constructor(
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
    private zone: NgZone,
    private breakpoints: BreakpointsService,
  ) {}

  /**
   * Once the bar is wide enough, CSS lays the controls out inline and hides the button
   * that opens the menu — so an open menu would have nothing left to close it, and it
   * stayed open through the resize and after it. Closing it here on the way past the
   * breakpoint is the only place that can see that happen: the bar's width changes
   * without the window's whenever the search panel opens beside it.
   */
  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined') return;
    const bar = this.host.nativeElement;
    const root = bar.ownerDocument.documentElement;
    this.zone.runOutsideAngular(() => {
      this.resize = new ResizeObserver((entries) => {
        // The bar pins only while it leaves the page its share of the screen (MtgEngine#705).
        // The bar's own box changes with a longer token or a larger text size; `html` is
        // `height: 100%`, so its box is the viewport and catches a screen that turns. A class,
        // not a binding: no change detection runs for it.
        bar.classList.toggle(
          'cgf-unpinned',
          !barPins(bar.offsetHeight, root.getBoundingClientRect().height),
        );
        const width = entries.find((e) => e.target === bar)?.contentRect.width ?? 0;
        if (this.menuOpen) {
          this.zone.run(() => {
            if (width >= CardGridFiltersComponent.WIDE_AT) this.menuOpen = false;
            this.placeMenu();
          });
        }
      });
      this.resize.observe(bar);
      this.resize.observe(root);
    });
  }

  ngOnDestroy(): void {
    this.watchBoard(null);
    this.resize?.disconnect();
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (this.menuOpen && !this.host.nativeElement.contains(e.target as Node)) {
      this.menuOpen = false;
      this.placeMenu();
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (this.menuOpen && !event.defaultPrevented && !SelectMenuComponent.isAnyOpen()) {
      // From inside View's menu, focus goes back to View.
      const inside = this.viewMenu && !!(event.target as Element).closest?.('.cgf-clusters');
      this.menuOpen = false;
      this.placeMenu();
      if (inside) this.menuTrigger.nativeElement.focus({ preventScroll: true });
    }
  }

  // ---- Chip rows, narrowed to what the page actually holds ------------
  //
  // Memoized on the availability object plus the live selection: these bind in the
  // template, so rebuilding the arrays every change-detection pass would hand
  // app-filter-chips a new `chips` identity each time and re-render every row.

  private chipMemo = new Map<string, { key: string; value: FilterChip[] }>();

  /**
   * Chips present in the cards, plus any the user has already switched on. Keeping an
   * active chip is what stops a filter becoming impossible to undo: narrow a collection
   * until nothing red is left and the red pip would otherwise vanish while still filtering.
   */
  private offered(
    name: string,
    chips: readonly FilterChip[],
    present: ReadonlySet<string> | undefined,
    active: ReadonlySet<string>,
  ): FilterChip[] {
    // Never narrowed on a phone. Narrowing is right on a desktop bar — a mono-red
    // collection has no business offering five colours — but on a phone the deck bar sits
    // one tap from the search panel, which cannot narrow to anything, and two blocks
    // offering different chips is exactly the "why don't these look the same" defect the
    // shared component exists to prevent.
    if (this.isPhone) return chips as FilterChip[];
    if (!present) return chips as FilterChip[];
    const key = `${[...present].sort().join(',')}|${[...active].sort().join(',')}`;
    const m = this.chipMemo.get(name);
    if (m && m.key === key) return m.value;
    const value = chips.filter((c) => present.has(c.code) || active.has(c.code));
    this.chipMemo.set(name, { key, value });
    return value;
  }

  get colorChips(): FilterChip[] {
    return this.offered('color', this.allColorChips, this.available?.colors, this.filters.colors);
  }

  get typeChips(): FilterChip[] {
    return this.offered('type', this.allTypeChips, this.available?.types, this.filters.types);
  }

  get rarityChips(): FilterChip[] {
    return this.offered(
      'rarity',
      this.allRarityChips,
      this.available?.rarities,
      this.filters.rarities,
    );
  }

  get cmcChips(): FilterChip[] {
    return this.offered('cmc', this.allCmcChips, this.available?.cmc, this.activeCmc);
  }

  /** A row with nothing left to offer is a caption over an empty space. */
  get hasAnyFacetChips(): boolean {
    return (
      this.colorChips.length > 0 ||
      this.typeChips.length > 0 ||
      this.rarityChips.length > 0 ||
      this.cmcChips.length > 0
    );
  }

  get sortDirChips() {
    return [{ code: 'dir', label: this.filters.sortDir === 'asc' ? '▲' : '▼' }];
  }

  /** Single-select facets read as one-entry sets, which is what a chip row expects. */
  get activeSort(): ReadonlySet<string> {
    return this.filters.activeAsSet(this.filters.sort);
  }

  get activeCmc(): ReadonlySet<string> {
    return this.filters.activeAsSet(this.filters.cmc);
  }

  onQuery(value: string): void {
    this.filters.query = value;
    this.suggOpen = true;
    this.changed();
  }

  onSet(code: string): void {
    this.filters.selectSet(code === '__all' ? null : code);
    this.changed();
  }

  onSort(field: SortBy): void {
    this.filters.setSort(field);
    this.changed();
  }

  onSortDir(): void {
    this.filters.toggleSortDir();
    this.changed();
  }

  setColorMode(mode: ColorMode): void {
    this.filters.colorMode = mode;
    this.changed();
  }

  onToggleColor(code: string): void {
    this.filters.toggleColor(code);
    this.changed();
  }

  onToggleType(type: string): void {
    this.filters.toggleType(type);
    this.changed();
  }

  onToggleRarity(rarity: string): void {
    this.filters.toggleRarity(rarity);
    this.changed();
  }

  onToggleCmc(value: string): void {
    this.filters.toggleCmc(value);
    this.changed();
  }

  onClear(): void {
    this.filters.clear();
    this.changed();
  }

  /** The page's empty result: the token row's Clear all, then focus in the search box. */
  clearToSearch(): void {
    this.collectionFilters.clear(true);
  }

  includeColors(): void {
    if (this.panelBar) this.collectionFilters.includeColors();
    else {
      this.setColorMode('includes');
      this.focusSearch();
    }
  }

  focusSearch(): void {
    this.host.nativeElement.querySelector<HTMLInputElement>('.filter-input')?.focus();
  }

  pick(name: string): void {
    this.filters.query = name;
    this.suggOpen = false;
    this.changed();
    this.suggestionPicked.emit(name);
  }

  /** Enter takes the top suggestion, the way the deck's box always has. */
  pickFirst(): void {
    if (this.suggOpen && this.suggestions.length > 0 && this.filters.query.trim()) {
      this.pick(this.suggestions[0]);
    }
  }

  /** Delayed so a mousedown on a suggestion wins the race against the input's blur. */
  closeSuggSoon(): void {
    setTimeout(() => {
      this.suggOpen = false;
      this.cdr.markForCheck();
    }, 120);
  }

  private changed(): void {
    this.cdr.markForCheck();
    this.filtersChange.emit();
  }
}

/**
 * The share of the screen's height the bar may take and still pin (MtgEngine#705). At 320 px
 * and 200% text the pinned bar took 513 of 667 px and left the cards a strip under it. 40%
 * keeps half the screen under the 56 px navbar for the page on any screen taller than 280 px,
 * and still pins the bar at 375 x 667 with default text and a long search wrapped in its token.
 */
export const PIN_SHARE = 0.4;

/** Whether a bar this tall may pin on a screen this tall. */
export function barPins(barHeight: number, viewport: number): boolean {
  return barHeight <= viewport * PIN_SHARE;
}

/** Fit the controls inside the visible viewport, above the bar when necessary. */
export function gridMenuPlacement(
  box: { top: number; bottom: number },
  viewport: number,
  topBoundary: number,
  navBottom = topBoundary,
): { up: boolean; height: number; overlay?: boolean } {
  const below = Math.max(0, viewport - box.bottom - 16);
  const above = Math.max(0, box.top - topBoundary - 16);
  // A short grid clips both directions. Lift the menu above its scrollport.
  const viewportAbove = box.top - navBottom - 16;
  if (Math.max(above, below) < 160 && viewportAbove > Math.max(above, below)) {
    return { up: true, height: viewportAbove, overlay: true };
  }
  const up = below < 300 && above > below;
  return { up, height: Math.max(88, up ? above : below) };
}
