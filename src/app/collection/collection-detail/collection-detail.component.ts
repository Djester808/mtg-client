import { BoardOverlayDirective } from '../../directives/board-overlay.directive';
import { Actions, ofType } from '@ngrx/effects';
import { ChartActions } from '../../components/collection-insights/chart-actions';
import { InsightPoint } from '../../services/collection-insights.service';
import { Subscription } from 'rxjs';
import { CollectionPageRequest, CollectionQueryState } from '../../services/collection-query-state';
import { dropGone, keepFilters, restoreFilters } from '../../services/kept-filters';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import { NeedsConnectionDirective } from '../../shared/needs-connection.directive';
import { CollectionPageService } from '../../services/collection-page.service';
import { VirtualContentDirective } from '../../shared/virtual-content.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { TileQtySheetComponent } from '../../components/tile-qty-sheet/tile-qty-sheet.component';
import { isTouchTap } from '../../shared/touch-tap';
import { computed, inject, Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { CollectionSetMenuService } from './collection-set-menu.service';
import { CollectionToolsComponent } from '../../components/collection-tools/collection-tools.component';
import { CollectionInsightsComponent } from '../../components/collection-insights/collection-insights.component';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { NameClampToggleComponent } from '../../components/name-clamp-toggle/name-clamp-toggle.component';
import { NameClampDirective } from '../../shared/name-clamp.directive';
import { CollectionCopiesService, CopyFinish } from './collection-copies.service';
import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  HostListener,
  Injector,
  NgZone,
  ViewChild,
  afterNextRender,
  afterRender,
} from '@angular/core';
import { FocusFollowsMove } from '../../shared/focus-follows-move';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import {
  EMPTY,
  Observable,
  Subject,
  takeUntil,
  take,
  map,
  of,
  tap,
  catchError,
  switchMap,
} from 'rxjs';
import { AppState } from '../../store';
import { CollectionState } from '../../store/collection/collection.reducer';
import { CollectionActions } from '../../store/collection/collection.actions';
import {
  CollectionDetailLoad,
  selectActiveCollection,
  selectCollectionDetailLoad,
  selectCollectionQueryNotice,
  selectCollections,
} from '../../store/collection/collection.selectors';
import { awaitedBinder } from './awaited-binder';
import {
  CollectionDetailDto,
  CollectionCardDto,
  CollectionCardsChangedDto,
  PrintingDto,
} from '../../models/card.models';
import { CollectionApiService, STALE_TOAST } from '../../services/collection-api.service';
import { ToastService } from '../../services/toast.service';
import { drawStaleLine } from './stale-line-place';
import { CollectionPickerDialogComponent } from '../../components/collection-picker-dialog/collection-picker-dialog.component';
import { SetIconComponent } from '../../components/set-icon/set-icon.component';
import { CardGridFiltersComponent } from '../../components/card-grid-filters/card-grid-filters.component';
import { CollectionViewComponent } from '../../components/collection-view/collection-view.component';
import { CardTileComponent } from '../../components/card-tile/card-tile.component';
import { CountTabComponent } from '../../components/count-tab/count-tab.component';
import { FinishCounts, finishTotal } from '../../models/card-finishes';
import { leftOutFinishes } from '../../utils/seen-cards';
import { CardFinish } from '../../models/collection.models';
import { buildTypeLine } from '../../utils/card.utils';
import { loadFailure } from '../../utils/http-error.utils';
import { PrintingsService } from '../../services/printings.service';
import {
  AvailableFacets,
  CardGridFilterService,
  CardSection,
} from '../../services/card-grid-filter.service';
import { BinderGroup, BinderLocations } from '../../services/binder-locations';
import { HeaderCoverArtComponent } from '../../components/header-cover-art/header-cover-art.component';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { CardFilters } from '../../models/card-filters';
import { CardLanguagesService } from '../../services/card-languages.service';
import { CollectionPrintingOptions } from './collection-printing-options';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import {
  FinishChange,
  FinishCounterComponent,
} from '../../components/finish-counter/finish-counter.component';
import { CollectionBulkToolsComponent } from '../../components/collection-bulk-tools/collection-bulk-tools.component';
import { CollectionCardModalComponent } from './collection-card-modal.component';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { CardSideListComponent } from '../../components/card-side-list/card-side-list.component';
import { BuildToggleComponent } from '../../components/build-toggle/build-toggle.component';
import { BodyClassDirective } from '../../shared/body-class.directive';
import { CoverPickerModalComponent } from '../../components/cover-picker-modal/cover-picker-modal.component';
import { CollectionSelectBarComponent } from './collection-select-bar.component';
import { CollectionMoveFlow } from './collection-move-flow.service';
import type { FlightSource } from '../../shared/fly-card';
import {
  CardScannerComponent,
  ScannedCard,
} from '../../components/card-scanner/card-scanner.component';
import {
  SelectMenuComponent,
  SelectMenuOption,
} from '../../components/select-menu/select-menu.component';

/**
 * Rows with a thumbnail, or a grid of card tiles. The deck's third mode (free arrange)
 * carries per-deck saved positions and has no collection equivalent.
 */
export type CollectionLayout = 'list' | 'visual';

/**
 * How much of each card a visual tile shows. Note this is tile *size*, not the deck's
 * overlapping stacks — those exist so a column of cards can be drag-reordered, and the
 * collection grid has no ordering to drag.
 */
export type CollectionDensity = 'full' | 'half' | 'name';

/** What the search panel knows about the copy it is taking away. */
type PanelCopyContext = { scryfallId?: string | null; language: string };

const NO_MEMBERS: ReadonlyMap<string, CollectionCardDto[]> = new Map();

/** The registry's finish as the copies service names it: the registry's `nonfoil` is `normal`. */
function copyFinish(finish: CardFinish): CopyFinish {
  return finish === 'nonfoil' ? 'normal' : finish;
}

@Component({
  selector: 'app-collection-detail',
  standalone: true,
  providers: [CollectionMoveFlow, CollectionPageService, CollectionSetMenuService, BinderLocations],
  imports: [
    VirtualContentDirective,
    CollectionToolsComponent,
    CollectionInsightsComponent,
    CommonModule,
    FormsModule,
    ManaCostComponent,
    OracleSymbolsPipe,
    FinishCounterComponent,
    CollectionCardModalComponent,
    CollectionBulkToolsComponent,
    CollectionSelectBarComponent,
    CardSearchPanelComponent,
    CardSideListComponent,
    BodyClassDirective,
    BuildToggleComponent,
    CoverPickerModalComponent,
    CardScannerComponent,
    SelectMenuComponent,
    CollectionPickerDialogComponent,
    SetIconComponent,
    CardGridFiltersComponent,
    CollectionViewComponent,
    CardTileComponent,
    CountTabComponent,
    LoadErrorComponent,
    BoardOverlayDirective,
    TileQtySheetComponent,
    NeedsConnectionDirective,
    NameClampDirective,
    NameClampToggleComponent,
    HeaderCoverArtComponent,
  ],
  templateUrl: './collection-detail.component.html',
  styleUrls: ['./collection-detail.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionDetailComponent implements OnInit, OnDestroy {
  bulkDetailsOpen = false;
  @ViewChild('selectToggle') private selectToggle?: ElementRef<HTMLButtonElement>;

  /** The Select button. A bar that says the failed refresh takes its toast down (#1087). */
  toggleSelect(): void {
    this.moves.toggleSelectMode();
    if (this.moves.selectMode && this.selectionHold === 'failed')
      this.toast.dismissStarting(STALE_TOAST);
  }

  // Check overlays before their document listeners close them and restore focus.
  @HostListener('document:keydown.escape', ['$event'])
  leaveSelection(event?: KeyboardEvent): void {
    if (
      !this.moves.selectMode ||
      event?.defaultPrevented ||
      this.bulkDetailsOpen ||
      this.moves.bulkMoveOpen ||
      this.gridFilters?.menuOpen ||
      document.querySelector(':popover-open') ||
      SelectMenuComponent.isAnyOpen()
    )
      return;
    const barSaidFailure = this.selectionHold === 'failed';
    const close = () => {
      this.moves.toggleSelectMode();
      this.selectToggle?.nativeElement.focus({ preventScroll: barSaidFailure });
    };
    if (!barSaidFailure || !this.results) return close();
    // The line takes over from the bar, perhaps off screen.
    const seen = drawStaleLine(this.results.nativeElement, () => {
      close();
      this.cdr.detectChanges();
    });
    // The line with Try again is out of sight here, and a toast holds no button.
    if (!seen) this.toast.error(`${STALE_TOAST} Try again at the top of the list.`);
  }
  refreshDetails(id: string): void {
    this.store.dispatch(CollectionActions.refreshCollection({ id }));
    this.cdr.markForCheck();
  }
  /**
   * The selection bar's windows. Opening and closing each takes the selected tiles whole: a row
   * that arrived behind a window is left out of that window, and in once it has closed.
   */
  openBulkEdit(col: CollectionDetailDto): void {
    if (this.selectionHold) return;
    this.moves.completeTiles(this.filteredCards(col));
    this.bulkDetailsOpen = true;
  }
  /**
   * Why Move to… and Edit… are off, or ''. With printings merged a tile stands for every row
   * of its card, and only the page asked for says which rows those are (MtgEngine#1033). The
   * same under a Finish filter: rows the old page still shows may hold no copy of the finish,
   * and Remove would take them whole (MtgEngine#1087).
   */
  get selectionHold(): '' | 'loading' | 'failed' {
    return this.groupSameCard || this.filters.finish ? this.paging.hold : '';
  }
  @ViewChild(CollectionBulkToolsComponent) private bulkTools?: CollectionBulkToolsComponent;
  /**
   * A window already open counted rows that no longer stand for the whole card. One that is
   * sending, or showing why it was refused, stays so the refusal is read.
   */
  private closeHeldWindows(): void {
    if (!this.selectionHold) return;
    if (!this.bulkTools?.busy() && !this.bulkTools?.error()) this.bulkDetailsOpen = false;
    if (!this.moves.moveError) this.moves.closeBulkMove();
  }
  closeBulkEdit(col: CollectionDetailDto): void {
    this.bulkDetailsOpen = false;
    this.moves.completeTiles(this.filteredCards(col));
  }
  openBulkMove(col: CollectionDetailDto): void {
    if (this.selectionHold) return;
    this.moves.completeTiles(this.filteredCards(col));
    this.moves.openBulkMove();
  }
  closeBulkMove(): void {
    this.moves.closeBulkMove();
    const col = this.collection();
    if (col && !this.moves.bulkMoveOpen) this.moves.completeTiles(this.filteredCards(col));
  }
  /** The selection bar counts tiles, as they are seen: a merged tile is one. */
  selectedTiles(col: CollectionDetailDto): number {
    return this.filteredCards(col).filter((card) => this.moves.isSelected(card)).length;
  }
  /** A merged tile whose rows a filter may split: the ones it hides are not acted on. */
  get mayHideCopies(): boolean {
    return this.groupSameCard && this.filters.splitsPrintings;
  }
  /** What the line above cards that answer an older search says, with the reason when known. */
  get staleMessage(): string {
    const why = this.paging.failed;
    const shown = this.savedUnfiltered
      ? 'Showing your saved copy, without your filters, search or sort.'
      : 'Showing what was last loaded.';
    return shown + (typeof why === 'string' ? ` ${why}` : '');
  }
  /** The saved plain copy is on screen while filters, a search or a sort are chosen. */
  get savedUnfiltered(): boolean {
    const { hasAny, sort, sortDir } = this.filters;
    return this.paging.unfiltered && (hasAny || sort !== 'name' || sortDir !== 'asc');
  }
  /** The move window's line: a move takes whole rows, past what the filters show. */
  get moveWindowLead(): string {
    const lead = 'Choose where these copies go.';
    const out = leftOutFinishes(
      this.moves.selectedIds,
      this.collection()?.cards ?? [],
      this.filters,
    );
    if (!out) return this.mayHideCopies ? `${lead} Copies hidden by filters stay here.` : lead;
    const takes = `${lead} Every copy moves, including ${out} copies your filters leave out.`;
    return this.mayHideCopies ? `${takes} Other printings hidden by filters stay here.` : takes;
  }
  /** Reload in the move dialog: nothing was moved, so the selection stands. */
  reloadAfterRefusedMove(): void {
    this.moves.closeBulkMove();
    this.refreshDetails(this.collectionId);
  }
  /** A bulk edit's answer applies in place; Undo and an older API fetch the page again. */
  bulkChanged(id: string, changes: CollectionCardsChangedDto | null): void {
    if (changes)
      this.store.dispatch(CollectionActions.bulkEditSuccess({ collectionId: id, result: changes }));
    else this.refreshDetails(id);
  }
  readonly collection: Signal<CollectionDetailDto | null>;
  /** The binder lists' rows, for the header of a binder that is still on its way. */
  private readonly rows = inject(Store).selectSignal(selectCollections);
  private readonly standIn = computed(() => {
    const id = this.route.snapshot.paramMap.get('id')!;
    return awaitedBinder(
      id,
      this.rows().find((row) => row.id === id),
    );
  });

  /**
   * What the header draws: the binder, or while it is on its way its stand-in, so nothing moves
   * when it arrives (MtgEngine#1194). Nothing for a binder that did not load.
   */
  headerCollection(failed: boolean): CollectionDetailDto | null {
    return this.collection() ?? (failed ? null : this.standIn());
  }

  isAwaited(col: CollectionDetailDto): boolean {
    return col !== this.collection();
  }
  readonly totalCopies = computed(() => {
    const col = this.collection();
    return (
      col?.pageData?.valuation.copies ?? col?.cards.reduce((n, row) => n + finishTotal(row), 0) ?? 0
    );
  });
  /** This collection's own load: whether it is in flight and why it failed, if it did. */
  load$!: Observable<CollectionDetailLoad>;
  /** Why the server refused the last filter query (a 400 past a limit, or a 429), or ''. */
  queryNotice$!: Observable<string>;
  readonly moves = inject(CollectionMoveFlow);

  /** Arena-style swap: search browser fills the grid area, collection becomes a side list. */
  swapMode = false;
  showSearchPanel = false;
  showDetailCoverPicker = false;
  showScanner = false;
  /** The insights panel under the header, opened by the header's Insights button. */
  showInsights = false;
  setInsightsOpen(open: boolean): void {
    this.showInsights = open;
    this.store.dispatch(
      CollectionActions.insightsVisibilityChanged({ id: this.collectionId, open }),
    );
  }
  zoomLevel = 1.0;

  // ---- Display: grouping, layout, density --------------------------
  //
  // The same three controls the deck grid carries, over the same CardGridFilterService.
  // The collection rendered one flat unlabelled grid until now; a large collection is the
  // case that most needs sections, so the options are shared rather than deck-only.

  /**
   * Which sections the grid is cut into. Defaults to none: the collection was a flat
   * sorted grid before it had sections, and every other mode re-orders inside its own
   * section, which would silently override the Sort chips.
   */
  groupMode: BinderGroup = 'none';
  private readonly locations = inject(BinderLocations);

  /** Rows with a thumbnail, or full tiles. */
  layout: CollectionLayout = 'visual';

  /** Visual layout only: how much of each card the tile shows. */
  density: CollectionDensity = 'half';

  /** Either layout can render as plain text rows instead of art. */
  textStyle = false;

  setGroupMode(mode: BinderGroup): void {
    this.groupMode = mode;
    if (mode === 'location' && !this.offline()) this.locations.load();
    this.onFiltersChanged();
    this.prefs.save({ collectionGroup: mode });
    this.cdr.markForCheck();
  }

  setLayout(mode: CollectionLayout): void {
    this.layout = mode;
    // Text style is a property of the rows, not of the page: carrying it across a layout
    // switch leaves the user on a text list after asking for cards.
    this.textStyle = false;
    this.prefs.save({ collectionLayout: mode });
    this.cdr.markForCheck();
  }

  setDensity(value: CollectionDensity): void {
    this.density = value;
    this.textStyle = false;
    this.cdr.markForCheck();
  }

  setTextStyle(on: boolean): void {
    this.textStyle = on;
    this.cdr.markForCheck();
  }

  /** Sections for the grid, memoized by the service on (cards identity, mode). */
  readonly paging = inject(CollectionPageService);
  private readonly notice = inject(OfflineNoticeService);
  private readonly drafts = inject(OwnerDraftsService);
  readonly offline = this.notice.offline;
  readonly queries = inject(CollectionQueryState);
  private readonly breakpoints = inject(BreakpointsService);
  private readonly copies = inject(CollectionCopiesService);
  getGroups(collection: CollectionDetailDto): CardSection[] {
    const rows = this.filteredCards(collection);
    return this.groupMode === 'location'
      ? this.locations.sections(rows)
      : this.filterRules.sections(rows, this.groupMode);
  }

  /**
   * Hands the page service the collection the grid shows and the query its controls
   * describe; it refetches when the query changed. Called when either changes, never from
   * the template. The grid is not on screen in swap mode, so its query waits until it is.
   */
  private syncPaging(col: CollectionDetailDto | null): void {
    if (!col || this.swapMode) return;
    this.locations.enabled.set(col.kind !== 'wishlist');
    if (this.groupMode === 'location' && col.kind === 'wishlist') this.groupMode = 'none';
    // A kept location filter names its box in its chip before the panel is ever opened.
    else if (
      (this.groupMode === 'location' || this.filters.location) &&
      !this.offline() &&
      !this.locations.catalog()
    )
      this.locations.load();
    this.paging.rows(
      col,
      this.queries.from(this.filters.toState(), this.groupSameCard, this.groupMode),
    );
    this.closeHeldWindows();
    if (!this.moves.selectedIds.size) return;
    const view = this.gridView(col);
    this.moves.retainVisible(view.matching);
    // An open window keeps the rows it counted.
    if (!this.bulkDetailsOpen && !this.moves.bulkMoveOpen)
      this.moves.completeTiles(view.rows, (tile) => view.members.get(tile.oracleId) ?? [tile]);
    // Move to… and Edit… are about to go off: focus returned to one moves on to Done (#997).
    if (!this.moves.selectedIds.size && document.activeElement?.matches('.select-bar button'))
      this.host.nativeElement.querySelector<HTMLElement>('.select-done')?.focus();
  }

  setZoom(value: number): void {
    const zoom = Math.max(0.5, Math.min(2, value));
    if (zoom === this.zoomLevel) return;
    this.zoomLevel = zoom;
    this.prefs.save({ collectionZoom: zoom });
  }

  resetView(): void {
    this.layout = 'visual';
    this.density = 'half';
    this.textStyle = false;
    this.groupMode = 'none';
    this.groupSameCard = false;
    this.filters.sort = 'name';
    this.filters.sortDir = 'asc';
    this.zoomLevel = 1;
    this.prefs.save({
      collectionLayout: this.layout,
      collectionGroup: this.groupMode,
      collectionZoom: this.zoomLevel,
    });
    this.onFiltersChanged();
  }

  hoveredCard: CollectionCardDto | null = null;
  printingsLoading = false;

  /** Always in the template, outside any *ngIf, so it resolves before the first check. */
  @ViewChild(CollectionCardModalComponent, { static: true })
  cardModal!: CollectionCardModalComponent;
  /** The modal's count badges show a grouped card's totals. */
  readonly groupedTotalsFor = (oracleId: string) => this.groupedTotals(oracleId);
  /** A row's copies of every finish, for the text list's count column. */
  readonly finishTotal = finishTotal;
  flippedCardIds = new Set<string>();

  tileImage(card: CollectionCardDto): string | null {
    const front = card.cardDetails?.imageUriNormal ?? card.cardDetails?.imageUriSmall ?? null;
    const back = card.cardDetails?.imageUriNormalBack ?? null;
    return this.flippedCardIds.has(card.id) && back ? back : front;
  }

  tileHasBack(card: CollectionCardDto): boolean {
    return !!card.cardDetails?.imageUriNormalBack;
  }

  private collectionId = '';
  private destroy$ = new Subject<void>();

  @ViewChild(CardSideListComponent) sideList?: CardSideListComponent;
  /** The View control, which opens Build; focus returns to its trigger when Build closes. */
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  private readonly toast = inject(ToastService);

  /**
   * On a short landscape screen the filter bar (search, Filters, View, Select) renders in the
   * header rail under the binder's name instead of above the cards, so the column beside the
   * rail holds only cards and search is on screen as the page opens. Above the cards the
   * search and Filters rows left 189 px at 667 x 375, under a 226 px tile, and at 200% text
   * the binder opened on no card at all (MtgEngine#573). CSS cannot reparent it; the deck moves
   * its board tools the same way (MtgEngine#555).
   */
  get filtersInRail(): boolean {
    return this.breakpoints.isShortLandscape();
  }

  /**
   * When the screen turns, the focused bar control moves; focus goes to its twin. The twins
   * are the bar's own controls, not what an open popup holds: the turn closes the popup with
   * the old bar, and the new bar's is closed.
   */
  private readonly movedFocus = new FocusFollowsMove(
    this.host.nativeElement,
    'app-card-grid-filters :is(button, input):not(:is([role="dialog"], [role="listbox"]) *)',
    inject(NgZone),
  );

  /**
   * Focus in the Filters or View panel stands for the button that opened it (each panel's
   * trigger is its sibling): after a turn that button's twin takes focus, where it fell to the
   * page before.
   */
  @HostListener('focusin', ['$event.target'])
  noteFocus(el: HTMLElement): void {
    const panel = el.closest('app-card-grid-filters [role="dialog"]');
    const opener = panel?.parentElement?.querySelector<HTMLElement>(
      ':scope > [aria-haspopup="dialog"]',
    );
    this.movedFocus.note(el, opener ?? el);
  }

  @HostListener('focusout', ['$event.target'])
  forgetFocus(el: HTMLElement): void {
    this.movedFocus.forget(el);
  }

  /**
   * Present whenever a filter can be on: the bar is how filters are set. Absent in swap mode,
   * where Escape still reads it to leave Select.
   */
  @ViewChild(CardGridFiltersComponent) gridFilters?: CardGridFiltersComponent;

  /** The way back to all the cards: the bar's own Clear all, so both stay one behaviour. */
  clearFilters(): void {
    if (this.gridFilters) this.gridFilters.clearToSearch();
    // A saved copy of an empty binder draws no bar.
    else this.clearKeptAndReload();
  }

  constructor(
    private store: Store<AppState>,
    private route: ActivatedRoute,
    private router: Router,
    private printings: PrintingsService,
    private cdr: ChangeDetectorRef,
    private filterRules: CardGridFilterService,
    private prefs: PreferencesApiService,
    private collectionApi: CollectionApiService,
  ) {
    this.collection = toSignal(
      this.store.select(selectActiveCollection).pipe(tap((col) => this.onCollectionChanged(col))),
      { requireSync: true },
    );
    afterRender(() => this.movedFocus.restore());
  }

  /**
   * A location deleted from the card modal left its cards with none (MtgEngine#440): a filter
   * on it would match nothing, and the rows on screen still name it, so the page is fetched again.
   */
  locationRemoved(id: string): void {
    if (this.filters.location === id) this.filters.location = '';
    keepFilters(this.drafts.owner(), 'binder', this.collectionId, this.filters);
    this.refreshDetails(this.collectionId);
  }

  /**
   * Puts back this binder's filters, search and sort (#1081) and returns the query the
   * first load must send, so it is filtered from the start. Build lists the binder beside
   * the search with no chips, so there the first load asks for all of it.
   */
  private restoreKept(): CollectionPageRequest | undefined {
    const owner = this.drafts.owner();
    if (!restoreFilters(owner, 'binder', this.collectionId, this.filters)) return undefined;
    this.chartActions = this.actions();
    this.dropGoneFilters();
    const saved = this.prefs.cached();
    // Known before the preferences answer, so no filtered read is planned for Build's list.
    if (saved.collectionSwapMode) {
      this.swapMode = this.showSearchPanel = true;
      return this.everything();
    }
    // The grouping is part of the query: known now, it costs no second request.
    this.groupMode = (saved.collectionGroup ?? 'none') as BinderGroup;
    return this.queries.from(this.filters.toState(), this.groupSameCard, this.groupMode);
  }

  private everything(): CollectionPageRequest {
    return this.queries.from(new CardFilters().toState(), this.groupSameCard, this.groupMode);
  }

  /**
   * Build turned on after a filtered read was planned or sent: its list shows no chips, so
   * that read gives way to one for the whole binder.
   */
  private askForEverything(): void {
    const col = this.collection();
    if (col) {
      this.paging.rows(col, this.everything());
      return;
    }
    this.bindPaging(this.everything());
    this.store.dispatch(CollectionActions.loadCollection({ id: this.collectionId }));
  }

  /** Rows handed over while the server cannot be reached are a saved copy: changes stay off. */
  private holdWhileSaved(): void {
    if (this.notice.cutOff()) this.notice.hold();
    else this.notice.release();
  }

  get savedRows(): boolean {
    return this.notice.holding();
  }

  /**
   * The first read with kept choices could not reach the server. The plain page saved from an
   * earlier open goes on screen, said to be without the choices. A 429 or a server fault
   * stays an error: the server is there, and old counts must not be offered for editing.
   */
  private savedInstead(id: string, status: number, message?: string): Observable<unknown> {
    // Past 500: a proxy standing in for a stopped server.
    const cutOff = (status === 0 || status > 500) && this.notice.cutOff();
    if (id !== this.collectionId || !this.askedKept || !cutOff) return EMPTY;
    return this.collectionApi.savedFirstPage(id).pipe(
      tap((collection) => {
        // Another request may have been answered while the copy was read: the error stays.
        if (!collection || !this.notice.cutOff()) return;
        this.store.dispatch(CollectionActions.loadCollectionSuccess({ collection }));
        this.paging.showSaved(message);
        this.cdr.markForCheck();
      }),
      // A Try again or Clear filters pressed meanwhile owns the page now.
      takeUntil(this.events.pipe(ofType(CollectionActions.loadCollection))),
    );
  }

  /** The error panel offers a way past kept choices the reader may not want to wait on. */
  get canClearKept(): boolean {
    return this.askedKept && !this.swapMode && this.filters.hasAny;
  }

  clearKeptAndReload(): void {
    this.filters.clearFilters();
    keepFilters(this.drafts.owner(), 'binder', this.collectionId, this.filters);
    this.askedKept = false;
    this.bindPaging();
    this.store.dispatch(CollectionActions.loadCollection({ id: this.collectionId }));
  }

  /** A kept set, tag, location or language the binder has lost goes quietly. */
  private dropGoneFilters(): void {
    const { set, tag, location, language } = this.filters;
    if (!set && !tag && !location && !language) return;
    this.collectionApi
      .filterChoices(this.collectionId, tag)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (has) => {
          if (dropGone(this.filters, { set, tag, location, language }, has))
            this.chartActions.changed();
        },
        // Unjudged, the filter stays on and its chip says so.
        error: () => undefined,
      });
  }

  /**
   * A first load the server refuses (a kept pattern it cannot read) would leave no page, and
   * so no chip to take the filter off: forget what was kept and ask for everything.
   */
  private dropRefused(id: string, status: number): void {
    if (id !== this.collectionId || status !== 400 || !this.filters.hasAny) return;
    this.filters.clearFilters();
    keepFilters(this.drafts.owner(), 'binder', id, this.filters);
    this.toast.show('Your filters didn’t work and were cleared.');
    this.askedKept = false;
    this.bindPaging();
    this.store.dispatch(CollectionActions.loadCollection({ id }));
  }

  private bindPaging(asked?: CollectionPageRequest): void {
    this.paging.bind(
      this.collectionId,
      () => this.store.dispatch(CollectionActions.refreshCollection({ id: this.collectionId })),
      asked,
    );
  }

  /** Stable tile identity so a moved card's tile leaves without re-rendering the rest. */
  trackByCardId = (_: number, card: CollectionCardDto): string => card.id;
  /** Sections are re-cut on every filter change; the key keeps a surviving one in place. */
  trackByGroupKey = (_: number, section: CardSection): string => section.key;

  /**
   * Loads printings through the shared cache, driving the hover spinner when the load
   * lands on the hovered card.
   */
  private loadPrintings(oracleId: string): void {
    this.printings
      .get(oracleId)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        if (this.hoveredCard?.oracleId === oracleId) this.printingsLoading = false;
        this.cdr.markForCheck();
      });
  }

  focusRow(id: string): void {
    const row = this.host.nativeElement.querySelector<HTMLElement>(
      `[data-card-id="${CSS.escape(id)}"]`,
    );
    const target = row?.matches('button')
      ? row
      : row?.querySelector<HTMLElement>('.tile-select, .card-open');
    target?.focus({ preventScroll: true });
  }

  // Process every transition synchronously, even a remove and Undo before the next paint.
  private onCollectionChanged(col: CollectionState['activeCollection']): void {
    if (!this.collectionId) return;
    // Transfer before syncPaging drops selections that no longer have a visible row.
    if (col?.fold) {
      const { removedIds, survivorId } = col.fold;
      for (const id of removedIds) {
        if (this.moves.selectedIds.delete(id)) this.moves.selectedIds.add(survivorId);
      }
      if (this.qtySheetId && removedIds.includes(this.qtySheetId)) this.qtySheetId = survivorId;
      const focused = this.host.nativeElement.querySelector<HTMLElement>(
        '[data-card-id]:focus-within, .card-wrap:has(.fc-menu-open)',
      )?.dataset['cardId'];
      if (focused && removedIds.includes(focused)) this.focusRow(survivorId);
      this.cdr.markForCheck();
    }
    this.syncPaging(col);
    // The sheet's card left the page (its last copy was removed): forget it, so an Undo
    // that brings the card back does not reopen a sheet nobody asked for.
    const sheetId = this.qtySheetId;
    if (col && sheetId !== null && !col.cards.some((c) => c.id === sheetId)) {
      this.qtySheetId = null;
      this.cdr.markForCheck();
    }
  }

  private readonly events = inject(Actions);
  /** The first read carried kept filters, search or sort, and no read has answered it. */
  private askedKept = false;
  ngOnInit(): void {
    this.events
      .pipe(
        ofType(
          CollectionActions.refreshCollection,
          CollectionActions.refreshCollectionFailure,
          CollectionActions.loadCollectionSuccess,
        ),
        takeUntil(this.destroy$),
      )
      .subscribe((action) => {
        const read = action.type === CollectionActions.loadCollectionSuccess.type;
        if ((read ? action.collection.id : action.id) !== this.collectionId) return;
        if (action.type === CollectionActions.refreshCollection.type) this.paging.begin();
        else if (read) {
          this.holdWhileSaved();
          this.paging.loaded();
        } else this.paging.fail('message' in action ? action.message : undefined);
        this.closeHeldWindows();
        this.cdr.markForCheck();
      });
    this.collectionId = this.route.snapshot.paramMap.get('id')!;
    this.load$ = this.store.select(selectCollectionDetailLoad(this.collectionId));
    this.queryNotice$ = this.store.select(selectCollectionQueryNotice(this.collectionId));
    this.events
      .pipe(ofType(CollectionActions.loadCollectionFailure), takeUntil(this.destroy$))
      .subscribe(({ id, status }) => this.dropRefused(id, status));
    this.events
      .pipe(
        ofType(CollectionActions.loadCollectionFailure),
        switchMap(({ id, status, message }) => this.savedInstead(id, status, message)),
        takeUntil(this.destroy$),
      )
      .subscribe();
    // The server is back but the rows are still the saved ones: read them again.
    toObservable(this.notice.answered, { injector: this.injector })
      .pipe(takeUntil(this.destroy$))
      .subscribe((answered) => {
        if (answered && this.notice.holding()) {
          this.store.dispatch(CollectionActions.refreshCollection({ id: this.collectionId }));
          // Move destinations came from the saved collections list too.
          this.store.dispatch(CollectionActions.loadCollections());
        }
      });
    const asked = this.restoreKept();
    this.askedKept = !!asked;
    this.bindPaging(asked);
    this.store.dispatch(CollectionActions.loadCollection({ id: this.collectionId }));
    this.moves.bind(this.collectionId, () => this.closeCard());
    this.moves.merged = () => this.groupSameCard;
    this.moves.rowsOf = (tile) => this.groupedRows(tile.oracleId) ?? [tile];
    // The filter bar words a refused query and the selection bar a failed list. Build shows
    // neither, so the toast says it there, as it does anywhere else (MtgEngine#1046).
    this.queries.pageSaysFailure = (id, refused) => {
      if (id !== this.collectionId) return refused;
      // A held binder says it in its own panel: a toast would repeat it and cover Try again.
      if (this.notice.holding()) return true;
      return !this.swapMode && (refused || (this.moves.selectMode && this.selectionHold !== ''));
    };
    // The store handed its collection over before bind() started the page service afresh.
    this.syncPaging(this.collection());

    // Layout and grouping follow the user across devices, the way the deck's do. The
    // service falls back to localStorage when the request fails, so this still restores
    // offline; take(1) because a preferences change elsewhere must not reset the grid the
    // user is looking at.
    this.prefs
      .load()
      .pipe(take(1), takeUntil(this.destroy$))
      .subscribe((p) => {
        this.layout = p.collectionLayout ?? 'visual';
        if (p.collectionGroup) this.groupMode = p.collectionGroup as BinderGroup;
        this.zoomLevel = p.collectionZoom ?? 1;
        // Build puts search in the grid area. Restore it directly, without a preference write.
        const build = !this.moves.selectMode && (p.collectionSwapMode ?? false);
        const turnedOn = build && !this.swapMode;
        // The device's copy said Build and the account says not: its search panel goes too.
        if (build || this.swapMode) this.showSearchPanel = build;
        this.swapMode = build;
        if (turnedOn && this.filters.hasAny) this.askForEverything();
        this.syncPaging(this.collection());
        this.cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this.queries.pageSaysFailure = null;
    this.paging.destroy();
    this.notice.release();
    this.destroy$.next();
    this.destroy$.complete();
    this.store.dispatch(CollectionActions.leaveCollection({ id: this.collectionId }));
  }

  goBack(): void {
    this.router.navigate(['/collection']);
  }

  /** The error panel's Try again. The panel stays up, busy, until the load settles. */
  retryLoad(): void {
    this.store.dispatch(CollectionActions.loadCollection({ id: this.collectionId }));
  }

  toggleSearchPanel(): void {
    this.showSearchPanel = !this.showSearchPanel;
  }

  // ---- Swap mode (Arena-style) ----------------------------------
  //
  // Swaps the two surfaces: the search browser takes over the grid area and the
  // collection collapses into a compact side list. The search panel stays open for the
  // whole time — its close button exits swap mode instead of leaving an empty main area.

  toggleSwapMode(): void {
    if (!this.swapMode && this.moves.selectMode) this.moves.toggleSelectMode();
    this.swapMode = !this.swapMode;
    this.showSearchPanel = this.swapMode;
    this.prefs.save({ collectionSwapMode: this.swapMode });
    this.syncPaging(this.collection());
    this.cdr.markForCheck();
    // Leaving Build removes the control that was pressed. Focus goes back to the one that
    // opened Build, the View trigger, once the grid and its bar are drawn again (#446).
    // mutation-gate equivalent `true`: in Build the grid, its bar and the View trigger are not drawn (the bar needs a loaded binder), so on entering the query finds nothing.
    if (!this.swapMode)
      afterNextRender(
        () =>
          this.host.nativeElement
            .querySelector<HTMLElement>('app-collection-view .view-trigger')
            ?.focus(),
        { injector: this.injector },
      );
  }

  onSearchPanelClose(): void {
    if (this.swapMode) this.toggleSwapMode();
    else this.toggleSearchPanel();
  }

  // ---- Search panel event handler -----------------------------------

  private collectionForOracle(oracleId: string): Observable<CollectionDetailDto | null> {
    const col = this.collection();
    if (!col?.pageData) return of(col);
    return this.collectionApi.lookupRows(col.id, [oracleId]).pipe(
      map((cards) => ({ ...col, cards })),
      catchError(() => of(null)),
    );
  }

  onPanelCardRemove(oracleId: string): void {
    this.collectionForOracle(oracleId).subscribe((col) => {
      if (!col) return;
      const card = col.cards.find((c) => c.oracleId === oracleId);
      if (!card) return;
      this.store.dispatch(
        CollectionActions.removeCard({
          row: card,
          collectionId: this.collectionId,
          cardId: card.id,
        }),
      );
    });
  }

  /** A `−` on the search panel's finish counter: one copy of the printing and language it shows. */
  onPanelDecrement(event: PanelCopyContext & { oracleId: string; finish: CardFinish }): void {
    this.collectionForOracle(event.oracleId).subscribe((col) => {
      if (!col) return;
      const card = this.filterRules.ownedEntry(
        col.cards,
        event.oracleId,
        event.scryfallId,
        event.language,
      );
      if (card) this.copies.adjustCopies(this.collectionId, card, copyFinish(event.finish), -1);
    });
  }

  onPanelCardAdd(event: {
    oracleId: string;
    scryfallId: string;
    foil?: boolean;
    etched?: boolean;
    language?: string;
    flight?: FlightSource;
  }): void {
    if (this.swapMode)
      this.moves.flyIntoSideList(event.flight, event.oracleId, () =>
        this.sideList?.pulse(event.oracleId),
      );
    this.store.dispatch(
      CollectionActions.addCard({
        collectionId: this.collectionId,
        request: {
          oracleId: event.oracleId,
          scryfallId: event.scryfallId,
          quantity: event.foil || event.etched ? 0 : 1,
          quantityFoil: event.foil ? 1 : 0,
          ...(event.etched ? { quantityEtched: 1 } : {}),
          ...(event.language ? { language: event.language } : {}),
        },
      }),
    );
  }

  onAreaDragOver(event: DragEvent): void {
    const isSearch = event.dataTransfer?.types.includes('application/x-search-card');
    if (isSearch) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    }
  }

  onAreaDrop(event: DragEvent): void {
    try {
      const raw = event.dataTransfer?.getData('application/x-search-card');
      if (!raw) return;
      event.preventDefault();
      const { oracleId, scryfallId, language, foil, etched } = JSON.parse(raw) as {
        foil?: boolean;
        etched?: boolean;
        oracleId: string;
        scryfallId: string;
        language?: string;
      };
      this.onPanelCardAdd({ oracleId, scryfallId, language, foil, etched });
    } catch {
      /* ignore */
    }
  }

  // ---- Card-grid hover -------------------------------------------

  onCardHover(card: CollectionCardDto): void {
    this.hoveredCard = card;
    this.printingsLoading = !this.printings.has(card.oracleId);
    this.cdr.markForCheck();
    this.loadPrintings(card.oracleId);
  }

  onCardLeave(): void {
    this.hoveredCard = null;
    this.printingsLoading = false;
    this.cdr.markForCheck();
  }

  /** The tile whose quantity sheet a touch tap opened, or null. */
  qtySheetId: string | null = null;

  onTileClick(card: CollectionCardDto, e: MouseEvent): void {
    // Selection belongs to the wrapper, including the space around the art.
    if (this.moves.selectMode) return;
    e.stopPropagation();
    if (isTouchTap(e, this.breakpoints.isTouch)) this.qtySheetId = card.id;
    else this.openCard(card);
  }

  private qtySheetMemo: {
    groups: CardSection[];
    id: string;
    card: CollectionCardDto | null;
  } | null = null;

  /**
   * The open sheet's card as the page now holds it; null once it has left the page. The
   * template calls it on every pass, so it is a pure lookup memoized on the page's identity
   * and the id; forgetting a card that left is the store subscription's job (MtgEngine#248).
   */
  qtySheetCard(groups: CardSection[]): CollectionCardDto | null {
    const id = this.qtySheetId;
    if (id === null) return null;
    const m = this.qtySheetMemo;
    if (m && m.groups === groups && m.id === id) return m.card;
    const card = groups.flatMap((g) => g.cards).find((c) => c.id === id) ?? null;
    this.qtySheetMemo = { groups, id, card };
    return card;
  }

  closeQtySheet(): void {
    this.qtySheetId = null;
  }

  openCardFromSheet(card: CollectionCardDto): void {
    this.closeQtySheet();
    this.openCard(card);
  }

  // ---- Card-grid set dropdown ------------------------------------

  onSelectFocus(card: CollectionCardDto): void {
    if (!this.printings.has(card.oracleId)) this.loadPrintings(card.oracleId);
  }

  printingsLoaded(card: CollectionCardDto): boolean {
    return this.printings.has(card.oracleId);
  }

  printingsFailed(card: CollectionCardDto): boolean {
    return !!this.printings.failure(card.oracleId);
  }

  /** What a tile's open picker with no printings says, as on a search result (MtgEngine#1135). */
  printingsEmptyLabel(card: CollectionCardDto): string {
    if (this.printingsLoaded(card)) return 'No printings found';
    return this.printingsFailed(card) ? "Printings didn't load" : 'Loading…';
  }

  onSetChange(card: CollectionCardDto, scryfallId: string): void {
    // Grouped: picking a set only changes which of your copies the tile shows (the value
    // is a row id, not a printing). Re-pinning the row here would silently rewrite what
    // set you own, which is not what was asked.
    if (this.groupedRows(card.oracleId)) {
      this.groupChoice.set(card.oracleId, scryfallId);
      this.cdr.markForCheck();
      this.focusSwappedTile(card, scryfallId);
      return;
    }
    const printing = this.printings.cached(card.oracleId)?.find((p) => p.scryfallId === scryfallId);
    if (printing) this.selectPrinting(card, printing);
  }

  /**
   * The tile's bar chose another of the card's rows, and that row's tile takes this one's place.
   * Focus goes to the same button of the new bar, so the bar stays up under the reader.
   */
  private focusSwappedTile(card: CollectionCardDto, rowId: string): void {
    const inTile = (id: string, selector: string) =>
      this.host.nativeElement.querySelector<HTMLElement>(
        `.card-wrap[data-card-id="${id}"] ${selector}`,
      );
    if (!inTile(card.id, ':focus')) return;
    afterNextRender(() => inTile(rowId, '.fc-pick')?.focus(), { injector: this.injector });
  }

  selectPrinting(card: CollectionCardDto, printing: PrintingDto): void {
    if (card.scryfallId === printing.scryfallId) return;
    this.store.dispatch(
      CollectionActions.updateCard({
        row: card,
        collectionId: this.collectionId,
        cardId: card.id,
        request: {
          quantity: card.quantity,
          quantityFoil: card.quantityFoil,
          scryfallId: printing.scryfallId,
        },
      }),
    );
  }

  private readonly tilePrintings = new CollectionPrintingOptions();

  printingOptions(card: CollectionCardDto): SelectMenuOption[] {
    const rows = this.groupedRows(card.oracleId);
    return this.tilePrintings.forTile(card, rows, this.printings.cached(card.oracleId));
  }

  /** A lone option is static text. An empty menu can still load printing details on open. */
  singlePrintingLabel(card: CollectionCardDto): string | null {
    const opts = this.printingOptions(card);
    return opts.length === 1 ? opts[0].label : null;
  }

  // ---- Card list helpers -----------------------------------------

  // One shared vocabulary with the card search panel — see models/card-filters.ts. The
  // *controls* are app-card-grid-filters and the *rules* (what matches, how it sorts, how
  // copies group) are CardGridFilterService; this component owns neither, only the state.
  filters = new CardFilters();
  chartActions: ChartActions = this.actions();
  lookup?: { title: string; message: string; retry?: () => void };
  private request?: Subscription;
  private actions(): ChartActions {
    return {
      filters: this.filters,
      changed: () => {
        // The OnPush filter bar rebuilds its tokens when the input reference changes.
        this.filters = Object.assign(new CardFilters(), this.filters);
        this.onFiltersChanged();
      },
      lookup: (p, b, t) => this.lookupCard(p, b, t),
    };
  }
  private lookupCard(point: InsightPoint, button: HTMLElement, title: string) {
    this.request?.unsubscribe();
    this.lookup = { title, message: 'Loading\u2026' };
    this.request = this.collectionApi
      .lookupRows(this.collectionId, [point.oracleId!])
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (rows) => {
          this.lookup = undefined;
          const row = rows.find((r) => r.scryfallId === point.scryfallId) ?? rows[0];
          if (!row) this.lookup = { title, message: 'No longer in this collection' };
          else if (button.isConnected && !this.cardModal.selectedCard) {
            button.focus({ preventScroll: true });
            this.openCard(row);
          }
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.lookup = {
            title,
            message: ['Could not load card', loadFailure(err).message].filter(Boolean).join('. '),
            retry: () => this.lookupCard(point, button, title),
          };
          this.cdr.markForCheck();
        },
      });
  }
  @ViewChild('results') private results?: ElementRef<HTMLElement>;
  showCards() {
    const grid = this.results!.nativeElement;
    grid.focus({ preventScroll: true });
    grid.scrollIntoView({ block: 'end' });
    // At large text the filter bar scrolls with the results. Reveal the first row below it.
    const tile = grid.querySelector<HTMLElement>('[data-tile-key]');
    if (tile) {
      const area = grid.getBoundingClientRect();
      const row = tile.getBoundingClientRect();
      if (row.top < area.top || row.bottom > area.bottom) grid.scrollTop += row.top - area.top;
    }
  }
  readonly languages$ = inject(CardLanguagesService)
    .languages()
    .pipe(catchError(() => of(null)));

  /** Tab can land just under the sticky filters after a card flip. */
  revealSelection(event: FocusEvent): void {
    const control = event.target as HTMLElement;
    if (
      !this.moves.selectMode ||
      !control.matches('.tile-select, .col-text-row, .collection-paging button')
    )
      return;
    const grid = event.currentTarget as HTMLElement;
    const shell = grid.closest<HTMLElement>('.detail-shell');
    if (shell) shell.scrollTop = shell.scrollHeight;
    const filters = grid.querySelector('.grid-filters');
    if (!filters) return;
    const inset = filters.getBoundingClientRect().bottom + 4 - control.getBoundingClientRect().top;
    if (inset > 0) grid.scrollTop -= inset;
  }

  /** The bar mutated `filters` in place — OnPush needs the explicit mark. */
  onFiltersChanged(): void {
    keepFilters(this.drafts.owner(), 'binder', this.collectionId, this.filters);
    this.chartActions = this.actions();
    this.syncPaging(this.collection());
    this.cdr.markForCheck();
  }

  private readonly setMenu = inject(CollectionSetMenuService);

  setFilterOptions(col: CollectionDetailDto): SelectMenuOption[] {
    return this.setMenu.options(col.pageData?.setOptions ?? this.filterRules.setOptions(col.cards));
  }

  /**
   * Which chips the bar should offer. Derived from the whole collection, not the filtered
   * view — narrowing to red must not delete every other colour pip.
   */
  availableFacets(col: CollectionDetailDto): AvailableFacets {
    return this.filterRules.facetsPresent(col.cards);
  }

  filteredCards(collection: CollectionDetailDto): CollectionCardDto[] {
    return this.gridView(collection).rows;
  }

  /**
   * What the grid shows of a collection: its rows, and when grouping, every owned row per
   * card. A pure read the template can call on every pass; the filter service memoizes both
   * the filter and the grouping on their inputs.
   */
  private gridView(collection: CollectionDetailDto): {
    matching: CollectionCardDto[];
    rows: CollectionCardDto[];
    members: ReadonlyMap<string, CollectionCardDto[]>;
  } {
    const matching = collection.pageData
      ? collection.cards
      : this.filterRules.apply(collection.cards, this.filters.toState());
    return this.groupSameCard
      ? { matching, ...this.filterRules.group(matching, this.groupChoice) }
      : { matching, rows: matching, members: NO_MEMBERS };
  }

  // ---- Grouping the same card across sets --------------------------
  //
  // Off, one entry per printing: two sets of the same card are two tiles. On, they
  // collapse into one tile whose count is every copy you own, and the set picker
  // chooses which of those printings the tile shows. That choice is display-only —
  // it never rewrites which printing a row is pinned to.

  /** Whether copies of one card from different sets share a single tile. */
  private mergePrintings = false;
  get groupSameCard() {
    return this.groupMode !== 'location' && this.mergePrintings;
  }
  set groupSameCard(value: boolean) {
    this.mergePrintings = value;
  }

  /** Grouped mode only: the printing the user picked to represent a card. */
  private groupChoice = new Map<string, string>();
  /** Every owned row per card, keyed by oracleId — the rows behind a grouped tile. */
  private get groupMembers(): ReadonlyMap<string, CollectionCardDto[]> {
    const col = this.collection();
    return col ? this.gridView(col).members : NO_MEMBERS;
  }

  toggleGroupSameCard(): void {
    this.groupSameCard = !this.groupSameCard;
    this.onFiltersChanged();
    this.cdr.markForCheck();
  }

  /** True when this card actually has copies in more than one set. */
  isGrouped(oracleId: string): boolean {
    return (this.groupedRows(oracleId)?.length ?? 0) > 1;
  }

  /** A grouped picker uses row IDs even if the card has only one owned printing. */
  private groupedRows(oracleId: string): CollectionCardDto[] | undefined {
    return this.groupSameCard ? this.groupMembers.get(oracleId) : undefined;
  }

  /** What the tile's picker is currently set to — the row when grouped, else the printing. */
  pickerValue(card: CollectionCardDto): string | null {
    return this.groupSameCard ? card.id : card.scryfallId;
  }

  /** Combined copies behind a grouped tile, or null when the card isn't grouped. */
  groupedTotals(oracleId: string): FinishCounts | null {
    return this.groupSameCard ? this.filterRules.totals(this.groupMembers, oracleId) : null;
  }

  // ---- Card mutations --------------------------------------------

  /**
   * Quantities are read from the store at dispatch time, not the template binding:
   * the reducer applies updates optimistically, so rapid clicks each build on the
   * previous click's value instead of racing on a stale snapshot.
   */
  private adjustCurrent(card: CollectionCardDto, finish: CopyFinish, delta: number): void {
    const current = this.collection()?.cards.find((c) => c.id === card.id) ?? card;
    this.copies.adjustCopies(this.collectionId, current, finish, delta);
  }

  incrementNormal(card: CollectionCardDto): void {
    this.adjustCurrent(card, 'normal', 1);
  }

  decrementNormal(card: CollectionCardDto): void {
    this.removeOne(card, 'normal');
  }

  incrementFoil(card: CollectionCardDto): void {
    this.adjustCurrent(card, 'foil', 1);
  }

  decrementFoil(card: CollectionCardDto): void {
    this.removeOne(card, 'foil');
  }

  private removeOne(card: CollectionCardDto, finish: CopyFinish): void {
    const current = this.collection()?.cards.find((c) => c.id === card.id) ?? card;
    const held = finish === 'foil' ? current.quantityFoil : current.quantity;
    if (held > 0 && finishTotal(current) <= 1) this.focusPastTile(card);
    this.adjustCurrent(current, finish, -1);
  }

  /** A press of a tile's finish counter (MtgEngine#637): the tile is a row the binder holds. */
  changeTileFinish(card: CollectionCardDto, change: FinishChange): void {
    const current = this.collection()?.cards.find((c) => c.id === card.id) ?? card;
    if (finishTotal(current) + change.delta <= 0) this.focusPastTile(card);
    this.adjustCurrent(current, copyFinish(change.finish), change.delta);
  }

  /**
   * The card's last copy takes its tile or Build row away, and with it the control that was
   * pressed. Focus goes to the next one (the one before it at the end), else to Add cards, or
   * to the search field in Build: never to the page.
   */
  private focusPastTile(card: CollectionCardDto): void {
    const root = this.host.nativeElement;
    const wraps = Array.from(
      root.querySelectorAll<HTMLElement>('.card-wrap[data-card-id], .side-list-row[data-tile-key]'),
    );
    const at = wraps.findIndex((w) => (w.dataset['cardId'] ?? w.dataset['tileKey']) === card.id);
    const focused = document.activeElement;
    if (at < 0) return;
    // The touch sheet and the tile's open menu both sit on <body>.
    const onTile = wraps[at].contains(focused) || wraps[at].querySelector('.fc-menu-open');
    // mutation-gate equivalent `focused.closest`: a document always has an active element (<body> at least).
    if (!onTile && !focused?.closest('.qty-sheet')) return;
    const next = wraps[at + 1] ?? wraps[at - 1];
    // A mouse row draws no open button: its plus takes the focus.
    const target =
      Array.from(next?.querySelectorAll<HTMLElement>('.card-open, .row-inc') ?? []).find(
        (el) => el.getClientRects().length > 0,
      ) ??
      root.querySelector<HTMLElement>(
        this.swapMode ? 'app-card-search-panel .search-input' : '.add-btn',
      );
    // mutation-gate equivalent `target.focus`: the header's Add cards is always there.
    target?.focus();
    // The sheet keeps focus inside itself until it closes, then lets it fall: catch it there.
    afterNextRender(
      () => {
        // mutation-gate equivalent `true`: the press's own render runs this, and focus is then on the target or the page.
        // mutation-gate equivalent `target.focus`: the header's Add cards is always there.
        if (document.activeElement === document.body) target?.focus();
      },
      { injector: this.injector },
    );
  }

  /** The finishes the tile's printing comes in, once its printings are loaded; else null. */
  tileFinishes(card: CollectionCardDto): readonly CardFinish[] | null {
    return this.tilePrintings.finishes(card, this.printings.cached(card.oracleId));
  }

  // ---- Display helpers ------------------------------------------

  typeLine(card: CollectionCardDto): string {
    return card.cardDetails ? buildTypeLine(card.cardDetails) : '';
  }

  // ---- Card detail modal ----------------------------------------

  openCard(card: CollectionCardDto): void {
    this.request?.unsubscribe();
    this.lookup = undefined;
    this.cardModal.open(card);
  }

  closeCard(): void {
    this.cardModal.close();
  }

  toggleTileFlip(card: CollectionCardDto, event: MouseEvent): void {
    event.stopPropagation();
    if (this.flippedCardIds.has(card.id)) this.flippedCardIds.delete(card.id);
    else this.flippedCardIds.add(card.id);
    this.cdr.markForCheck();
  }

  // ---- Card scanner ----------------------------------------

  /**
   * Adds one copy of the scanned printing, counted under the finish chosen in review, in the
   * session's location when it has one. The scanner stays open for the next card.
   */
  onCardScanned(scan: ScannedCard): void {
    this.store.dispatch(
      CollectionActions.addCard({
        collectionId: this.collectionId,
        request: {
          oracleId: scan.oracleId,
          scryfallId: scan.scryfallId,
          quantity: scan.finish === 'nonfoil' ? 1 : 0,
          quantityFoil: scan.finish === 'foil' ? 1 : 0,
          quantityEtched: scan.finish === 'etched' ? 1 : 0,
          ...(scan.storageLocationId ? { storageLocationId: scan.storageLocationId } : {}),
        },
      }),
    );
  }

  // ---- Detail cover picker ----------------------------------

  openDetailCoverPicker(): void {
    this.showDetailCoverPicker = true;
    this.cdr.markForCheck();
  }

  closeDetailCoverPicker(): void {
    this.showDetailCoverPicker = false;
    this.cdr.markForCheck();
  }

  onDetailCoverSelected(col: CollectionDetailDto, uri: string | null): void {
    this.store.dispatch(
      CollectionActions.updateCollectionMeta({
        id: this.collectionId,
        name: col.name,
        description: col.description ?? null,
        coverUri: uri,
      }),
    );
    this.closeDetailCoverPicker();
  }
}
