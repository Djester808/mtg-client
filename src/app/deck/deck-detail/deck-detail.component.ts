import { formatCount } from '../../utils/format-count';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { BoardOverlayDirective } from '../../directives/board-overlay.directive';
import { CardActionsComponent } from '../../components/card-actions/card-actions.component';
import { CountWrites } from '../../services/count-writes.service';
import { seenCard } from '../../utils/seen-cards';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { describeAiError, describeHttpError } from '../../utils/http-error.utils';
import { deckStatus, DeckStatus, formatName, keepCopies } from '../deck-status/deck-status';
import { hasCommanders, judgedRows } from '../card-rules';
import { RuleMarkComponent } from '../rule-mark.component';
import {
  DeckFixRequest,
  DeckStatusPanelComponent,
} from '../deck-status/deck-status-panel.component';
import { DeckCheckAnnouncerComponent } from '../deck-status/deck-check-announcer.component';
import { DeckCheckVoice } from '../deck-status/deck-check-voice.service';
import {
  DeckInsightsTabsComponent,
  InsightsTab,
} from '../deck-insights-tabs/deck-insights-tabs.component';
import { DeckPriceComponent } from '../deck-price/deck-price.component';
import { HeaderCoverArtComponent } from '../../components/header-cover-art/header-cover-art.component';
import { awaitedDeck, deckMoreItems, deckPrice } from '../deck-header/deck-header-model';
import { TileMenuComponent, TileMenuItem } from '../../components/tile-menu/tile-menu.component';
import { IntroState } from '../../shared/intro-state';
import { BackEntry } from '../../shared/back-entry';
import { DeckCommanders } from '../deck-commanders';
import { ChosenCommanderComponent } from '../secondary-commander/chosen-commander.component';
import { SecondaryCommanderComponent } from '../secondary-commander/secondary-commander.component';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import { FocusFollowsMove } from '../../shared/focus-follows-move';
import { placeMenu } from '../../shared/menu-placement';
import { navBarBottom, safeAreaBox } from '../../shared/shell-metrics';
import {
  closesDrawer,
  DeckDrawer,
  focusIsInDrawer,
  returnFocusFromDrawer,
} from './deck-drawer-focus';
import {
  Component,
  ElementRef,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  HostListener,
  Injector,
  NgZone,
  ViewChild,
  afterNextRender,
  afterRender,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { PanelWidth } from './panel-width';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DeckInsightsComponent } from '../deck-insights/deck-insights.component';
import {
  BoardKey,
  BoardSwitchComponent,
} from '../../components/board-switch/board-switch.component';
import { HeightVarDirective } from '../../directives/height-var.directive';
import { PinRoomDirective } from '../../directives/pin-room.directive';
import { ActivatedRoute, Router } from '@angular/router';
import { ActionsSubject, ScannedActionsSubject, Store } from '@ngrx/store';
import { ofType } from '@ngrx/effects';
import { oneCopy, type DeckState } from '../../store/deck/deck.reducer';
import { libraryLimits } from '../../models/library-limits';
import { toObservable } from '@angular/core/rxjs-interop';
import { sessionChanges } from '../../store/session-boundary';
import {
  NEVER,
  combineLatest,
  startWith,
  distinctUntilChanged,
  shareReplay,
  Observable,
  Subject,
  switchMap,
  takeUntil,
  of,
  catchError,
  concat,
  map,
  take,
  EMPTY,
} from 'rxjs';
import { AppState } from '../../store';
import { DeckActions } from '../../store/deck/deck.actions';
import {
  selectActiveDeck,
  selectDeckLoading,
  selectDecks,
  selectFailedDeck,
} from '../../store/deck/deck.selectors';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import {
  NEEDS_CONNECTION_ID,
  NeedsConnectionDirective,
  needsReason,
} from '../../shared/needs-connection.directive';
import { SaveStatusComponent } from '../../components/save-status/save-status.component';
import { PendingSave, toldRename } from '../../store/pending-save';
import { injectSaveAnswer } from '../../store/save-answer';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { CollectionCardDto, PrintingDto, CardDto } from '../../models/card.models';
import { HttpResponse } from '@angular/common/http';
import {
  DeckDetailDto,
  DeckDto,
  DeckApiService,
  DeckExportFormat,
} from '../../services/deck-api.service';
import {
  CardGridFilterService,
  CardGroupMode,
  CardSection,
  sortSections,
} from '../../services/card-grid-filter.service';
import { DeckLegalityService } from '../deck-legality.service';
import { COMMANDER_STYLE_FORMATS, CONSTRUCTED_FORMATS } from '../deck-formats';
import { PrintingsService } from '../../services/printings.service';
import { PreferencesApiService, UserPreferences } from '../../services/preferences-api.service';
import { CollectionApiService } from '../../services/collection-api.service';
import { ToastService } from '../../services/toast.service';
import {
  buildTypeLine,
  colorIdentityViolations as identityViolations,
  isUnowned,
} from '../../utils/card.utils';
import { randomUuid } from '../../utils/uuid';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { CardFilters } from '../../models/card-filters';
import { keepFilters, restoreFilters } from '../../services/kept-filters';
import { HeaderFitDirective } from '../deck-header/header-fit.directive';
import { LabelFitDirective } from '../deck-header/label-fit.directive';
import { LevelNamesDirective } from '../deck-header/level-names.directive';
import { DeckViewState } from './deck-view-state';
import { CardGridFiltersComponent } from '../../components/card-grid-filters/card-grid-filters.component';
import { CollectionViewComponent } from '../../components/collection-view/collection-view.component';
import {
  DECK_GROUP_OPTIONS,
  DECK_LAYOUTS,
  DECK_SORTS,
  DeckLayout,
  DeckSort,
  deckSections,
  GroupPrice,
  groupPrice,
  listDropGap,
  slotCopy,
} from './deck-layout';
import { SortDir } from '../../models/card-filters';
import { CardTileComponent } from '../../components/card-tile/card-tile.component';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import {
  flyCardGhost,
  FlightSource,
  PLAIN_CARD,
  shownArt,
  visibleRect,
} from '../../shared/fly-card';
import { ReorderMotionDirective, motionReduced } from '../../shared/reorder-motion.directive';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { CardModalComponent } from '../../components/card-modal/card-modal.component';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { DeckBuildComponent } from '../deck-build/deck-build.component';
import { CoverPickerModalComponent } from '../../components/cover-picker-modal/cover-picker-modal.component';
import { DeckSuggestionsPanelComponent } from '../../components/deck-suggestions-panel/deck-suggestions-panel.component';
import { ManaSuggestPanelComponent } from '../../components/mana-suggest-panel/mana-suggest-panel.component';
import { DeckRefinePanelComponent } from '../../components/deck-refine-panel/deck-refine-panel.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import {
  ExportDialogComponent,
  ExportOption,
} from '../../components/export-dialog/export-dialog.component';
import { deckExportOptions } from '../deck-export-options';
import { SelectMenuComponent } from '../../components/select-menu/select-menu.component';
import { ForumActions } from '../../store/forum/forum.actions';
import { selectForumError, selectForumPublishing } from '../../store/forum/forum.selectors';
import { PublishWindow } from '../../store/forum/publish-window';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { MenuKeysDirective } from '../../shared/menu-keys.directive';
import { CardOpenDirective } from '../../shared/card-open.directive';
import { PressHoldsDirective } from '../../shared/press-holds.directive';
import { isTouchTap } from '../../shared/touch-tap';
import { TileQtySheetComponent } from '../../components/tile-qty-sheet/tile-qty-sheet.component';
import { finishTotal } from '../../models/card-finishes';
import { shownPrintingId } from '../../components/card-modal/card-modal-price.pipe';

export type ViewMode = 'list' | 'visual' | 'free';

/** What the side drawer holds. */
type SideTab = 'stats' | 'commander' | 'notes' | 'rules' | 'tags';

const SIDE_TABS: readonly DeckDrawer[] = ['stats', 'commander', 'notes', 'rules', 'tags'];

function isSideTab(drawer: DeckDrawer): boolean {
  return SIDE_TABS.includes(drawer);
}

export interface FreeColumn {
  id: string;
  label: string;
  cardIds: string[];
  width?: number;
}

function readDeckSetting(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Shape guard for layouts read back from localStorage. */
function isFreeColumns(v: unknown): v is FreeColumn[] {
  return (
    Array.isArray(v) &&
    v.every(
      (col): boolean =>
        !!col &&
        typeof col === 'object' &&
        typeof (col as FreeColumn).id === 'string' &&
        typeof (col as FreeColumn).label === 'string' &&
        Array.isArray((col as FreeColumn).cardIds) &&
        (col as FreeColumn).cardIds.every((id) => typeof id === 'string'),
    )
  );
}

/** The board switch's tabs: the `#boardTools` template's control, in either of its two homes
 * (not the swap-mode side list's own switch). */
const BOARD_TOOLS = ':is(.board-row, .detail-header) .board-tab';

@Component({
  selector: 'app-deck-detail',
  standalone: true,
  imports: [
    HeaderFitDirective,
    LabelFitDirective,
    LevelNamesDirective,
    TileArtComponent,
    SecondaryCommanderComponent,
    ChosenCommanderComponent,
    ReorderMotionDirective,
    CommonModule,
    FormsModule,
    ManaCostComponent,
    CardModalComponent,
    CardActionsComponent,
    CardSearchPanelComponent,
    DeckBuildComponent,
    CoverPickerModalComponent,
    DeckSuggestionsPanelComponent,
    ManaSuggestPanelComponent,
    DeckRefinePanelComponent,
    DeckInsightsComponent,
    BoardSwitchComponent,
    BoardOverlayDirective,
    HeightVarDirective,
    TabKeysDirective,
    PinRoomDirective,
    SelectMenuComponent,
    CardGridFiltersComponent,
    CollectionViewComponent,
    CardTileComponent,
    OracleSymbolsPipe,
    ScrollEdgesDirective,
    ExportDialogComponent,
    ConfirmDialogComponent,
    DialogFocusDirective,
    MenuKeysDirective,
    PressHoldsDirective,
    TileQtySheetComponent,
    CardOpenDirective,
    LoadErrorComponent,
    NeedsConnectionDirective,
    SaveStatusComponent,
    DeckStatusPanelComponent,
    DeckCheckAnnouncerComponent,
    DeckInsightsTabsComponent,
    DeckPriceComponent,
    HeaderCoverArtComponent,
    TileMenuComponent,
    RuleMarkComponent,
  ],
  templateUrl: './deck-detail.component.html',
  styleUrls: ['./deck-detail.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DeckViewState, DeckCheckVoice],
})
export class DeckDetailComponent implements OnInit, OnDestroy {
  /** The open board, its filters and what follows from them. */
  readonly view = inject(DeckViewState);
  deck$: Observable<DeckDetailDto | null>;
  /** The deck, or while it is on its way its stand-in, for the header alone (MtgEngine#1194). */
  headerDeck$: Observable<DeckDetailDto>;
  loading$: Observable<boolean>;
  commanderCardDetails$: Observable<CardDto | null>;

  /** The filter vocabulary shared with the collection grid (models/card-filters.ts). */
  get filters(): CardFilters {
    return this.view.filters;
  }
  sortMode: CardGroupMode = 'cmc';

  /** The collection's groupings, in a deck's words. */
  readonly sortModeOptions = DECK_GROUP_OPTIONS;

  /** The Format menu's two groups, from the list the deck dialogs use. */
  readonly formatGroups = [COMMANDER_STYLE_FORMATS, CONSTRUCTED_FORMATS];

  /** The commander drawer of a deck without a commander holds its notes alone (MtgEngine#844). */
  get hasCommander(): boolean {
    return hasCommanders(this.currentDeck?.format ?? null);
  }

  readonly panelTabs = [
    { id: 'rules', label: 'Rules' },
    { id: 'commander', label: 'Commander' },
    { id: 'stats', label: 'Insights' },
  ] as const;

  get drawerName(): string {
    if (this.sideTab === 'stats') return 'Insights';
    if (this.sideTab === 'commander') return 'Commander';
    if (this.sideTab === 'notes') return 'Notes';
    if (this.sideTab === 'tags') return 'Tags';
    const format = this.currentDeck?.format;
    // A deck without a format has no rules to name: the panel is only its choice.
    return format ? `${formatName(format)} rules` : 'Format';
  }

  get drawerIcon(): string {
    return this.sideTab === 'notes' ? 'bi-journal-text' : 'bi-tags';
  }

  /**
   * The narrow header: phones, small tablets and the landscape rail. Rename and the
   * tags move to More. Insights and Add cards stay beside the rules when they fit.
   */
  get compactHeader(): boolean {
    return this.isPhone || this.breakpoints.isNavCollapsed() || this.toolsInRail;
  }

  /**
   * A phone and its rail draw the commander's button as its icon, beside the status; a small
   * tablet still names the commander (MtgEngine#1113, #1157).
   */
  get commanderIconOnly(): boolean {
    return this.isPhone || this.toolsInRail;
  }

  /** Build over the whole screen says the deck check itself, so the page does not say it too. */
  get buildSpeaks(): boolean {
    return this.swapMode && this.breakpoints.isNavCollapsed();
  }

  // ---- Header, status and More (MtgEngine#848) -----------------
  // Each answer is kept per deck object: a new object on every check would change a child's
  // input, or a list's identity, during change detection.

  readonly formatName = formatName;
  readonly hasCommanders = hasCommanders;
  private readonly statusMemo = new WeakMap<DeckDetailDto, DeckStatus | null>();
  private readonly headerPriceMemo = new WeakMap<DeckDetailDto, ReturnType<typeof deckPrice>>();
  private readonly changersMemo = new WeakMap<DeckDetailDto, string[]>();
  private moreMemo: {
    deck: DeckDetailDto;
    compact: boolean;
    items: TileMenuItem[];
  } | null = null;
  /** The More button while its menu is open. */
  moreAnchor: HTMLElement | null = null;

  /** Each stand-in's copies: it has no cards to count. Holding it here marks it as one. */
  private readonly awaitedCopies = new WeakMap<DeckDetailDto, number>();
  private readonly standIns = new WeakMap<DeckDto, DeckDetailDto>();
  private unknownDeck?: DeckDetailDto;

  private standIn(row: DeckDto | undefined): DeckDetailDto {
    const kept = row ? this.standIns.get(row) : this.unknownDeck;
    if (kept?.id === this.deckId) return kept;
    const { deck, copies, price, commander } = awaitedDeck(this.deckId, row);
    this.awaitedCopies.set(deck, copies);
    this.headerPriceMemo.set(deck, price);
    this.commanderLabels.set(deck, commander);
    if (row) this.standIns.set(row, deck);
    else this.unknownDeck = deck;
    return deck;
  }

  /** A deck that did not load has no header to draw, only the way back. */
  isLost(deck: DeckDetailDto): boolean {
    return this.isAwaited(deck) && !!this.deckLoadFailure();
  }

  isAwaited(deck: DeckDetailDto): boolean {
    return this.awaitedCopies.has(deck);
  }

  status(deck: DeckDetailDto): DeckStatus | null {
    if (!this.statusMemo.has(deck)) this.statusMemo.set(deck, deckStatus(deck));
    return this.statusMemo.get(deck)!;
  }

  price(deck: DeckDetailDto): ReturnType<typeof deckPrice> {
    if (!this.headerPriceMemo.has(deck)) this.headerPriceMemo.set(deck, deckPrice(deck));
    return this.headerPriceMemo.get(deck)!;
  }

  gameChangerList(deck: DeckDetailDto): string[] {
    let names = this.changersMemo.get(deck);
    if (!names) {
      names = this.gameChangerCards(deck).map((c) => c.cardDetails?.name ?? c.oracleId);
      this.changersMemo.set(deck, names);
    }
    return names;
  }

  private readonly commanderLabels = new WeakMap<
    DeckDetailDto,
    { full: string | null; front: string | null }
  >();

  commanderName(deck: DeckDetailDto) {
    const cached = this.commanderLabels.get(deck);
    if (cached) return cached;
    const primary = this.commanderCard(deck)?.cardDetails?.name;
    const partner = deck.secondaryCommanderOracleId
      ? deck.cards.find((c) => c.oracleId === deck.secondaryCommanderOracleId)?.cardDetails?.name
      : null;
    const names = [primary, partner].filter((name): name is string => !!name);
    const full = names.join(' + ');
    const front = names.map((name) => name.split(' // ')[0]).join(' + ');
    const labels = { full: full || null, front: front === full ? null : front };
    this.commanderLabels.set(deck, labels);
    return labels;
  }

  moreItems(deck: DeckDetailDto): TileMenuItem[] {
    const compact = this.compactHeader;
    let memo = this.moreMemo;
    if (memo?.deck !== deck || memo.compact !== compact) {
      memo = this.moreMemo = { deck, compact, items: deckMoreItems(deck, compact) };
    }
    return memo.items;
  }

  toggleMore(button: HTMLElement): void {
    this.moreAnchor = this.moreAnchor ? null : button;
    this.moreOpenedRows = this.moreRows;
  }

  /** What decides More's rows, and what it was when the menu opened. */
  private get moreRows(): boolean {
    return this.compactHeader;
  }
  private moreOpenedRows = false;

  /**
   * A turned screen changes More's rows and takes the focused one with it. The menu is on
   * <body>, outside what `movedFocus` hears, so it closes and More takes the focus.
   */
  private closeMoreOnTurn(): void {
    if (!this.moreAnchor || this.moreOpenedRows === this.moreRows) return;
    this.moreAnchor = null;
    this.host.nativeElement.querySelector<HTMLElement>('.deck-more-btn')?.focus();
    this.cdr.markForCheck();
  }

  /** Format is in the panel, after the whole board in tab order: focus goes in with it. */
  openRules(): void {
    this.openSidePanel('rules', () => this.focusDrawerClose());
  }

  pickMore(id: string, deck: DeckDetailDto): void {
    this.moreAnchor = null;
    // Focus was back on More; it follows into the drawer, whose Escape returns it there.
    if (id === 'notes' || id === 'tags') this.openSidePanel(id, () => this.focusDrawerClose());
    else if (id === 'suggest')
      this.toggleSuggestionsPanel(() => this.focusDrawerClose('.sugg-close'));
    else if (id === 'refine') this.toggleRefinePanel(() => this.focusDrawerClose('.rf-close'));
    else if (id === 'export') this.openExport(deck);
    else if (id === 'cover') this.openDetailCoverPicker(deck);
    else if (id === 'publish') this.openPublishModal();
    else if (id === 'published') void this.router.navigate(['/community/forum']);
    else if (id === 'rename') this.startRename(deck);
    this.cdr.markForCheck();
  }

  /** The header's Insights button closes the active view. */
  toggleInsights(): void {
    this.openSidePanel('stats');
  }

  /** Both choices live in the same drawer. The pressed radio keeps focus. */
  showInsights(tab: InsightsTab): void {
    this.showManaSuggestPanel = tab === 'mana';
    this.showSidePanel = tab === 'stats';
    this.rememberPanelTab(tab);
    this.cdr.markForCheck();
  }

  /** One Back entry for the whole sheet, so a reload opens what was last shown. */
  private rememberPanelTab(tab: SideTab | 'mana'): void {
    if (this.commanderEntry.held && this.breakpoints.isNavCollapsed())
      history.replaceState({ ...history.state, deckPanelTab: tab }, '');
  }

  /** One of the rules panel's fixes. */
  applyFix({ fix, problem }: DeckFixRequest, deck: DeckDetailDto): void {
    if (fix === 'add') {
      // Build holds its own search under the drawer: close the drawer and go to it.
      if (this.swapMode) {
        this.closeDrawer('rules');
        this.build?.find();
      } else if (!this.showSearchPanel) this.toggleSearchPanel();
      return;
    }
    if (fix === 'commander') {
      // The pressed button leaves with the Rules drawer; focus follows into the new one.
      this.openSidePanel('commander', () => this.focusDrawerClose());
      return;
    }
    const oracleId = problem.card!.oracleId;
    // The pressed button leaves with its problem; keep focus in the drawer.
    this.focusDrawerClose();
    // A second press waits for the server's next verdict, so one press is one change.
    if (this.fixing.get(oracleId) === deck.legality) return;
    this.fixing.set(oracleId, deck.legality);
    if (fix === 'maybe') {
      this.moveToMaybe(deck, oracleId);
      return;
    }
    for (const { card, request } of keepCopies(deck, oracleId, fix === 'keep' ? problem.keep : 0)) {
      this.store.dispatch(
        request
          ? DeckActions.updateCard({ deckId: this.deckId, cardId: card.id, request })
          : DeckActions.removeCard({
              deckId: this.deckId,
              cardId: card.id,
              name: card.cardDetails?.name,
            }),
      );
    }
  }

  /** "Try again" after a check that did not finish; its button leaves, so focus stays here. */
  recheck(): void {
    this.focusDrawerClose();
    this.store.dispatch(DeckActions.recheckLegality({ deckId: this.deckId }));
  }

  private focusDrawerClose(close = '.side-panel-close'): void {
    this.host.nativeElement.querySelector<HTMLElement>(close)?.focus({ preventScroll: true });
  }

  /** The verdict each card's fix was pressed under. */
  private readonly fixing = new Map<string, DeckDetailDto['legality']>();

  /** Moves every copy the rules count to Maybe. The server folds rows, so the deck is re-read. */
  private moveToMaybe(deck: DeckDetailDto, oracleId: string): void {
    const moves = judgedRows(deck, oracleId).map((c) =>
      this.writes.move(
        deck.id,
        c.id,
        c.cardDetails?.name ?? 'The card',
        (seen = seenCard(c)) =>
          this.deckApi.updateCard(deck.id, c.id, {
            ...seen,
            board: 'maybe',
            seen,
          }),
        (row) => row,
      ),
    );
    // Read again in place: a load would blank the page and lose the scroll. A page that was
    // left loads afresh, and a refresh from it would cancel the next deck's.
    const reload = () => {
      if (!this.destroyed) this.store.dispatch(DeckActions.refreshDeck({ id: this.deckId }));
    };
    // Not ended with the page: cancelling a turn in the queue drops the writes behind it.
    concat(...moves)
      .pipe(takeUntil(this.sessionEnd))
      .subscribe({
        complete: reload,
        error: (err) => {
          this.fixing.delete(oracleId);
          this.toast.error(describeHttpError(err));
          reload();
        },
      });
  }

  deckSize(deck: DeckDetailDto, total: number): { text: string; wrong: boolean } {
    return this.legality.deckSize(deck, total);
  }

  /** Only too many cards turns the count red: a short deck is the status button's to say. */
  countOver(deck: DeckDetailDto): boolean {
    const max = deck.legality?.maxCards;
    return (
      !deck.legalityCheck &&
      max != null &&
      deck.legality!.issues.includes('DeckSize') &&
      deck.legality!.cardCount > max
    );
  }

  /** The header's count: "95/100" where the format has one size, else the count alone. */
  countText(deck: DeckDetailDto): string {
    const { minCards: min, maxCards: max } = deck.legality ?? {};
    const total = formatCount(this.totalCount(deck));
    return min != null && min === max ? `${total}/${min}` : total;
  }

  /** The count line's word, when a phone does not draw it: beside a target it is only read. */
  unseenWord(deck: DeckDetailDto): string | null {
    return this.isPhone && this.countText(deck).includes('/') ? this.countWord(deck) : null;
  }

  /** What the count line draws, as one run of text. */
  countLine(deck: DeckDetailDto): string {
    const count = this.countText(deck);
    return this.unseenWord(deck) ? count : `${count} ${this.countWord(deck)}`;
  }

  private countWord(deck: DeckDetailDto): string {
    return this.totalCount(deck) === 1 ? 'card' : 'cards';
  }

  /** The bar mutated `filters` in place — OnPush needs the explicit mark. */
  // Like collection Insights, refresh the OnPush bar even if every visible card matched.
  onInsightFilter(): void {
    this.view.filters = Object.assign(new CardFilters(), this.filters);
    this.onFiltersChanged();
  }

  onFiltersChanged(): void {
    keepFilters(this.publicationDrafts.owner(), 'deck', this.deckId, this.filters);
    if (this.currentDeck) this.pruneSelection(this.currentDeck);
    this.cdr.markForCheck();
  }

  // ---- Tag input suggestions -----------------------------------

  tagSuggOpen = false;

  tagSuggestions(deck: DeckDetailDto): string[] {
    const q = this.tagDraft.trim().toLowerCase();
    const existing = new Set((deck.tags ?? []).map((t) => t.toLowerCase()));
    return this.tagHistory
      .filter((t) => !existing.has(t.toLowerCase()))
      .filter((t) => !q || t.toLowerCase().includes(q))
      .slice(0, 8);
  }

  pickDeckTag(tag: string, deck: DeckDetailDto): void {
    this.tagDraft = tag;
    this.commitTagInput(deck);
    this.tagSuggOpen = false;
    this.cdr.markForCheck();
  }

  closeTagSuggSoon(): void {
    setTimeout(() => {
      this.tagSuggOpen = false;
      this.cdr.markForCheck();
    }, 120);
  }

  viewMode: ViewMode = 'list';
  textStyle = false;
  zoomLevel = 1.0;
  get activeBoard(): BoardKey {
    return this.view.board;
  }
  set activeBoard(board: BoardKey) {
    this.view.board = board;
  }

  changeBoard(board: BoardKey): void {
    this.activeBoard = board;
    this.onFiltersChanged();
  }

  /** Arena-style swap: search browser fills the board area, deck becomes a side list. */
  swapMode = false;
  showSearchPanel = false;
  showSuggestionsPanel = false;
  showManaSuggestPanel = false;
  showRefinePanel = false;
  showSidePanel = false;
  sideTab: SideTab = 'stats';

  /** The side drawer is on screen: chosen, and not given up to the search panel. */
  get sidePanelOpen(): boolean {
    return (
      (this.showSidePanel || this.showManaSuggestPanel) && (this.swapMode || !this.showSearchPanel)
    );
  }

  freeColumns: FreeColumn[] = [];
  selectedFreeColId: string | null = null;
  editingColumnId: string | null = null;
  columnLabelDraft = '';
  dragCardId: string | null = null;
  /** All free-layout positions refer to cardIds, including hidden and stale entries. */
  dragSourceIndex: number | null = null;
  dragSourceColId: string | null = null;
  dragOverColId: string | null = null;
  dragOverIndex: number | null = null;
  dragColId: string | null = null;
  dragOverColInsertIdx: number | null = null;

  readonly limits = libraryLimits;
  isRenaming = false;
  renameDraft = '';
  tagDraft = '';

  showDetailCoverPicker = false;

  showPublishModal = false;
  private readonly publicationDrafts = inject(OwnerDraftsService);
  private readonly writes = inject(CountWrites);
  private readonly sessionEnd = sessionChanges(
    inject(ScannedActionsSubject, { optional: true }) ?? NEVER,
  );
  private readonly toast = inject(ToastService);
  private readonly sendSave = injectSaveAnswer();
  readonly rename = new PendingSave(this.sendSave, () => this.cdr.markForCheck());
  private publicationText = '';
  get publishDescription(): string {
    return this.publicationText;
  }
  set publishDescription(value: string) {
    this.publicationText = value;
    this.publicationDrafts.write('publish', this.deckId, value);
  }
  publishLoading = false;
  publishError = '';
  private readonly forumError = inject(Store).selectSignal(selectForumError);
  private readonly publishWindow = inject(PublishWindow);

  currentDeck: DeckDetailDto | null = null;

  selectedCard: CollectionCardDto | null = null;
  modalViewScryfallId: string | null = null;

  modalSlotKey: string | null = null;
  private _modalFlipped = false;
  get modalFlipped(): boolean {
    return this._modalFlipped;
  }
  set modalFlipped(val: boolean) {
    this._modalFlipped = val;
    if (this.modalSlotKey) {
      if (val) this.flippedCardIds.add(this.modalSlotKey);
      else this.flippedCardIds.delete(this.modalSlotKey);
      this.cdr.markForCheck();
    }
  }
  flippedCardIds = new Set<string>();
  stackDensity: 'full' | 'half' | 'name' = 'half';

  /**
   * Drives the choices that are the breakpoint's to make and cannot be expressed in CSS:
   * the default group arrangement below, and which facet values the bar offers.
   */
  readonly breakpoints = inject(BreakpointsService);

  get isPhone(): boolean {
    return this.breakpoints.isPhone();
  }

  /**
   * On a short landscape screen the board switch and the drawer buttons (Stats, Commander,
   * Mana, Suggest, Refine) render in the header rail, under Export and Publish, instead of
   * above the cards. There, at large text, the switch stacked three rows high and the buttons
   * took a row each: they filled the column beside the rail and the deck opened on no card
   * (MtgEngine#555). CSS cannot reparent them.
   */
  get toolsInRail(): boolean {
    return this.breakpoints.isShortLandscape();
  }

  /** When the screen turns, `toolsInRail` moves the focused board or drawer button; focus
   * goes to its twin in the other place (shared/focus-follows-move). */
  private readonly movedFocus: FocusFollowsMove[];

  @HostListener('focusin', ['$event.target'])
  noteFocus(el: HTMLElement): void {
    // Tags have no twin on a narrower header: More holds it there.
    const at = el.closest('.deck-tag-summary')
      ? this.host.nativeElement.querySelector<HTMLElement>('.deck-more-btn')!
      : el;
    for (const group of this.movedFocus) group.note(el, at);
  }

  @HostListener('focusout', ['$event.target'])
  forgetFocus(el: HTMLElement): void {
    for (const group of this.movedFocus) group.forget(el);
  }

  /**
   * Visual view's group arrangement. Horizontal is the deck-building idiom — one column
   * per CMC, read as a curve — and it is right on a desktop board.
   *
   * On a phone it is not: the columns are a fixed 140px each, so a 13-card deck laid the
   * board out 1060px wide inside a 369px window and every group after the second was off
   * the glass behind a sideways scroll nothing advertises. Nothing about that arrangement
   * is the user's own work (unlike free view's saved positions), so it reflows instead of
   * panning — groups stack, cards wrap inside them. The Display toggle still switches it
   * back for anyone who wants to pan.
   */
  groupDir: 'h' | 'v' = this.isPhone ? 'v' : 'h';
  layoutSaved = false;
  private dirtyLayout = false;
  get freeLayoutDirty(): boolean {
    return this.dirtyLayout;
  }
  set freeLayoutDirty(dirty: boolean) {
    // A change or a newly loaded board ends the previous save confirmation.
    this.dirtyLayout = dirty;
    this.layoutSaved = false;
  }
  showUnsavedLayoutModal = false;
  showSortResetModal = false;
  /** The commander waiting on the Remove confirmation, or null when it is closed. */
  removeCommanderTarget: CollectionCardDto | null = null;

  dragSelectBox: { x: number; y: number; w: number; h: number } | null = null;
  isDragSelecting = false;
  dragSelectMode: 'column' | 'card' = 'column';
  dragSelectedColIds: Set<string> = new Set();
  selectedCardSlots: Map<string, string> = new Map(); // slotKey → cardId
  isDraggingMultiCards = false;
  isDraggingMultiCols = false;
  multiDragColIds: string[] = [];
  private multiDragCards: { colId: string; cardId: string; index: number }[] = [];
  private dragSelectOrigin = { x: 0, y: 0 };
  private dragSelectListEl: HTMLElement | null = null;
  private dragSelectJustEnded = false;
  private edgeScrollAnimId: number | null = null;

  private pendingNavigation: (() => void) | null = null;
  protected pendingSortMode: CardGroupMode | null = null;
  private pendingSortDeck: DeckDetailDto | null = null;

  resizingColId: string | null = null;

  stackOrders = new Map<string, string[]>();
  /** What each stack actually displayed on the last render — the index space drag events live in. */
  private displayedStackOrders = new Map<string, string[]>();

  // Teardown for the one in-progress pointer drag (only one can be active at a time).
  // Set at drag start, cleared by the drag's own finish; ngOnDestroy calls it so a drag
  // interrupted by navigation (e.g. a 401 logout redirect) doesn't leak window listeners.
  private activeDragCleanup: (() => void) | null = null;
  stackDragGroupKey: string | null = null;
  stackDragFromIdx: number | null = null;
  stackDragOverIdx: number | null = null;

  listOrders = new Map<string, string[]>();
  listDragGroupKey: string | null = null;
  listDragFromIdx: number | null = null;
  listDragOverIdx: number | null = null;

  isSearchDragOver = false;

  get modalPrintings(): PrintingDto[] {
    return this.selectedCard ? (this.printings.cached(this.selectedCard.oracleId) ?? []) : [];
  }

  @ViewChild(CardGridFiltersComponent) private gridFilters?: CardGridFiltersComponent;
  @ViewChild(CardSearchPanelComponent) searchPanel?: CardSearchPanelComponent;
  @ViewChild(DeckBuildComponent) build?: DeckBuildComponent;
  private readonly injector = inject(Injector);

  /** One card's own width in Free arrange, at the board's zoom and text size as CSS resolves
   * it. A hidden probe carries it, so its resize is every change of either (MtgEngine#1098). */
  private freeCardWidth = Infinity;
  private cardProbeSize?: ResizeObserver;

  @ViewChild('cardProbe') set cardProbe(probe: ElementRef<HTMLElement> | undefined) {
    this.cardProbeSize?.disconnect();
    if (!probe) return;
    this.cardProbeSize = new ResizeObserver(() => {
      this.freeCardWidth = probe.nativeElement.offsetWidth || Infinity;
      this.cdr.markForCheck();
    });
    this.cardProbeSize.observe(probe.nativeElement);
  }

  /** A widened column is a grid only when two cards fit side by side; else it stays a stack. */
  wrapsColumn(col: FreeColumn): boolean {
    // Two cards, the 8 px between them, the column's padding and border.
    return !this.textStyle && !!col.width && col.width >= 2 * this.freeCardWidth + 8 + 18;
  }

  // Protected rather than private: the refine panel binds it. Angular templates can reach
  // protected members, and the alternative — a public field or a getter — would widen the
  // surface further than the one binding needs.
  protected deckId = '';
  /** Server writes are off while the status line is up (MtgEngine#445). */
  readonly notice = inject(OfflineNoticeService);
  private readonly actions = inject(ActionsSubject);
  readonly rereadFailed = signal(false);
  readonly rereading = signal(false);

  /** The stale panel's Try again, and what a returning server does. */
  reread(): void {
    this.rereading.set(true);
    this.store.dispatch(DeckActions.refreshDeck({ id: this.deckId }));
  }
  private readonly offline = this.notice.offline;
  private readonly deckLoading = inject(Store).selectSignal(selectDeckLoading);
  private readonly failedDeck = inject(Store).selectSignal(selectFailedDeck);
  // mutation-gate equivalent `signal("Stryker was here!")`: ngOnInit sets the id before the template reads it
  private readonly deckIdSignal = signal('');
  /** This deck did not load and there is no saved copy: the error panel, not "Loading…". */
  readonly deckLoadFailure = computed(() => {
    const failure = this.failedDeck();
    return failure?.id === this.deckIdSignal() ? failure : null;
  });

  /** The error panel's Try again. */
  retryLoad(): void {
    this.store.dispatch(DeckActions.loadDeck({ id: this.deckId }));
  }
  private _rafPending = false;
  private destroy$ = new Subject<void>();
  private destroyed = false;

  constructor(
    private store: Store<AppState>,
    private route: ActivatedRoute,
    private router: Router,
    private printings: PrintingsService,
    private deckApi: DeckApiService,
    private cdr: ChangeDetectorRef,
    private prefs: PreferencesApiService,
    private host: ElementRef<HTMLElement>,
    private zone: NgZone,
    readonly legality: DeckLegalityService,
    private gridFilter: CardGridFilterService,
    private collectionApi: CollectionApiService,
  ) {
    this.panelWidth = new PanelWidth(host.nativeElement.ownerDocument, () => {
      cdr.markForCheck();
      cdr.detectChanges();
    });
    // A window with no room for Wide: narrow, and it stays narrow when the window grows back.
    effect(() => {
      if (this.breakpoints.isNavCollapsed()) {
        // The button leaves with this change; a keyboard on it goes to Close.
        const focused = host.nativeElement.ownerDocument.activeElement;
        if (focused?.closest('app-panel-width-button')) this.focusDrawerClose();
        this.panelWidth.reset();
        cdr.markForCheck();
      }
    });
    // A deck that loses its last main-board card has no Wide: narrow, focus kept in the drawer.
    this.store
      .select(selectActiveDeck)
      .pipe(takeUntil(this.destroy$))
      .subscribe((deck) => {
        if (!deck || !this.panelWidth.wide || this.hasMainCards(deck)) return;
        this.panelWidth.reset();
        cdr.markForCheck();
        // The pressed control and the button leave in the coming render.
        afterNextRender(
          () => {
            const doc = host.nativeElement.ownerDocument;
            if (doc.activeElement === doc.body) this.focusDrawerClose();
          },
          { injector: this.injector },
        );
      });
    sessionChanges(inject(ActionsSubject))
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.endRename();
        this.rename.forget();
      });
    this.deck$ = combineLatest([
      this.store.select(selectActiveDeck),
      toObservable(this.offline).pipe(startWith(this.offline()), distinctUntilChanged()),
    ]).pipe(
      map(([deck, offline]) =>
        deck && offline
          ? {
              ...deck,
              legality: null,
              legalityCheck: 'failed' as const,
              legalityError: 'Reconnect to check the deck.',
            }
          : deck,
      ),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.headerDeck$ = combineLatest([this.deck$, this.store.select(selectDecks)]).pipe(
      map(([deck, rows]) => deck ?? this.standIn(rows?.find((row) => row.id === this.deckId))),
    );
    this.loading$ = this.store.select(selectDeckLoading);
    this.commanderCardDetails$ = this.deck$.pipe(
      map((deck) =>
        deck && hasCommanders(deck.format) ? (this.commanderCard(deck)?.cardDetails ?? null) : null,
      ),
    );
    // The phone header moves Format and Add Cards too, each in its own group: they swap places
    // in the DOM, so one shared index would hand focus to the other (MtgEngine#844).
    this.movedFocus = [
      BOARD_TOOLS,
      '.header-add-btn',
      '.deck-insights-btn',
      '.deck-more-btn',
      '.deck-status-btn',
      '.tool-btn--cmdr',
    ].map((selector) => new FocusFollowsMove(host.nativeElement, selector, zone));
    // A reload keeps the drawer entry. Wait for its deck and for the shell to lose inert
    // so the same focus directive as on a normal open can reach Close. A deck that does not
    // load has no drawer, so the entry goes back.
    if (this.commanderEntry.waiting) {
      const intro = inject(IntroState).playing;
      const arrival = afterRender(() => {
        const failed = this.deckLoadFailure();
        if (intro() || (!this.currentDeck && !failed)) return;
        arrival.destroy();
        if (failed) return this.commanderEntry.release();
        // A dropdown left open over the drawer does not come back: step off its entry, and
        // the popstate opens the drawer.
        if (history.state.dropdown !== undefined) return history.back();
        queueMicrotask(() => this.zone.run(() => this.restoreCommander()));
      });
    }
    afterRender(() => {
      this.closeMoreOnTurn();
      this.movedFocus.forEach((group) => group.restore());
    });
  }

  ngOnInit(): void {
    this.zone.runOutsideAngular(() =>
      document.addEventListener('mousemove', this.onDocMouseMove, { passive: true }),
    );
    this.loadTagHistory();
    this.deckId = this.route.snapshot.paramMap.get('id')!;
    this.deckIdSignal.set(this.deckId);
    this.notice.restored.pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.currentDeck?.id === this.deckId) this.reread();
    });
    // A saved copy is read-only until a real read, as a binder is (MtgEngine#1110).
    this.actions
      .pipe(ofType(DeckActions.loadDeckSuccess), takeUntil(this.destroy$))
      .subscribe(({ deck }) => {
        if (deck.id !== this.deckId) return;
        this.rereading.set(false);
        this.rereadFailed.set(false);
        if (this.notice.cutOff()) return this.notice.hold();
        this.notice.release();
        // Newer notes a saved copy already brought change nothing in the store, so the
        // select below says nothing: they are taken from the read itself.
        if (!this.notesSaving) this.takeNotes(deck.notes ?? '');
        const left = this.leftUnsaved;
        this.leftUnsaved = false;
        // Changed elsewhere meanwhile: the conflict line asks first.
        if (left && !this.notesConflict) this.saveNotes();
      });
    // A refused notes save: newer notes that came while it waited are still to be read.
    this.actions
      .pipe(ofType(DeckActions.updateDeckMetaFailure), takeUntil(this.destroy$))
      .subscribe(() => this.store.dispatch(DeckActions.refreshDeck({ id: this.deckId })));
    this.actions
      .pipe(ofType(DeckActions.loadDeckFailure), takeUntil(this.destroy$))
      .subscribe(({ id }) => {
        if (id !== this.deckId) return;
        this.rereading.set(false);
        this.rereadFailed.set(true);
      });
    // Not while a save of the notes is out: a rollback is not a change made elsewhere.
    this.store
      .select((state: AppState) => {
        const decks = state.deck as DeckState | undefined;
        const deck = decks?.activeDeck;
        const saving = decks?.pendingMeta?.some(
          ({ edit }) => edit.id === this.deckId && edit.notes !== undefined,
        );
        this.notesSaving = !!saving;
        return deck?.id === this.deckId && !saving ? (deck.notes ?? '') : null;
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe((notes) => {
        if (notes !== null) this.takeNotes(notes);
      });
    // The filters and the search of this deck, as they were before a reload (#1081).
    const owner = this.publicationDrafts.owner();
    let unjudgedSet = restoreFilters(owner, 'deck', this.deckId, this.filters);
    this.store.dispatch(DeckActions.loadDeck({ id: this.deckId }));

    this.store
      .select(selectForumPublishing)
      .pipe(takeUntil(this.destroy$))
      .subscribe((publishing) => {
        const loading = publishing.includes(this.deckId);
        // The forum shares one error across actions. Read it only as this save finishes.
        if (this.publishLoading && !loading) {
          this.publishError = this.forumError() ?? '';
          if (!this.publishError) this.closePublishModal();
        }
        this.publishLoading = loading;
        this.cdr.markForCheck();
      });
    const savedZoom = readDeckSetting('deck-zoom');
    if (savedZoom) this.zoomLevel = Math.max(0.5, Math.min(2, parseFloat(savedZoom) || 1.0));

    // Which of these cards you actually have. One call for the whole page: the answer is
    // a set of ids, not per-card lookups, and it does not change while you edit a deck.
    this.notice.restored
      .pipe(
        startWith(null),
        // Ownership is decoration. A failed read keeps the last marks and the next
        // recovery can still refresh them.
        switchMap(() => this.collectionApi.getOwnedOracleIds().pipe(catchError(() => EMPTY))),
        takeUntil(this.destroy$),
      )
      .subscribe((ids) => {
        this.ownedOracleIds = new Set(ids);
        this.cdr.markForCheck();
      });

    // Swap mode keeps the search browser as the board; the search panel must be open
    // from the start or the restored layout would show an empty board area.
    this.swapMode = readDeckSetting('deck-swap-mode') === '1';
    if (this.swapMode) this.showSearchPanel = true;

    // The last choice for this deck, on this device. No choice recorded (an arrangement saved
    // before one was) still opens in Free arrange.
    const free = readDeckSetting(`deck-layout-free-${this.deckId}`);
    if (free === '1' || (free === null && readDeckSetting(`deck-free-${this.deckId}`))) {
      this.viewMode = 'free';
    }
    this.prefs
      .load()
      .pipe(take(1), takeUntil(this.destroy$))
      .subscribe((p) => this.applyPreferences(p));

    this.deck$.pipe(takeUntil(this.destroy$)).subscribe((deck) => {
      this.currentDeck = deck;
      // The new designation and its main-board row can arrive in either order.
      if (
        deck &&
        this.focusCommanderId &&
        this.commanderCard(deck)?.oracleId === this.focusCommanderId
      ) {
        this.focusCommanderId = null;
        afterNextRender(() => this.focusChosenCommander(), { injector: this.injector });
      }
      if (this.selectedCard && deck) {
        const updated = deck.cards.find((c) => c.id === this.selectedCard!.id);
        if (updated) {
          this.selectedCard = updated;
          this.cdr.markForCheck();
        } else {
          this.closeCard();
        }
      }
      // The sheet shows the card as the deck holds it now; its last copy gone, it closes.
      if (this.qtySheet && deck) {
        const id = this.qtySheet.card.id;
        const updated = deck.cards.find((c) => c.id === id);
        this.qtySheet = updated ? { ...this.qtySheet, card: updated } : null;
        this.cdr.markForCheck();
      }
    });

    // A loading placeholder or the previous deck must never shrink a saved layout.
    this.store
      .select((state) => (selectDeckLoading(state) ? null : selectActiveDeck(state)))
      .pipe(takeUntil(this.destroy$))
      .subscribe((deck) => {
        if (deck?.id !== this.deckId) return;
        if (unjudgedSet) this.dropGoneSet(deck);
        unjudgedSet = false;
        for (const card of deck.cards) this.knownCardIds.add(card.id);
        if (this.viewMode !== 'free' || this.deletingSelection) return;
        if (this.freeColumns.length) this.syncFreeColumns(deck);
        else this.enterFreeMode(deck);
        this.pruneSelection(deck);
        this.cdr.markForCheck();
      });
  }

  /** A kept set that no card of the deck is from any more goes quietly (#1081). */
  private dropGoneSet(deck: DeckDetailDto): void {
    const { set } = this.filters;
    if (!set || deck.cards.some((c) => !c.cardDetails)) return;
    if (deck.cards.some((c) => c.cardDetails!.setCode?.toLowerCase() === set)) return;
    this.filters.selectSet(null);
    keepFilters(this.publicationDrafts.owner(), 'deck', this.deckId, this.filters);
  }

  ngOnDestroy(): void {
    this.notice.release();
    this.boardTouches?.abort();
    document.removeEventListener('mousemove', this.onDocMouseMove);
    this.activeDragCleanup?.();
    this.activeDragCleanup = null;
    this.destroyed = true;
    this.destroy$.next();
    this.destroy$.complete();
    this.panelWidth.reset();
    this.stopEdgeScroll();
    this.cardProbeSize?.disconnect();
    if (this.boardBumpTimer) clearTimeout(this.boardBumpTimer);
    if (this.commanderBumpTimer) clearTimeout(this.commanderBumpTimer);
    this.publishWindow.deckId = null;
  }

  goBack(): void {
    this.checkUnsaved(() => this.router.navigate(['/deck']));
  }

  openPublishModal(): void {
    this.publishError = '';
    this.showPublishModal = true;
    this.publishWindow.deckId = this.deckId;
    this.publicationText =
      this.publicationDrafts.read(
        'publish',
        this.deckId,
        (value): value is string => typeof value === 'string' && value.length <= 20000,
      ) ?? '';
  }

  closePublishModal(): void {
    this.showPublishModal = false;
    this.publishWindow.deckId = null;
  }

  /** The export dialog's formats and fetch for the open deck; built once on open, not on every check. */
  exportDeck: {
    options: ExportOption[];
    fetch: (format: string) => Observable<HttpResponse<Blob>>;
  } | null = null;

  openExport(deck: DeckDetailDto): void {
    this.exportDeck = {
      options: deckExportOptions(this.boardCount(deck, 'maybe')),
      fetch: (format) => this.deckApi.exportDeck(deck.id, format as DeckExportFormat),
    };
    // mutation-gate equivalent `;`: the only caller is the Export button's template click, which already marks the view dirty
    this.cdr.markForCheck();
  }

  closeExport(): void {
    this.exportDeck = null;
    this.cdr.markForCheck();
  }

  submitPublish(): void {
    if (this.publishLoading || !this.currentDeck) return;
    this.publishError = '';
    this.store.dispatch(
      ForumActions.publishDeck({
        deckId: this.currentDeck.id,
        description: this.publishDescription.trim() || null,
      }),
    );
  }

  // ---- Sort & filter ----------------------------------------

  setSortMode(mode: CardGroupMode, deck?: DeckDetailDto): void {
    if (this.viewMode === 'free' && deck && mode !== this.sortMode) {
      this.pendingSortMode = mode;
      this.pendingSortDeck = deck;
      this.showSortResetModal = true;
      this.cdr.markForCheck();
      return;
    }
    // Dragged orders are kept by group and each grouping names its own groups, so another
    // grouping leaves them where they are.
    this.sortMode = mode;
    this.prefs.save({ deckGroup: mode });
    this.cdr.markForCheck();
  }

  confirmSortReset(): void {
    if (this.pendingSortDeck) {
      this.sortMode = this.pendingSortMode ?? 'cmc';
      if (this.pendingSortMode) this.prefs.save({ deckGroup: this.pendingSortMode });
      this.rebuildFreeColumns(this.pendingSortDeck);
      this.freeLayoutDirty = true;
    }
    this.pendingSortMode = null;
    this.pendingSortDeck = null;
    this.showSortResetModal = false;
    this.cdr.markForCheck();
    this.keepFocusAfterLayoutDialog();
  }

  cancelSortReset(): void {
    this.pendingSortMode = null;
    this.pendingSortDeck = null;
    this.showSortResetModal = false;
    this.cdr.markForCheck();
    this.keepFocusAfterLayoutDialog();
  }

  /** `dir` is the group arrangement of the visual view: rows (Grid) or columns (Stacks). */
  setViewMode(mode: ViewMode, deck?: DeckDetailDto, dir?: 'h' | 'v'): void {
    if (mode === 'free' && this.viewMode === 'free') return;
    const doSwitch = () => {
      // The dragged orders stay: they are kept by group, whatever the layout draws them as.
      this.rememberOnDevice(`deck-layout-free-${this.deckId}`, mode === 'free' ? '1' : '0');
      // Text is a property of the rows, not of the page: it does not follow a layout change.
      if (this.viewMode !== mode) this.textStyle = false;
      this.viewMode = mode;
      if (dir) this.groupDir = dir;
      if (mode === 'free' && deck) this.enterFreeMode(deck);
      // Free arrange is this deck's choice on this device, so the account keeps the other one.
      else if (mode !== 'free') {
        const layout = this.layout as Exclude<DeckLayout, 'free'>;
        this.prefs.save({ deckLayout: layout, deckDisplay: this.displayChoice });
      }
      this.cdr.markForCheck();
    };
    if (this.viewMode === 'free' && mode !== 'free') {
      this.checkUnsaved(doSwitch);
    } else {
      doSwitch();
    }
  }

  setTextStyle(val: boolean): void {
    this.textStyle = val;
    this.prefs.save({ deckDisplay: this.displayChoice });
    this.cdr.markForCheck();
  }

  private checkUnsaved(proceed: () => void): void {
    if (this.viewMode === 'free' && this.freeLayoutDirty) {
      this.pendingNavigation = proceed;
      this.showUnsavedLayoutModal = true;
      this.cdr.markForCheck();
    } else {
      proceed();
    }
  }

  unsavedSave(): void {
    if (!this.saveFreeLayout()) return;
    this.freeLayoutDirty = false;
    this.layoutSaved = true;
    this.showUnsavedLayoutModal = false;
    const nav = this.pendingNavigation;
    this.pendingNavigation = null;
    this.cdr.markForCheck();
    nav?.();
    this.keepFocusAfterLayoutDialog();
  }

  unsavedDiscard(): void {
    this.freeLayoutDirty = false;
    this.showUnsavedLayoutModal = false;
    const nav = this.pendingNavigation;
    this.pendingNavigation = null;
    this.cdr.markForCheck();
    nav?.();
    this.keepFocusAfterLayoutDialog();
  }

  unsavedCancel(): void {
    this.showUnsavedLayoutModal = false;
    this.pendingNavigation = null;
    this.cdr.markForCheck();
    this.keepFocusAfterLayoutDialog();
  }

  /**
   * Where focus goes once a layout dialog has closed with its opener still in the page. The dialog
   * hands it back to the control that opened it, but that control sits in the View panel, which
   * has closed by then, so focus fell to the page body (MtgEngine#734). The View button takes it
   * instead, as when Build closes.
   */
  private keepFocusAfterLayoutDialog(): void {
    afterNextRender(
      () => {
        const active = this.host.nativeElement.ownerDocument.activeElement as HTMLElement | null;
        if (active && active !== active.ownerDocument.body && active.getClientRects().length)
          return;
        this.focusViewButton();
      },
      { injector: this.injector },
    );
  }

  private focusViewButton(): void {
    this.host.nativeElement
      .querySelector<HTMLElement>('app-collection-view .view-trigger')
      ?.focus({ preventScroll: true });
  }

  setStackDensity(density: 'full' | 'half' | 'name'): void {
    this.stackDensity = density;
    this.textStyle = false;
    this.prefs.save({ deckDisplay: this.displayChoice });
    this.cdr.markForCheck();
  }

  /** What the Show group has chosen, as the account keeps it. */
  private get displayChoice(): NonNullable<UserPreferences['deckDisplay']> {
    if (this.textStyle) return 'text';
    return this.viewMode === 'list' ? 'thumbnail' : this.stackDensity;
  }

  setZoom(value: number): void {
    const zoom = Math.max(0.5, Math.min(2, value));
    if (zoom === this.zoomLevel) return;
    this.zoomLevel = zoom;
    this.rememberOnDevice('deck-zoom', String(zoom));
    this.prefs.save({ deckZoom: zoom });
    this.cdr.markForCheck();
  }

  private rememberOnDevice(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Remembering the choice is optional when storage is blocked or full.
    }
  }

  // ---- The View panel (MtgEngine#847) ----------------------

  showPrices = readDeckSetting('deck-show-prices') === 'true';

  setShowPrices(show: boolean): void {
    this.showPrices = show;
    this.rememberOnDevice('deck-show-prices', String(show));
    this.cdr.markForCheck();
  }

  readonly deckLayouts = DECK_LAYOUTS;
  readonly deckSorts = DECK_SORTS;
  /** The order of the cards inside each group. */
  deckSort: DeckSort = 'cmc';
  sortDir: SortDir = 'asc';
  /** The sort change waiting for the reader to give up the order they dragged, or null. */
  pendingReorder: (() => void) | null = null;

  get layout(): DeckLayout {
    if (this.viewMode !== 'visual') return this.viewMode;
    return this.groupDir === 'v' ? 'grid' : 'stacks';
  }

  setLayout(layout: DeckLayout, deck: DeckDetailDto): void {
    if (layout === 'list' || layout === 'free') this.setViewMode(layout, deck);
    else this.setViewMode('visual', deck, layout === 'grid' ? 'v' : 'h');
  }

  setDeckSort(sort: DeckSort): void {
    if (sort === this.deckSort) return;
    this.replaceDragOrder(() => {
      this.deckSort = sort;
      this.prefs.save({ deckSort: sort });
    });
  }

  reverseSort(): void {
    this.replaceDragOrder(() => {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
      this.prefs.save({ deckSortDir: this.sortDir });
    });
  }

  /** A dragged order outranks the sort, so a new sort asks before it replaces one. */
  private replaceDragOrder(apply: () => void): void {
    if (this.listOrders.size || this.stackOrders.size) this.pendingReorder = apply;
    else apply();
    this.cdr.markForCheck();
  }

  confirmReorder(): void {
    this.listOrders.clear();
    this.stackOrders.clear();
    this.displayedStackOrders.clear();
    this.pendingReorder?.();
    this.cancelReorder();
  }

  cancelReorder(): void {
    this.pendingReorder = null;
    this.cdr.markForCheck();
    this.keepFocusAfterLayoutDialog();
  }

  /** The view only: the filters, Build and a saved arrangement stay as they are. */
  resetView(deck: DeckDetailDto): void {
    this.checkUnsaved(() =>
      this.replaceDragOrder(() => {
        this.sortMode = 'cmc';
        this.deckSort = 'cmc';
        this.sortDir = 'asc';
        this.setViewMode('visual', deck, this.isPhone ? 'v' : 'h');
        this.textStyle = false;
        this.stackDensity = 'half';
        this.setShowPrices(false);
        this.setZoom(1);
        this.prefs.save({
          deckGroup: 'cmc',
          deckSort: 'cmc',
          deckSortDir: 'asc',
          deckDisplay: 'half',
        });
      }),
    );
  }

  /** The account's choices, over what this device remembers. A Free arrange deck stays in it. */
  private applyPreferences(p: UserPreferences): void {
    const free = this.viewMode === 'free';
    if (!free) {
      const layout = p.deckLayout ?? 'visual';
      this.viewMode = layout === 'list' ? 'list' : 'visual';
      if (layout === 'grid') this.groupDir = 'v';
      if (layout === 'stacks') this.groupDir = 'h';
    }
    const group = p.deckGroup as CardGroupMode | undefined;
    // Free arrange has no "name" columns.
    if (group && !(free && group === 'name')) this.sortMode = group;
    this.deckSort = p.deckSort ?? this.deckSort;
    this.sortDir = p.deckSortDir ?? this.sortDir;
    const shown = p.deckDisplay;
    if (shown === 'full' || shown === 'half' || shown === 'name') this.stackDensity = shown;
    this.textStyle = shown === 'text';
    this.zoomLevel = p.deckZoom ?? this.zoomLevel;
    if (p.deckSwapMode !== undefined && p.deckSwapMode !== this.swapMode) {
      this.swapMode = p.deckSwapMode;
      this.showSearchPanel = p.deckSwapMode;
    }
    this.cdr.markForCheck();
  }

  // ---- Free mode layout ------------------------------------

  private rebuildFreeColumns(deck: DeckDetailDto): void {
    this.selectedCardSlots.clear();
    const cards = deck.cards.filter((card) => !DeckCommanders.isSelected(deck, card));
    const groups = deckSections(this.gridFilter.sections(cards, this.sortMode));
    this.freeColumns = groups.map((g) => ({
      id: randomUuid(),
      label: g.label,
      cardIds: g.cards.flatMap((c) => Array(this.cardCount(c)).fill(c.id)),
    }));
    // A multi-type card can appear in multiple sections. Keep only its actual copies.
    this.syncFreeColumns(deck);
  }

  private enterFreeMode(deck: DeckDetailDto): void {
    if (this.sortMode === 'name') this.sortMode = 'cmc';
    const saved = readDeckSetting(`deck-free-${this.deckId}`);
    if (saved) {
      try {
        // localStorage survives app versions and manual edits — well-formed JSON of
        // the wrong shape must rebuild, not flow into freeColumns and NRE later.
        const parsed: unknown = JSON.parse(saved);
        if (isFreeColumns(parsed) && parsed.length) {
          this.freeColumns = parsed;
          this.freeLayoutDirty = false;
          this.syncFreeColumns(deck);
          return;
        }
      } catch {
        /* fall through */
      }
    }
    this.rebuildFreeColumns(deck);
    this.freeLayoutDirty = false;
  }

  // Preserve unknown ids from older saves, but retire cards seen and then removed in any view.
  private readonly knownCardIds = new Set<string>();
  private deletingSelection = false;

  private syncFreeColumns(deck: DeckDetailDto): void {
    if (deck.id !== this.deckId || this.deckLoading()) return;
    const remaining = new Map<string, number>();
    for (const id of this.knownCardIds) remaining.set(id, 0);
    for (const card of deck.cards) {
      if (DeckCommanders.isSelected(deck, card)) remaining.delete(card.id);
      else remaining.set(card.id, this.cardCount(card));
    }
    for (const col of this.freeColumns) {
      const surplus: number[] = [];
      col.cardIds.forEach((id, index) => {
        const count = remaining.get(id);
        if (count === undefined) return;
        if (count === 0) surplus.push(index);
        else remaining.set(id, count - 1);
      });
      for (const index of surplus.reverse()) {
        this.removeFreeSlot(col, index);
        this.freeLayoutDirty = true;
      }
    }

    const extra: string[] = [];
    for (const [id, count] of remaining) {
      for (let i = 0; i < count; i++) extra.push(id);
    }

    if (extra.length) {
      if (!this.freeColumns.length) this.addFreeColumn();
      const targetIdx = Math.max(
        0,
        this.freeColumns.findIndex((c) => c.id === this.selectedFreeColId),
      );
      this.freeColumns = this.freeColumns.map((col, i) =>
        i === targetIdx ? { ...col, cardIds: [...col.cardIds, ...extra] } : col,
      );
      this.freeLayoutDirty = true;
    }
  }

  saveFreeLayout(): boolean {
    try {
      localStorage.setItem(`deck-free-${this.deckId}`, JSON.stringify(this.freeColumns));
      return true;
    } catch {
      this.freeLayoutDirty = true;
      this.toast.error('Could not save layout. Allow site storage or free up space and try again.');
      this.cdr.markForCheck();
      return false;
    }
  }

  saveLayoutExplicit(): void {
    if (!this.saveFreeLayout()) return;
    this.freeLayoutDirty = false;
    this.layoutSaved = true;
    this.cdr.markForCheck();
  }

  resetFreeLayout(deck: DeckDetailDto): void {
    this.pendingSortDeck = deck;
    this.showSortResetModal = true;
    this.cdr.markForCheck();
  }

  private readonly columnMemo = new WeakMap<
    string[],
    {
      cards: CollectionCardDto[];
      hidden: string;
      slots: { card: CollectionCardDto; index: number; key: string; trackId: string }[];
    }
  >();

  /** Filter the tiles, never the saved column. A copy keeps its key even across gaps. */
  getCardsForColumn(col: FreeColumn, deck: DeckDetailDto) {
    return this.columnContents(col, deck).slots;
  }

  private readonly columnPriceMemo = new WeakMap<object, GroupPrice>();

  columnPrice(col: FreeColumn, deck: DeckDetailDto): GroupPrice {
    const slots = this.getCardsForColumn(col, deck);
    let price = this.columnPriceMemo.get(slots);
    if (price === undefined) {
      const copies = slots.map((slot) => slotCopy(slot.card, Number(slot.trackId.split('/')[1])));
      this.columnPriceMemo.set(slots, (price = groupPrice(copies)));
    }
    return price;
  }

  protected columnContents(col: FreeColumn, deck: DeckDetailDto) {
    const cards = this.filteredCards(deck);
    const cached = this.columnMemo.get(col.cardIds);
    if (cached?.cards === cards) return cached;
    const byId = new Map(deck.cards.map((card) => [card.id, card]));
    const visible = new Set(cards.map((card) => card.id));
    const copies = new Map<string, number>();
    let hidden = 0;
    const slots = col.cardIds.flatMap((id, index) => {
      const card = byId.get(id);
      if (!card || DeckCommanders.isSelected(deck, card)) return [];
      if (!visible.has(id)) {
        hidden++;
        return [];
      }
      const ordinal = copies.get(id) ?? 0;
      copies.set(id, ordinal + 1);
      return [{ card, index, key: col.id + '/' + index, trackId: id + '/' + ordinal }];
    });
    const result = {
      cards,
      slots,
      hidden: hidden
        ? formatCount(hidden) +
          (hidden === 1 ? ' card' : ' cards') +
          ' hidden by the filter or on another board'
        : '',
    };
    this.columnMemo.set(col.cardIds, result);
    return result;
  }

  protected trackColumn(_index: number, col: FreeColumn): string {
    return col.id;
  }

  protected trackCopy(_index: number, slot: { trackId: string }): string {
    return slot.trackId;
  }

  private pruneSelection(deck: DeckDetailDto): void {
    if (!this.selectedCardSlots.size) return;
    const visible = new Set(this.filteredCards(deck).map((card) => card.id));
    for (const [key, id] of this.selectedCardSlots) {
      if (!visible.has(id)) this.selectedCardSlots.delete(key);
    }
  }

  selectFreeCol(colId: string): void {
    if (this.suppressTileClick) return;
    this.dragSelectedColIds = new Set();
    this.selectedCardSlots = new Map();
    this.selectedFreeColId = this.selectedFreeColId === colId ? null : colId;
    this.cdr.markForCheck();
  }

  clearFreeColSelection(): void {
    if (this.dragSelectJustEnded) {
      this.dragSelectJustEnded = false;
      return;
    }
    if (
      this.selectedFreeColId ||
      this.dragSelectedColIds.size > 0 ||
      this.selectedCardSlots.size > 0
    ) {
      this.selectedFreeColId = null;
      this.dragSelectedColIds = new Set();
      this.selectedCardSlots = new Map();
      this.cdr.markForCheck();
    }
  }

  onGroupsListMouseDown(event: MouseEvent): void {
    this.dragSelectJustEnded = false;
    if ((event.target as Element).closest('.free-card, .free-col-header')) return;
    const listEl = event.currentTarget as HTMLElement;
    const rect = listEl.getBoundingClientRect();
    this.dragSelectMode = this.isInHeaderZone(listEl, event.clientY) ? 'column' : 'card';
    this.dragSelectOrigin = {
      x: event.clientX - rect.left + listEl.scrollLeft,
      y: event.clientY - rect.top + listEl.scrollTop,
    };
    this.dragSelectListEl = listEl;
    this.dragSelectBox = null;
    this.isDragSelecting = false;
    event.preventDefault();
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeyDown(event: KeyboardEvent): void {
    const tag = (event.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (this.swapMode || this.viewMode !== 'free') return;
    if (event.key !== 'Escape' && event.key !== 'Delete' && event.key !== 'Backspace') return;
    // Confirmations render under body, and the Add Cards preview is a non-modal dialog.
    const doc = this.host.nativeElement.ownerDocument;
    // The Filters and View panels stay in the page while they are shut.
    if (
      doc.querySelector(
        '[role="dialog"]:not([hidden], [popover]), [role="dialog"]:popover-open, [role="alertdialog"]',
      )
    )
      return;
    if (event.key === 'Escape') {
      // A drawer that closed on this Escape used it (onDrawerKeydown).
      if (!event.defaultPrevented) this.clearFreeColSelection();
      return;
    }
    if (this.selectedCardSlots.size === 0) return;
    event.preventDefault();
    this.deleteSelectedCards();
  }

  private deleteSelectedCards(): void {
    this.deck$.pipe(take(1)).subscribe((deck) => {
      if (!deck) return;
      this.pruneSelection(deck);
      if (!this.selectedCardSlots.size) return;
      const removals = new Map<string, number>(); // cardId → copies to remove
      const splices: Array<{ col: FreeColumn; idx: number }> = [];
      for (const [slotKey, cardId] of this.selectedCardSlots) {
        const slashIdx = slotKey.lastIndexOf('/');
        const colId = slotKey.slice(0, slashIdx);
        const index = parseInt(slotKey.slice(slashIdx + 1), 10);
        const col = this.freeColumns.find((c) => c.id === colId);
        if (col?.cardIds[index] !== cardId) continue;
        splices.push({ col, idx: index });
        removals.set(cardId, (removals.get(cardId) ?? 0) + 1);
      }
      splices.sort((a, b) => b.idx - a.idx);
      for (const { col, idx } of splices) this.removeFreeSlot(col, idx);
      const actions = [];
      for (const [cardId, count] of removals) {
        const card = deck.cards.find((c) => c.id === cardId);
        if (!card) continue;
        if (this.cardCount(card) - count <= 0) {
          actions.push(
            DeckActions.removeCard({
              deckId: this.deckId,
              cardId,
              name: card.cardDetails?.name,
            }),
          );
        } else {
          const newQty = Math.max(0, card.quantity - count);
          const newFoil = Math.max(0, card.quantityFoil - Math.max(0, count - card.quantity));
          const newEtched = Math.max(
            0,
            (card.quantityEtched ?? 0) - Math.max(0, count - card.quantity - card.quantityFoil),
          );
          actions.push(
            DeckActions.updateCard({
              deckId: this.deckId,
              cardId,
              request: {
                quantity: newQty,
                quantityFoil: newFoil,
                ...(card.quantityEtched ? { quantityEtched: newEtched } : {}),
              },
            }),
          );
        }
      }
      this.selectedCardSlots = new Map();
      // Every selected slot is already gone. Intermediate optimistic counts would put
      // copies back into the first column while their own actions are still pending.
      this.deletingSelection = true;
      try {
        for (const action of actions) this.store.dispatch(action);
      } finally {
        this.deletingSelection = false;
      }
      if (this.currentDeck && this.currentDeck !== deck) this.syncFreeColumns(this.currentDeck);
      this.freeLayoutDirty = true;
      this.cdr.markForCheck();
    });
  }

  /**
   * The single document mousemove listener, attached OUTSIDE the Angular zone in
   * ngOnInit. A zone-bound mousemove ran full change detection per pointer event
   * for the lifetime of the page; now the zone is entered only while a drag-select
   * is actually in progress, and edge auto-scroll (pure DOM scrolling) never
   * enters it at all.
   */
  private readonly onDocMouseMove = (event: MouseEvent): void => {
    // Drag-select is the ONLY thing this listener drives. Edge auto-scroll during a
    // card/column pointer-drag is handled by those drag move-handlers directly. A bare
    // hover must never scroll the board — an earlier version scrolled on any pointer
    // move in visual/free view, sliding cards out from under the cursor.
    if (!this.dragSelectListEl) return;
    this.zone.run(() => this.handleDragSelectMove(event));
  };

  private handleDragSelectMove(event: MouseEvent): void {
    if (!this.dragSelectListEl) return;
    const el = this.dragSelectListEl;
    const r = el.getBoundingClientRect();
    const cx = event.clientX - r.left + el.scrollLeft;
    const cy = event.clientY - r.top + el.scrollTop;
    const { x: ox, y: oy } = this.dragSelectOrigin;
    const newBox = {
      x: Math.min(ox, cx),
      y: Math.min(oy, cy),
      w: Math.abs(cx - ox),
      h: Math.abs(cy - oy),
    };
    if (!this.isDragSelecting && (newBox.w > 4 || newBox.h > 4)) {
      this.isDragSelecting = true;
      if (this.dragSelectMode === 'column') {
        this.selectedFreeColId = null;
        this.dragSelectedColIds = new Set();
      }
      this.selectedCardSlots = new Map();
    }
    if (!this.isDragSelecting) return;
    this.dragSelectBox = newBox;
    this.updateDragSelection();
    this.updateEdgeScroll(event, el, () => this.handleDragSelectMove(event));
    this.cdr.markForCheck();
  }

  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    if (!this.dragSelectListEl) return;
    if (
      this.isDragSelecting &&
      (this.dragSelectedColIds.size > 0 || this.selectedCardSlots.size > 0)
    ) {
      this.dragSelectJustEnded = true;
    }
    this.isDragSelecting = false;
    this.dragSelectBox = null;
    this.dragSelectListEl = null;
    this.stopEdgeScroll();
    this.cdr.markForCheck();
  }

  private isInHeaderZone(listEl: HTMLElement, clientY: number): boolean {
    const headers = listEl.querySelectorAll<HTMLElement>('.free-col-header');
    for (const h of Array.from(headers)) {
      const r = h.getBoundingClientRect();
      if (clientY >= r.top - 4 && clientY <= r.bottom + 4) return true;
    }
    return false;
  }

  private updateDragSelection(): void {
    if (this.dragSelectMode === 'column') this.updateDragSelectedCols();
    else this.updateDragSelectedCards();
  }

  private updateDragSelectedCols(): void {
    if (!this.dragSelectBox || !this.dragSelectListEl) {
      this.dragSelectedColIds = new Set();
      return;
    }
    const box = this.dragSelectBox;
    const el = this.dragSelectListEl;
    const elRect = el.getBoundingClientRect();
    const newIds = new Set<string>();
    el.querySelectorAll<HTMLElement>('[data-col-id]').forEach((colEl) => {
      const r = colEl.getBoundingClientRect();
      const left = r.left - elRect.left + el.scrollLeft;
      const top = r.top - elRect.top + el.scrollTop;
      const right = left + r.width;
      const bottom = top + r.height;
      if (left < box.x + box.w && right > box.x && top < box.y + box.h && bottom > box.y) {
        const id = colEl.getAttribute('data-col-id');
        if (id) newIds.add(id);
      }
    });
    this.dragSelectedColIds = newIds;
  }

  private updateDragSelectedCards(): void {
    if (!this.dragSelectBox || !this.dragSelectListEl) {
      this.selectedCardSlots = new Map();
      return;
    }
    const box = this.dragSelectBox;
    const el = this.dragSelectListEl;
    const elRect = el.getBoundingClientRect();
    const newSlots = new Map<string, string>();
    el.querySelectorAll<HTMLElement>('[data-slot-key]').forEach((cardEl) => {
      const r = cardEl.getBoundingClientRect();
      const left = r.left - elRect.left + el.scrollLeft;
      const top = r.top - elRect.top + el.scrollTop;
      const right = left + r.width;
      const bottom = top + r.height;
      if (left < box.x + box.w && right > box.x && top < box.y + box.h && bottom > box.y) {
        const slot = cardEl.getAttribute('data-slot-key');
        const cardId = cardEl.getAttribute('data-card-id');
        if (slot && cardId) newSlots.set(slot, cardId);
      }
    });
    this.selectedCardSlots = newSlots;
  }

  addFreeColumn(): void {
    this.freeColumns = [
      ...this.freeColumns,
      {
        id: randomUuid(),
        label: 'New Column',
        cardIds: [],
      },
    ];
    this.freeLayoutDirty = true;
    this.cdr.markForCheck();
  }

  protected pendingRemoval: { id: string; message: string } | null = null;

  protected cancelColumnRemoval(): void {
    this.pendingRemoval = null;
    this.cdr.markForCheck();
    this.keepFocusAfterLayoutDialog();
  }

  removeColumn(colId: string, confirmed = false): void {
    if (this.freeColumns.length <= 1) return;
    const col = this.freeColumns.find((c) => c.id === colId);
    if (!col) return;
    const hidden = this.currentDeck && this.columnContents(col, this.currentDeck).hidden;
    if (hidden && !confirmed) {
      this.pendingRemoval = {
        id: colId,
        message: 'Move all cards to the first column, including ' + hidden + '?',
      };
      this.cdr.markForCheck();
      return;
    }
    this.pendingRemoval = null;
    this.selectedCardSlots.clear();
    this.dragSelectedColIds.clear();
    this.selectedFreeColId = null;
    const remaining = this.freeColumns.filter((c) => c.id !== colId);
    remaining[0] = { ...remaining[0], cardIds: [...remaining[0].cardIds, ...col.cardIds] };
    const next = remaining[Math.min(this.freeColumns.indexOf(col), remaining.length - 1)];
    this.freeColumns = remaining;
    this.freeLayoutDirty = true;
    this.revealColumn(next.id);
  }

  onColResizeStart(colId: string, event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const colEl = document.querySelector<HTMLElement>(`[data-col-id="${colId}"]`);
    if (!colEl) return;
    const startX = event.clientX;
    const startWidth = colEl.offsetWidth;
    this.resizingColId = colId;
    document.body.style.setProperty('cursor', 'col-resize', 'important');
    this.cdr.markForCheck();
    const onMove = (e: PointerEvent) => {
      const newWidth = Math.max(120, startWidth + (e.clientX - startX));
      this.freeColumns = this.freeColumns.map((c) =>
        c.id === colId ? { ...c, width: newWidth } : c,
      );
      this.freeLayoutDirty = true;
      this.cdr.markForCheck();
    };
    const onUp = () => {
      this.activeDragCleanup = null;
      this.resizingColId = null;
      document.body.style.removeProperty('cursor');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      this.cdr.markForCheck();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    this.activeDragCleanup = onUp;
  }

  resetColWidth(colId: string): void {
    this.freeColumns = this.freeColumns.map((c) =>
      c.id === colId ? { ...c, width: undefined } : c,
    );
    this.freeLayoutDirty = true;
    this.cdr.markForCheck();
  }

  startEditColumnLabel(col: FreeColumn): void {
    this.editingColumnId = col.id;
    this.columnLabelDraft = col.label;
    // Drawn now, so the field can be focused: `autofocus` is not honoured on a field added late.
    this.cdr.detectChanges();
    const field = this.host.nativeElement.querySelector<HTMLInputElement>('.col-label-input');
    // The model reaches the field a turn later, so it is filled here to be selected.
    if (!field) return;
    field.value = col.label;
    field.focus({ preventScroll: true });
    field.select();
  }

  protected columnMessage = '';
  protected columnMenu: {
    anchor: HTMLButtonElement;
    column: FreeColumn;
    items: TileMenuItem[];
  } | null = null;

  protected toggleColumnMenu(anchor: HTMLButtonElement, index: number): void {
    const last = this.freeColumns.length - 1;
    const items: TileMenuItem[] = [
      { id: 'rename', label: 'Rename', icon: 'bi-pencil', offlineOk: true },
      {
        id: 'left',
        label: 'Move left',
        icon: 'bi-arrow-left',
        plain: index === 0,
        offlineOk: true,
      },
      {
        id: 'right',
        label: 'Move right',
        icon: 'bi-arrow-right',
        plain: index === last,
        offlineOk: true,
      },
    ];
    if (last > 0)
      items.push({
        id: 'remove',
        label: 'Remove column',
        icon: 'bi-trash',
        danger: true,
        offlineOk: true,
      });
    this.columnMenu =
      this.columnMenu?.anchor === anchor
        ? null
        : { anchor, column: this.freeColumns[index], items };
    this.cdr.markForCheck();
  }

  protected pickColumnAction(column: FreeColumn, action: string): void {
    this.columnMenu = null;
    if (action === 'rename') return this.startEditColumnLabel(column);
    if (action === 'remove') return this.removeColumn(column.id);
    // By id: a deck update while the menu is open can replace the column's object.
    const from = this.freeColumns.findIndex((c) => c.id === column.id);
    const to = from + (action === 'left' ? -1 : 1);
    this.moveColumn(from, to);
    this.columnMessage =
      column.label + ' moved to column ' + (to + 1) + ' of ' + this.freeColumns.length + '.';
    // Move the DOM node before focusing it. Reparenting a focused node blurs it.
    this.cdr.detectChanges();
    this.revealColumn(column.id);
  }

  /** Only pan the board. A drawer can cover the right side of its scrollport. */
  private revealColumn(id: string): void {
    afterNextRender(
      () => {
        const button = this.columnOptions(id);
        const board = button?.closest<HTMLElement>('.groups-list');
        const col = button?.closest<HTMLElement>('.free-col');
        if (!button || !col || !board) return;
        button.focus({ preventScroll: true });
        const area = board.getBoundingClientRect();
        const edge = this.boardEdge(board, area.left + board.clientWidth);
        const box = col.getBoundingClientRect();
        if (box.right > edge || box.width > edge - area.left) board.scrollLeft += box.right - edge;
        else if (box.left < area.left) board.scrollLeft += box.left - area.left;
      },
      { injector: this.injector },
    );
    this.cdr.markForCheck();
  }

  private columnOptions(id: string): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>(
      `.free-col[data-col-id="${CSS.escape(id)}"] .col-options`,
    );
  }

  /** After Enter or Escape the field goes, so focus goes back to that column's options. */
  focusColumnOptions(colId: string): void {
    this.cdr.detectChanges();
    this.columnOptions(colId)?.focus({ preventScroll: true });
  }

  protected onColumnLabelEnter(colId: string, event: Event): void {
    event.preventDefault();
    // Held on the menu's Rename, the repeats arrive here and would shut the field at once.
    if ((event as KeyboardEvent).repeat) return;
    this.commitColumnLabel();
    this.focusColumnOptions(colId);
  }

  commitColumnLabel(): void {
    if (!this.editingColumnId) return;
    const label = this.columnLabelDraft.trim();
    if (label) {
      this.freeColumns = this.freeColumns.map((c) =>
        c.id === this.editingColumnId ? { ...c, label } : c,
      );
      this.freeLayoutDirty = true;
    }
    this.editingColumnId = null;
    this.cdr.markForCheck();
  }

  cancelColumnLabel(): void {
    this.editingColumnId = null;
    this.cdr.markForCheck();
  }

  // ---- Drag and drop ---------------------------------------

  private rafCheck(): void {
    if (this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      this.cdr.markForCheck();
    });
  }

  private animateGhostDrop(
    ghost: HTMLElement,
    x: number,
    y: number,
    grabOffsetX: number,
    grabOffsetY: number,
    done: () => void,
  ): void {
    if (motionReduced(document)) {
      done();
      return;
    }
    ghost.style.transition = 'transform 0.18s cubic-bezier(0.2,0,0.2,1), opacity 0.15s ease';
    ghost.style.transform = `translate3d(${x - grabOffsetX}px,${y - grabOffsetY}px,0) rotate(0deg) scale(0.8)`;
    ghost.style.opacity = '0';
    setTimeout(done, 180);
  }

  /**
   * Glides a drag ghost into its landing point and fades it on arrival, so a release
   * reads as the card settling into the gap instead of evaporating at the cursor. The
   * caller applies the reorder in `done`, which keeps the opened gap visible right up
   * until the card lands in it. Also used to spring the ghost back home on a cancelled
   * or targetless drop.
   */
  private glideGhostTo(ghost: HTMLElement, x: number, y: number, done: () => void): void {
    if (motionReduced(document)) {
      done();
      return;
    }
    ghost.style.transition =
      'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.16s ease 0.12s';
    ghost.style.transform = `translate3d(${x}px,${y}px,0) rotate(0deg) scale(1)`;
    ghost.style.opacity = '0';
    // Outlasts both the transform (220ms) and the delayed fade (120ms + 160ms).
    setTimeout(done, 290);
  }

  /** True when a stack card should slide down to open the insertion gap under a drag. */
  stackShifted(groupKey: string, i: number): boolean {
    if (this.groupDir === 'v') return false; // horizontal wrap uses the line indicator
    if (this.stackDragGroupKey !== groupKey || this.stackDragOverIdx == null) return false;
    if (this.stackDragFromIdx === i) return false;
    // Position among the non-dragged cards, which is what stackDragOverIdx indexes.
    const pos = this.stackDragFromIdx != null && i > this.stackDragFromIdx ? i - 1 : i;
    return pos >= this.stackDragOverIdx;
  }

  /** A narrow column keeps the number of "Mana value 1" with the word before it. */
  protected headingName(label: string): string {
    return label.replace(/ (?=\d+\+?$)/, '\u00a0');
  }

  /** A picked-up card is tilted; a name badge is level and never leaves the screen. */
  private moveGhost(ghost: HTMLElement, left: number, top: number): void {
    if (!ghost.classList.contains('is-badge')) {
      ghost.style.transform = `translate3d(${left}px,${top}px,0) rotate(2deg) scale(1.04)`;
      return;
    }
    const { clientWidth, clientHeight } = document.documentElement;
    const inside = (at: number, size: number, room: number) =>
      Math.max(8, Math.min(at, room - size - 8));
    const x = inside(left, ghost.offsetWidth, clientWidth);
    const y = inside(top, ghost.offsetHeight, clientHeight);
    ghost.style.transform = `translate3d(${x}px,${y}px,0)`;
  }

  private createDragGhost(
    cardEl: HTMLElement,
    startX: number,
    startY: number,
  ): { ghost: HTMLElement; grabOffsetX: number; grabOffsetY: number } {
    const artEl = cardEl.querySelector<HTMLElement>('.ct-art, .card-thumb');
    const ghost = document.createElement('div');
    ghost.style.position = 'fixed';
    ghost.style.left = '0';
    ghost.style.top = '0';
    ghost.classList.add('drag-ghost');
    ghost.style.pointerEvents = 'none';
    ghost.style.opacity = '0.92';

    let grabOffsetX: number;
    let grabOffsetY: number;

    if (artEl) {
      const r = artEl.getBoundingClientRect();
      grabOffsetX = startX - r.left;
      grabOffsetY = startY - r.top;
      ghost.style.width = `${r.width || 120}px`;
      ghost.style.height = `${r.height || 168}px`;
      const art = shownArt(artEl);
      ghost.style.backgroundImage = art ? `url("${art}")` : '';
      ghost.style.backgroundSize = 'cover';
      ghost.style.backgroundPosition = 'center';
      ghost.style.backgroundColor = PLAIN_CARD;
      ghost.style.borderRadius = '6px';
      ghost.style.boxShadow = '0 24px 48px rgba(0,0,0,0.6), 0 0 0 2px rgba(184,0,224,0.4)';
    } else {
      // Text-only row — show a compact name badge
      const label =
        cardEl.querySelector('.list-name, .free-col-label')?.textContent?.trim() ??
        cardEl.querySelector('.card-name span')?.textContent?.trim() ??
        '';
      const rowR = cardEl.getBoundingClientRect();
      grabOffsetX = startX - rowR.left;
      grabOffsetY = startY - rowR.top;
      ghost.classList.add('is-badge');
      ghost.textContent = label;
    }

    document.body.appendChild(ghost);
    if (!artEl) {
      // A row is wider than its badge: keep the badge under the pointer.
      grabOffsetX = Math.min(grabOffsetX, ghost.offsetWidth / 2);
      grabOffsetY = Math.min(grabOffsetY, ghost.offsetHeight / 2);
    }
    this.moveGhost(ghost, startX - grabOffsetX, startY - grabOffsetY);
    return { ghost, grabOffsetX, grabOffsetY };
  }

  /** Insert before the next shown copy, or immediately after the last. A column with
   * no visible destination tiles accepts the drop after all its stored cards. */
  private freeDropIndex(column: HTMLElement, x: number, y: number, sourceKey: string): number {
    const wrapped = column.classList.contains('is-wrapped');
    let gap = this.freeColumns.find((c) => c.id === column.dataset['colId'])!.cardIds.length;
    for (const tile of Array.from(column.querySelectorAll<HTMLElement>('.free-card'))) {
      const key = tile.dataset['slotKey']!;
      // The drag class may not have painted yet on the first pointer move.
      if (this.isDraggingMultiCards ? this.selectedCardSlots.has(key) : key === sourceKey) continue;
      const index = Number(key.slice(key.lastIndexOf('/') + 1));
      const { top, height, left, width } = tile.getBoundingClientRect();
      if (wrapped ? y < top || (y < top + height && x < left + width / 2) : y < top + height / 2)
        return index;
      gap = index + 1;
    }
    return gap;
  }

  /** The end column, when the pointer is past it in the board's own sideways pan zone: the
   * pan carries that column out from under a pointer held there (MtgEngine#1086). */
  private pannedPastColumn(
    board: HTMLElement,
    { clientX: x, clientY: y }: PointerEvent,
  ): HTMLElement | undefined {
    const rect = board.getBoundingClientRect();
    if (board.scrollWidth <= board.clientWidth || y < rect.top || y > rect.bottom) return;
    // A drawer over the board's edge keeps the release to itself.
    if (!board.closest('.groups-area')?.contains(document.elementFromPoint(x, y))) return;
    const cols = Array.from(board.querySelectorAll<HTMLElement>('.free-col'));
    const zone = Math.min(80, rect.width / 2);
    const last = cols[cols.length - 1];
    if (x > this.boardEdge(board, rect.right) - zone && x > last.getBoundingClientRect().right)
      return last;
    if (x < rect.left + zone && x < cols[0].getBoundingClientRect().left) return cols[0];
    return;
  }

  private pickUpSelectedCards(): void {
    this.isDraggingMultiCards = true;
    this.multiDragCards = Array.from(this.selectedCardSlots.entries()).map(([slot, cid]) => {
      const slash = slot.lastIndexOf('/');
      return {
        colId: slot.slice(0, slash),
        cardId: cid,
        index: parseInt(slot.slice(slash + 1), 10),
      };
    });
  }

  private freeCardGhost(cardEl: HTMLElement, r: DOMRect): HTMLDivElement {
    const art = shownArt(cardEl.querySelector('.ct-art'));
    const ghost = document.createElement('div');
    ghost.classList.add('drag-ghost');
    Object.assign(ghost.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${r.width || 120}px`,
      height: `${r.height || 168}px`,
      backgroundImage: art ? `url("${art}")` : '',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundColor: PLAIN_CARD,
      borderRadius: '6px',
      opacity: '0.9',
      pointerEvents: 'none',
      boxShadow: '0 24px 48px rgba(0,0,0,0.6), 0 0 0 2px rgba(184,0,224,0.4)',
      transform: `translate3d(${r.left}px,${r.top}px,0) rotate(2deg) scale(1.04)`,
    });
    document.body.appendChild(ghost);
    return ghost;
  }

  /** Lights the commander slot while a card it takes is held over it; over the slot, no column
   * is a target. */
  private markCommanderSlot(over: boolean, eligible: boolean): void {
    const highlight = over && eligible && !this.commanderBusy;
    if (this.cpSlotDragOver !== highlight) {
      this.cpSlotDragOver = highlight;
      this.cdr.markForCheck();
    }
    if (!over) return;
    this.stopEdgeScroll();
    this.dragOverColId = null;
    this.dragOverIndex = null;
  }

  onFreeCardPointerDown(
    card: CollectionCardDto,
    colId: string,
    index: number,
    event: PointerEvent,
  ): void {
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();

    const slotKey = `${colId}/${index}`;
    const isMulti = this.selectedCardSlots.size > 1 && this.selectedCardSlots.has(slotKey);
    const startX = event.clientX;
    const startY = event.clientY;
    let lastX = startX;
    let lastY = startY;
    let dragging = false;
    let ghost: HTMLElement | null = null;
    let grabOffsetX = 0;
    let grabOffsetY = 0;

    const cardEl = event.currentTarget as HTMLElement;
    const scrollEl = cardEl.closest<HTMLElement>('.groups-list.is-free');
    let overSlot = false;
    const eligible = DeckCommanders.eligible(card.cardDetails, this.currentDeck?.format ?? null);

    const cleanup = (drop: boolean) => {
      this.activeDragCleanup = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      ghost?.remove();
      ghost = null;
      this.stopEdgeScroll();

      const lit = this.cpSlotDragOver;
      this.cpSlotDragOver = false;
      if (dragging && drop && overSlot) {
        // An unlit slot takes no drop, even if the add that held it out has ended since.
        if (lit || !eligible) this.dropCommander(card, eligible);
      } else if (dragging && drop && this.dragOverColId !== null && this.dragOverIndex !== null) {
        this.dropCards(this.dragOverColId, this.dragOverIndex);
      }

      document.body.style.removeProperty('cursor');
      if (dragging) this.onDragEnd();
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
        dragging = true;
        this.dragCardId = card.id;
        this.dragSourceColId = colId;
        this.dragSourceIndex = index;
        if (isMulti) this.pickUpSelectedCards();
        document.body.style.setProperty('cursor', 'grabbing', 'important');

        const r = cardEl.getBoundingClientRect();
        grabOffsetX = startX - r.left;
        grabOffsetY = startY - r.top;
        ghost = this.freeCardGhost(cardEl, r);

        this.cdr.markForCheck();
      }

      lastX = e.clientX;
      lastY = e.clientY;

      if (ghost) {
        ghost.style.transform = `translate3d(${e.clientX - grabOffsetX}px,${e.clientY - grabOffsetY}px,0) rotate(2deg) scale(1.04)`;
      }

      overSlot = !isMulti && this.overCommanderSlot(e);
      this.markCommanderSlot(overSlot, eligible);
      if (overSlot) return;
      // Edge scroll the free area
      if (e.clientX >= this.boardEdge(cardEl, innerWidth)) {
        this.stopEdgeScroll();
        this.dragOverColId = this.dragOverIndex = null;
        this.rafCheck();
        return;
      }
      if (scrollEl) this.updateEdgeScroll(e, scrollEl, () => onMove(e));

      let target: HTMLElement | undefined;
      for (const colEl of Array.from(
        this.host.nativeElement.querySelectorAll<HTMLElement>('.free-col'),
      )) {
        const r = colEl.getBoundingClientRect();
        if (
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        ) {
          target = colEl;
          break;
        }
      }
      if (!target && scrollEl) target = this.pannedPastColumn(scrollEl, e);

      if (target) {
        const newColId = target.dataset['colId']!;
        const idx = this.freeDropIndex(target, e.clientX, e.clientY, slotKey);
        if (this.dragOverColId !== newColId || this.dragOverIndex !== idx) {
          this.dragOverColId = newColId;
          this.dragOverIndex = idx;
          this.rafCheck();
        }
      } else if (this.dragOverColId !== null) {
        this.dragOverColId = null;
        this.dragOverIndex = null;
        this.rafCheck();
      }
    };

    const onUp = () => {
      window.removeEventListener('keydown', onKey);
      this.stopEdgeScroll();
      if (dragging) this.armClickSuppression();
      if (dragging && ghost) {
        this.animateGhostDrop(ghost, lastX, lastY, grabOffsetX, grabOffsetY, () => cleanup(true));
      } else {
        cleanup(true);
      }
    };
    const onCancel = () => {
      if (dragging) this.armClickSuppression();
      cleanup(false);
    };
    // Escape gives the drag up; the release that follows must not click a card open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragging) return;
      this.suppressReleaseClick();
      cleanup(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    this.activeDragCleanup = () => cleanup(false);
  }

  private parseSearchDrag(event: DragEvent): SearchCopy | null {
    try {
      const raw = event.dataTransfer?.getData('application/x-search-card');
      if (!raw) return null;
      return JSON.parse(raw) as SearchCopy;
    } catch {
      return null;
    }
  }

  onColDragOver(event: DragEvent): void {
    if (this.dragColId) return;
    const isSearch = event.dataTransfer?.types.includes('application/x-search-card');
    if (!isSearch) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (!this.isSearchDragOver) {
      this.isSearchDragOver = true;
      this.cdr.markForCheck();
    }
  }

  onColDrop(colId: string, event: DragEvent): void {
    if (this.dragColId) return;
    event.preventDefault();

    const searchCard = this.parseSearchDrag(event);
    if (searchCard) {
      event.stopPropagation();
      this.selectedFreeColId = colId;
      this.onPanelCardAdd(searchCard);
      this.dragOverColId = null;
      this.dragOverIndex = null;
      this.cdr.markForCheck();
      return;
    }

    if (!this.dragCardId) return;

    this.dropCards(colId, this.dragOverIndex);
    this.onDragEnd();
  }

  /** The overlay reserves scroll distance without changing the board's box. */
  private boardEdge(item: HTMLElement, right: number): number {
    const width = parseFloat(
      item.closest<HTMLElement>('.detail-body')?.style.getPropertyValue('--board-cover') || '0',
    );
    return width ? Math.min(right, innerWidth - width) : right;
  }

  private updateEdgeScroll(event: MouseEvent, listEl: HTMLElement, refresh?: () => void): void {
    const rect = listEl.getBoundingClientRect();
    const speed = (position: number, start: number, end: number) => {
      const zone = Math.min(80, (end - start) / 2);
      if (position < start + zone) return -15 * Math.min(1, (start + zone - position) / zone);
      if (position > end - zone) return 15 * Math.min(1, (position - end + zone) / zone);
      return 0;
    };
    const dx = speed(event.clientX, rect.left, this.boardEdge(listEl, rect.right));
    const dy =
      !this.dragColId &&
      listEl.classList.contains('is-free') &&
      getComputedStyle(listEl).overflowY === 'auto'
        ? speed(event.clientY, rect.top, rect.bottom)
        : 0;
    if (!dx && !dy) return this.stopEdgeScroll();
    this.stopEdgeScroll();
    const step = () => {
      const { scrollLeft, scrollTop } = listEl;
      listEl.scrollLeft += dx;
      listEl.scrollTop += dy;
      if (listEl.scrollLeft === scrollLeft && listEl.scrollTop === scrollTop)
        return this.stopEdgeScroll();
      // Re-hit-test the content moving beneath a stationary pointer.
      if (refresh) refresh();
      else this.edgeScrollAnimId = requestAnimationFrame(step);
    };
    this.edgeScrollAnimId = requestAnimationFrame(step);
  }

  onGroupsAreaDragOver(event: DragEvent): void {
    const isSearch = event.dataTransfer?.types.includes('application/x-search-card');
    if (isSearch) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      if (!this.isSearchDragOver) {
        this.isSearchDragOver = true;
        this.cdr.markForCheck();
      }
    }
    if (this.viewMode !== 'free' && this.viewMode !== 'visual') return;
    if (!this.dragCardId && !isSearch) return;
    const area = event.currentTarget as HTMLElement;
    this.updateEdgeScroll(event, area.querySelector<HTMLElement>('.groups-list.is-free') ?? area);
  }

  onGroupsAreaDragLeave(event: DragEvent): void {
    const rel = event.relatedTarget as HTMLElement | null;
    if (rel && (event.currentTarget as HTMLElement).contains(rel)) return;
    if (this.isSearchDragOver) {
      this.isSearchDragOver = false;
      this.cdr.markForCheck();
    }
  }

  onGroupsAreaDrop(event: DragEvent): void {
    this.isSearchDragOver = false;
    const searchCard = this.parseSearchDrag(event);
    if (!searchCard) return;
    event.preventDefault();
    this.onPanelCardAdd(searchCard);
  }

  stopEdgeScroll(): void {
    if (this.edgeScrollAnimId !== null) {
      cancelAnimationFrame(this.edgeScrollAnimId);
      this.edgeScrollAnimId = null;
    }
  }

  private shiftFlipKeys(colId: string, fromIdx: number, delta: number): void {
    const prefix = colId + '/';
    const toDelete: string[] = [];
    const toAdd: string[] = [];
    for (const key of this.flippedCardIds) {
      if (!key.startsWith(prefix)) continue;
      const idx = parseInt(key.slice(prefix.length), 10);
      if (isNaN(idx)) continue;
      if (delta < 0 && idx > fromIdx) {
        toDelete.push(key);
        toAdd.push(`${colId}/${idx + delta}`);
      } else if (delta > 0 && idx >= fromIdx) {
        toDelete.push(key);
        toAdd.push(`${colId}/${idx + delta}`);
      }
    }
    for (const k of toDelete) this.flippedCardIds.delete(k);
    for (const k of toAdd) this.flippedCardIds.add(k);
  }

  private removeFreeSlot(col: FreeColumn, index: number): void {
    col.cardIds = col.cardIds.filter((_, i) => i !== index);
    this.flippedCardIds.delete(`${col.id}/${index}`);
    this.shiftFlipKeys(col.id, index, -1);
    if (this.selectedCardSlots.size) {
      this.selectedCardSlots.delete(col.id + '/' + index);
      for (let i = index; i < col.cardIds.length; i++) {
        const key = col.id + '/' + (i + 1);
        if (this.selectedCardSlots.delete(key))
          this.selectedCardSlots.set(col.id + '/' + i, col.cardIds[i]);
      }
    }
  }

  /** Pointer and column drops use the same gap in the original, complete column. */
  private dropCards(targetId: string, gap: number | null): void {
    const target = this.freeColumns.find((c) => c.id === targetId);
    if (!target) return;
    const source = this.freeColumns.find((c) => c.id === this.dragSourceColId);
    const dragged = this.isDraggingMultiCards
      ? this.multiDragCards
      : [
          {
            colId: this.dragSourceColId!,
            cardId: this.dragCardId!,
            index: this.dragSourceIndex ?? source?.cardIds.indexOf(this.dragCardId!) ?? -1,
          },
        ];
    const cards = dragged.filter(
      ({ colId, index, cardId }) =>
        this.freeColumns.find((col) => col.id === colId)?.cardIds[index] === cardId,
    );
    if (!cards.length) return;
    const flipped = cards.map(({ colId, index }) => this.flippedCardIds.has(`${colId}/${index}`));
    const boundary = gap ?? target.cardIds.length;
    if (this.currentDeck && cards.every((card) => card.colId === targetId)) {
      // Only crossing a shown, unselected tile changes the visible order. Preserve hidden
      // gaps (including leading and trailing ones) when returning to the same neighbours.
      const moving = new Set(cards.map((card) => card.index));
      const shown = this.getCardsForColumn(target, this.currentDeck);
      const start = Math.min(boundary, ...moving);
      const end = Math.max(boundary, ...moving);
      if (
        shown.length &&
        !shown.some(({ index }) => index >= start && index < end && !moving.has(index))
      )
        return;
    }
    let at = boundary;
    // Descending order keeps the remaining source positions valid, even for duplicate ids.
    for (const { colId, index } of [...cards].sort((a, b) => b.index - a.index)) {
      const col = this.freeColumns.find((c) => c.id === colId)!;
      if (col === target && index < boundary) at--;
      this.removeFreeSlot(col, index);
    }
    this.shiftFlipKeys(targetId, at, cards.length);
    target.cardIds = [
      ...target.cardIds.slice(0, at),
      ...cards.map((c) => c.cardId),
      ...target.cardIds.slice(at),
    ];
    flipped.forEach((back, i) => {
      if (back) this.flippedCardIds.add(`${targetId}/${at + i}`);
    });
    this.freeColumns = [...this.freeColumns];
    this.freeLayoutDirty = true;
  }

  // ---- Column drag and drop --------------------------------

  // The browser decides whether a pan can be cancelled before pointerdown. Listen on
  // this board from the start, but leave swipes native until the long press succeeds.
  private boardTouches?: AbortController;
  @ViewChild('freeBoard') set freeBoard(board: ElementRef<HTMLElement> | undefined) {
    this.boardTouches?.abort();
    if (!board) return;
    this.boardTouches = new AbortController();
    const { signal } = this.boardTouches;
    this.zone.runOutsideAngular(() =>
      board.nativeElement.addEventListener(
        'touchmove',
        (e) => {
          if (this.dragColId && e.cancelable) e.preventDefault();
        },
        { signal, passive: false },
      ),
    );
  }

  /** Wait for intent without taking native scrolling away from a finger. */
  onColumnPointerDown(col: FreeColumn, event: PointerEvent): void {
    if (
      event.button !== 0 ||
      (event.pointerType === 'touch' && !event.isPrimary) ||
      this.activeDragCleanup ||
      (event.target as Element).closest('button,input')
    )
      return;
    const heading = event.currentTarget as HTMLElement;
    const list = heading.closest<HTMLElement>('.groups-list')!;
    const touch = event.pointerType === 'touch';
    const { clientX: x, clientY: y, pointerId } = event;

    this.zone.runOutsideAngular(() => {
      const controller = new AbortController();
      const { signal } = controller;
      let preview: ReturnType<DeckDetailComponent['createDragGhost']> | undefined;
      let moved = false;
      const start = () => {
        this.zone.run(() => this.beginColumnDrag(col));
        preview = this.createDragGhost(heading, x, y);
        if (!touch) heading.setPointerCapture(pointerId);
      };
      const hold = touch ? setTimeout(start, 400) : undefined;
      const finish = (drop = false) => {
        clearTimeout(hold);
        controller.abort();
        this.activeDragCleanup = null;
        if (!preview) return;
        preview.ghost.remove();
        this.stopEdgeScroll();
        this.zone.run(() => {
          // A held finger that lifts without moving is not a press on the column either.
          if (drop) this.armClickSuppression();
          if (drop && moved) {
            this.onGroupsListDrop();
          } else this.onColDragEnd();
        });
      };
      const cancel = () => finish();
      const move = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        if (!moved) {
          if (Math.hypot(e.clientX - x, e.clientY - y) < 6) return;
          if (!preview && touch) return cancel();
          if (!preview) start();
          moved = true;
        }
        const { ghost, grabOffsetX, grabOffsetY } = preview!;
        this.moveGhost(ghost, e.clientX - grabOffsetX, e.clientY - grabOffsetY);
        this.trackColumnDrop(list, e);
      };
      this.activeDragCleanup = cancel;
      window.addEventListener('pointermove', move, { signal });
      window.addEventListener(
        'pointerup',
        (e) => {
          if (e.pointerId !== pointerId) return;
          finish(true);
        },
        { signal },
      );
      window.addEventListener('pointerdown', cancel, { capture: true, signal });
      window.addEventListener('pointercancel', cancel, { signal });
      window.addEventListener('lostpointercapture', cancel, { signal });
      window.addEventListener('blur', cancel, { signal });
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.key !== 'Escape') return;
          if (preview) this.suppressReleaseClick();
          cancel();
        },
        { signal },
      );
    });
  }

  private trackColumnDrop(list: HTMLElement, event: PointerEvent): void {
    const rect = list.getBoundingClientRect();
    let gap: number | null = null;
    if (
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom &&
      event.clientX >= rect.left &&
      event.clientX <= this.boardEdge(list, rect.right)
    ) {
      this.updateEdgeScroll(event, list, () => this.trackColumnDrop(list, event));
      const cols = list.querySelectorAll<HTMLElement>('.free-col');
      gap = cols.length;
      for (let i = 0; i < cols.length; i++) {
        const col = this.freeColumns[i];
        if (col.id === this.dragColId || this.multiDragColIds.includes(col.id)) continue;
        const box = cols[i].getBoundingClientRect();
        if (event.clientX < box.left + box.width / 2) {
          gap = i;
          break;
        }
      }
    } else this.stopEdgeScroll();
    if (gap !== this.dragOverColInsertIdx)
      this.zone.run(() => {
        this.dragOverColInsertIdx = gap;
        this.cdr.markForCheck();
      });
  }

  beginColumnDrag(col: FreeColumn): void {
    const isMulti = this.dragSelectedColIds.size > 1 && this.dragSelectedColIds.has(col.id);
    if (isMulti) {
      this.isDraggingMultiCols = true;
      this.multiDragColIds = this.freeColumns
        .filter((c) => this.dragSelectedColIds.has(c.id))
        .map((c) => c.id);
    } else {
      this.isDraggingMultiCols = false;
      this.multiDragColIds = [];
    }

    this.dragColId = col.id;
    this.cdr.markForCheck();
  }

  onColDragEnd(): void {
    this.dragColId = null;
    this.dragOverColInsertIdx = null;
    this.isDraggingMultiCols = false;
    this.multiDragColIds = [];
    this.stopEdgeScroll();
    this.cdr.markForCheck();
  }

  onGroupsListDrop(): void {
    if (!this.dragColId) return;
    if (this.isDraggingMultiCols && this.multiDragColIds.length > 1) {
      this.executeMultiColumnDrop();
    } else {
      this.executeColumnDrop();
    }
    this.onColDragEnd();
  }

  private executeMultiColumnDrop(): void {
    if (!this.dragColId || this.dragOverColInsertIdx == null) return;
    const moveSet = new Set(this.multiDragColIds);
    const toMove = this.freeColumns.filter((c) => moveSet.has(c.id));
    const keep = this.freeColumns.filter((c) => !moveSet.has(c.id));

    let insertAt = 0;
    for (let i = 0; i < this.dragOverColInsertIdx && i < this.freeColumns.length; i++) {
      if (!moveSet.has(this.freeColumns[i].id)) insertAt++;
    }

    keep.splice(insertAt, 0, ...toMove);
    this.freeColumns = keep;
    this.freeLayoutDirty = true;
  }

  private executeColumnDrop(): void {
    if (!this.dragColId || this.dragOverColInsertIdx == null) return;
    const fromIdx = this.freeColumns.findIndex((c) => c.id === this.dragColId);
    if (fromIdx < 0) return;
    let toIdx = this.dragOverColInsertIdx;
    if (toIdx > fromIdx) toIdx--;
    this.moveColumn(fromIdx, toIdx);
  }

  private moveColumn(fromIdx: number, toIdx: number): void {
    const cols = [...this.freeColumns];
    const [removed] = cols.splice(fromIdx, 1);
    cols.splice(toIdx, 0, removed);
    this.freeColumns = cols;
    this.freeLayoutDirty = true;
  }

  onDragEnd(): void {
    this.dragCardId = null;
    this.dragSourceIndex = null;
    this.dragSourceColId = null;
    this.dragOverColId = null;
    this.dragOverIndex = null;
    this.isDraggingMultiCards = false;
    this.multiDragCards = [];
    this.selectedCardSlots = new Map();
    this.stopEdgeScroll();
    this.cdr.markForCheck();
  }

  totalCount(deck: DeckDetailDto): number {
    const awaited = this.awaitedCopies.get(deck);
    if (awaited !== undefined) return awaited;
    return deck.cards
      .filter((c) => (c.board ?? 'main') === 'main')
      .reduce((s, c) => s + finishTotal(c), 0);
  }

  cardCount(card: CollectionCardDto): number {
    return finishTotal(card);
  }

  /**
   * Oracle ids the user owns a copy of, from their collections. Empty until the call
   * lands (and if it fails), which reads as "everything owned" — the safe default for a
   * decoration: it never accuses you of missing a card you have.
   */
  get ownedOracleIds(): Set<string> | null {
    return this.view.owned;
  }
  set ownedOracleIds(ids: Set<string> | null) {
    this.view.owned = ids;
  }

  /** True for a card in this deck that no collection of yours holds a copy of. */
  isUnowned(card: CollectionCardDto): boolean {
    return isUnowned(this.ownedOracleIds, card.oracleId);
  }

  // The deck grid renders labelled sections (CMC bands, types, colours…); which cards
  // land where is CardGridFilterService.sections, shared with the collection grid. Both
  // halves memoize, so a change-detection pass that changed neither the deck, the board,
  // the filter, the sort mode nor the sort re-cuts nothing.
  getGroups(deck: DeckDetailDto): CardSection[] {
    const sections = this.gridFilter.sections(this.filteredCards(deck), this.sortMode);
    const m = this.sortedMemo;
    if (m && m.from === sections && m.sort === this.deckSort && m.dir === this.sortDir)
      return m.sections;
    const sorted = sortSections(deckSections(sections), this.deckSort, this.sortDir);
    this.sortedMemo = { from: sections, sort: this.deckSort, dir: this.sortDir, sections: sorted };
    return sorted;
  }
  private sortedMemo?: {
    from: CardSection[];
    sort: DeckSort;
    dir: SortDir;
    sections: CardSection[];
  };

  private readonly priceMemo = new WeakMap<CardSection, GroupPrice>();

  groupPrice(group: CardSection): GroupPrice {
    let price = this.priceMemo.get(group);
    if (price === undefined) this.priceMemo.set(group, (price = groupPrice(group.cards)));
    return price;
  }

  /**
   * The display order for one stack, derived from the saved arrangement and the
   * cards currently visible. Pure with respect to `stackOrders`: the saved order is
   * only ever written by an explicit drag. The old version wrote the reconciled
   * order back on every change-detection pass, so filtering the deck (which shrinks
   * `cards`) permanently deleted the hidden ids — clearing the filter dumped the
   * user's arrangement.
   */
  private deriveStackOrder(groupKey: string, cards: CollectionCardDto[]): string[] {
    const quota = new Map<string, number>(cards.map((c) => [c.id, this.cardCount(c)]));
    const used = new Map<string, number>();
    const kept: string[] = [];
    for (const id of this.stackOrders.get(groupKey) ?? []) {
      const u = used.get(id) ?? 0;
      if (u < (quota.get(id) ?? 0)) {
        kept.push(id);
        used.set(id, u + 1);
      }
    }
    // Slots for cards beyond the saved arrangement (new cards, raised quantities) go to the
    // visual top, in the sort's order: with no arrangement that is the whole stack.
    const added: string[] = [];
    for (const [id, q] of quota) {
      for (let i = used.get(id) ?? 0; i < q; i++) added.push(id);
    }
    return [...added, ...kept];
  }

  getStackCards(groupKey: string, cards: CollectionCardDto[]): CollectionCardDto[] {
    const derived = this.deriveStackOrder(groupKey, cards);
    // Render cache, not state: drag indices refer to what was displayed.
    this.displayedStackOrders.set(groupKey, derived);
    return derived
      .map((id) => cards.find((c) => c.id === id))
      .filter((c): c is CollectionCardDto => c != null);
  }

  /**
   * Shared pointer-drag plumbing for the stack and list reorder handlers, which were
   * near-identical: threshold detection, ghost creation/positioning, the settle/spring
   * animation, listener teardown and the ngOnDestroy cleanup registration. Each caller
   * supplies only what differs via hooks — which drag-state fields to set, the per-move
   * hit-testing, where a released ghost settles, and how to commit/reset the reorder.
   * (The free-layout drag stays separate: it has its own inline ghost, edge-scroll and
   * multi-card selection.)
   */
  private startCardReorderDrag(
    cardEl: HTMLElement,
    event: PointerEvent,
    hooks: {
      threshold: number;
      onDragStart: () => void;
      onDragMove: (e: PointerEvent) => void;
      settlePoint: (ghost: HTMLElement) => { x: number; y: number } | null;
      commit: () => void;
      reset: () => void;
    },
  ): void {
    const startX = event.clientX;
    const startY = event.clientY;
    let lastX = startX;
    let lastY = startY;
    let dragging = false;
    let ghost: HTMLElement | null = null;
    let grabOffsetX = 0;
    let grabOffsetY = 0;

    const detach = () => {
      this.activeDragCleanup = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const finish = (drop: boolean) => {
      ghost?.remove();
      ghost = null;
      if (dragging && drop) hooks.commit();
      document.body.style.removeProperty('cursor');
      hooks.reset();
      if (dragging) this.cdr.markForCheck();
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < hooks.threshold) return;
        dragging = true;
        document.body.style.setProperty('cursor', 'grabbing', 'important');
        ({ ghost, grabOffsetX, grabOffsetY } = this.createDragGhost(cardEl, startX, startY));
        hooks.onDragStart();
        this.cdr.markForCheck();
      }
      lastX = e.clientX;
      lastY = e.clientY;
      if (ghost) this.moveGhost(ghost, e.clientX - grabOffsetX, e.clientY - grabOffsetY);
      hooks.onDragMove(e);
    };

    const onUp = () => {
      detach();
      if (dragging) this.armClickSuppression();
      if (!(dragging && ghost)) {
        finish(true);
        return;
      }
      const g = ghost;
      ghost = null;
      const to = hooks.settlePoint(g);
      if (to) {
        this.glideGhostTo(g, to.x, to.y, () => {
          g.remove();
          finish(true);
        });
      } else {
        this.animateGhostDrop(g, lastX, lastY, grabOffsetX, grabOffsetY, () => {
          g.remove();
          finish(true);
        });
      }
    };

    const onCancel = () => {
      detach();
      if (dragging) this.armClickSuppression();
      if (dragging && ghost) {
        const g = ghost;
        ghost = null;
        const r = (cardEl.querySelector('.ct-art') ?? cardEl).getBoundingClientRect();
        this.glideGhostTo(g, r.left, r.top, () => {
          g.remove();
          finish(false);
        });
      } else {
        finish(false);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    this.activeDragCleanup = () => {
      detach();
      finish(false);
    };
  }

  private overCommanderSlot(e: PointerEvent): boolean {
    if (!this.sidePanelOpen || this.sideTab !== 'commander') return false;
    const r = this.host.nativeElement.querySelector('.cp-portrait-wrap')?.getBoundingClientRect();
    return (
      !!r &&
      e.clientX >= r.left &&
      e.clientX <= r.right &&
      e.clientY >= r.top &&
      e.clientY <= r.bottom
    );
  }

  private dropCommander(card: CollectionCardDto, eligible: boolean) {
    if (this.commanderBusy) return;
    if (eligible) this.setCommander(card.oracleId);
    else this.refuseCommander();
  }

  private refuseCommander() {
    this.toast.error('This card can’t be a commander in this format.');
  }

  onStackPointerDown(
    groupKey: string,
    idx: number,
    card: CollectionCardDto,
    event: PointerEvent,
  ): void {
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    const cardEl = event.currentTarget as HTMLElement;
    let overCommander = false;
    let refused = false;

    const isCommanderEligible = DeckCommanders.eligible(
      card.cardDetails,
      this.currentDeck?.format ?? null,
    );

    this.startCardReorderDrag(cardEl, event, {
      threshold: 5,
      onDragStart: () => {
        this.stackDragGroupKey = groupKey;
        this.stackDragFromIdx = idx;
      },
      onDragMove: (e) => {
        // A refused drop belongs to the slot too: never reorder the stack behind it.
        overCommander = this.overCommanderSlot(e);
        this.markCommanderSlot(overCommander, isCommanderEligible);
        if (overCommander) return;
        const listEl = document.querySelector<HTMLElement>(
          `.visual-stack[data-group-key="${groupKey}"]`,
        );
        if (!listEl) return;
        const cards = Array.from(
          listEl.querySelectorAll<HTMLElement>('.visual-card:not(.is-stack-dragging)'),
        );
        let dstIdx = cards.length;
        if (this.groupDir === 'v') {
          // Horizontal wrapping layout — find insert point by 2-D position.
          for (let i = 0; i < cards.length; i++) {
            const r = cards[i].getBoundingClientRect();
            if (e.clientY < r.top) {
              dstIdx = i;
              break;
            }
            if (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2) {
              dstIdx = i;
              break;
            }
          }
        } else {
          // Vertical stack layout — Y position check.
          for (let i = 0; i < cards.length; i++) {
            if (e.clientY < cards[i].getBoundingClientRect().top + 16) {
              dstIdx = i;
              break;
            }
          }
        }
        if (this.stackDragOverIdx !== dstIdx) {
          this.stackDragOverIdx = dstIdx;
          this.rafCheck();
        }
      },
      settlePoint: () => {
        // A commander drop uses the slot's own bump animation, so glide there — return
        // null to fall back to the shrink-out drop instead of a settle glide.
        // The light decides at release: an add may end before the commit, or before the release.
        refused = overCommander && isCommanderEligible && !this.cpSlotDragOver;
        if (overCommander && this.cpSlotDragOver) return null;
        const springBack = (): { x: number; y: number } => {
          const r = (cardEl.querySelector('.ct-art') ?? cardEl).getBoundingClientRect();
          return { x: r.left, y: r.top };
        };
        const dst = this.stackDragOverIdx;
        if (dst == null) return springBack();
        const listEl = document.querySelector<HTMLElement>(
          `.visual-stack[data-group-key="${groupKey}"]`,
        );
        if (!listEl) return springBack();
        const others = Array.from(
          listEl.querySelectorAll<HTMLElement>('.visual-card:not(.is-stack-dragging)'),
        );
        if (others.length === 0) {
          const r = listEl.getBoundingClientRect();
          return { x: r.left, y: r.top };
        }
        if (dst < others.length) {
          const r = others[dst].getBoundingClientRect();
          return { x: r.left, y: r.top - 6 };
        }
        const r = others[others.length - 1].getBoundingClientRect();
        return { x: r.left, y: r.bottom + 4 };
      },
      commit: () => {
        if (overCommander) {
          if (!refused) this.dropCommander(card, isCommanderEligible);
          return;
        }
        const srcIdx = this.stackDragFromIdx;
        const dstIdx = this.stackDragOverIdx;
        if (srcIdx != null && dstIdx != null && srcIdx !== dstIdx) {
          // Drag indices are positions in the DISPLAYED order (which may differ from the
          // saved one when a filter hides cards). Apply the move to the displayed list,
          // then re-append any hidden ids so they aren't lost when the filter clears.
          const displayed = [
            ...(this.displayedStackOrders.get(groupKey) ?? this.stackOrders.get(groupKey) ?? []),
          ];
          const [moved] = displayed.splice(srcIdx, 1);
          displayed.splice(dstIdx, 0, moved);
          const shown = new Map<string, number>();
          for (const id of displayed) shown.set(id, (shown.get(id) ?? 0) + 1);
          const hidden: string[] = [];
          for (const id of this.stackOrders.get(groupKey) ?? []) {
            const n = shown.get(id) ?? 0;
            if (n > 0) shown.set(id, n - 1);
            else hidden.push(id);
          }
          this.stackOrders.set(groupKey, [...displayed, ...hidden]);
        }
      },
      reset: () => {
        this.stackDragGroupKey = null;
        this.stackDragFromIdx = null;
        this.stackDragOverIdx = null;
        this.cpSlotDragOver = false;
      },
    });
  }

  trackByIdx(index: number): number {
    return index;
  }
  /** A reread (the server came back) keeps each row: a new one would replay its arrival. */
  trackByCardId(_index: number, card: CollectionCardDto): string {
    return card.id;
  }
  trackByGroupKey(_index: number, group: CardSection): string {
    return group.key;
  }

  getOrderedListCards(groupKey: string, cards: CollectionCardDto[]): CollectionCardDto[] {
    const order = this.listOrders.get(groupKey);
    if (!order) return cards;
    const byId = new Map(cards.map((c) => [c.id, c]));
    const ordered = order
      .map((id) => byId.get(id))
      .filter((c): c is CollectionCardDto => c != null);
    const inOrder = new Set(order);
    const rest = cards.filter((c) => !inOrder.has(c.id));
    return [...ordered, ...rest];
  }

  onListCardPointerDown(
    groupKey: string,
    idx: number,
    event: PointerEvent,
    allCards: CollectionCardDto[],
  ): void {
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    const cardEl = event.currentTarget as HTMLElement;

    this.startCardReorderDrag(cardEl, event, {
      threshold: 6,
      onDragStart: () => {
        this.listDragGroupKey = groupKey;
        this.listDragFromIdx = idx;
      },
      onDragMove: (e) => {
        const listEl = document.querySelector<HTMLElement>(
          `.list-drag-group[data-group-key="${groupKey}"]`,
        );
        if (!listEl) return;
        const rows = Array.from(listEl.querySelectorAll<HTMLElement>('.list-drag-row'), (row) =>
          row.getBoundingClientRect(),
        );
        const dstIdx = listDropGap(rows, e.clientX, e.clientY);
        if (this.listDragOverIdx !== dstIdx) {
          this.listDragOverIdx = dstIdx;
          this.rafCheck();
        }
      },
      settlePoint: (g) => {
        // The card lands in the place a row has now: the one it moves to, or its own.
        const dst = this.listDragOverIdx ?? idx;
        const slot = dst > idx ? dst - 1 : dst;
        const listEl = document.querySelector<HTMLElement>(
          `.list-drag-group[data-group-key="${groupKey}"]`,
        );
        const row = listEl?.querySelectorAll<HTMLElement>('.list-drag-row')[slot] ?? cardEl;
        const thumb = row.querySelector('.card-thumb');
        const r = (thumb ?? row).getBoundingClientRect();
        // An open drop line above that place closes on the drop (none is drawn in columns).
        const line = listEl?.querySelectorAll<HTMLElement>('.drop-line')[dst];
        const open = line && dst <= slot ? line.getBoundingClientRect().height : 0;
        const shut = open ? open + 2 * parseFloat(getComputedStyle(line!).marginTop) : 0;
        // A row without art (text view) takes the name pill, centred on its height.
        const centre = thumb ? 0 : (r.height - g.offsetHeight) / 2;
        return { x: r.left, y: r.top - shut + centre };
      },
      commit: () => {
        const src = this.listDragFromIdx;
        const dst = this.listDragOverIdx;
        if (src != null && dst != null && src !== dst) {
          if (!this.listOrders.has(groupKey))
            this.listOrders.set(
              groupKey,
              allCards.map((c) => c.id),
            );
          const ids = [...this.listOrders.get(groupKey)!];
          const [moved] = ids.splice(src, 1);
          ids.splice(dst > src ? dst - 1 : dst, 0, moved);
          this.listOrders.set(groupKey, ids);
        }
      },
      reset: () => {
        this.listDragGroupKey = null;
        this.listDragFromIdx = null;
        this.listDragOverIdx = null;
      },
    });
  }

  /** The cards on the open board (DeckViewState). */
  boardCards(deck: DeckDetailDto): CollectionCardDto[] {
    return this.view.boardCards(deck);
  }

  /**
   * The cards this grid shows: the active board, narrowed by the filter bar. Their order
   * comes from Group By (`sections()`), so the bar offers no sort.
   */
  filteredCards(deck: DeckDetailDto): CollectionCardDto[] {
    return this.view.filtered(deck);
  }

  boardCount(deck: DeckDetailDto, board: 'main' | 'side' | 'maybe'): number {
    return deck.cards
      .filter((c) => (c.board ?? 'main') === board)
      .reduce((s, c) => s + finishTotal(c), 0);
  }

  /** The board switch offers every board here, empty ones too: they are where cards go. */
  readonly allBoards: readonly BoardKey[] = ['main', 'side', 'maybe'];
  private boardCountsMemo: { deck: DeckDetailDto; counts: Record<BoardKey, number> } | null = null;

  /** Cards on each board, for the board switch; memoized on the deck. */
  boardCounts(deck: DeckDetailDto): Readonly<Record<BoardKey, number>> {
    if (this.boardCountsMemo?.deck !== deck) {
      const counts = {
        main: this.boardCount(deck, 'main'),
        side: this.boardCount(deck, 'side'),
        maybe: this.boardCount(deck, 'maybe'),
      };
      this.boardCountsMemo = { deck, counts };
    }
    return this.boardCountsMemo.counts;
  }

  // ---- Side panel / Search panel ----------------------------

  /**
   * Closes a drawer from inside it (its close button, Escape). Focus that was in the drawer
   * goes back to the button that opened it: the drawer leaves the page at once, and focus
   * that was in it fell to `<body>` (MtgEngine#660). Closed from its own button, or while
   * focus is elsewhere, nothing moves.
   */
  closeDrawer(drawer: DeckDrawer): void {
    const host = this.host.nativeElement;
    const hadFocus = focusIsInDrawer(host, drawer);
    if (isSideTab(drawer) || drawer === 'mana') this.commanderEntry.release();
    if (isSideTab(drawer)) this.showSidePanel = false;
    else if (drawer === 'mana') this.showManaSuggestPanel = false;
    else if (drawer === 'suggest') this.showSuggestionsPanel = false;
    else this.showRefinePanel = false;
    this.cdr.markForCheck();
    if (hadFocus) returnFocusFromDrawer(host, drawer);
  }

  /** The Insights drawer's Wide / Narrow (MtgEngine#1159). */
  readonly panelWidth: PanelWidth;

  togglePanelWidth(): void {
    const panel = this.host.nativeElement.querySelector<HTMLElement>('.side-panel');
    if (panel) this.panelWidth.set(panel, !this.panelWidth.expanded);
  }

  /** A card the keyboard reached is under the wide drawer (WCAG 2.4.11). */
  narrowPanel(): void {
    if (this.panelWidth.expanded) this.togglePanelWidth();
  }

  hasMainCards(deck: DeckDetailDto): boolean {
    return deck.cards.some((c) => (c.board ?? 'main') === 'main');
  }

  /**
   * Escape inside a drawer closes it, unless something inside it owns the key. The drawer marks
   * the key used, so the board's own Escape (free view's selection) leaves it be.
   */
  onDrawerKeydown(event: Event, drawer: DeckDrawer): void {
    if (drawer === 'search' && !this.commanderSearchMode) return;
    const target = event.target as HTMLElement;
    const field = target?.closest?.(
      'app-secondary-commander input, app-card-search-panel .tools input',
    );
    if (event.defaultPrevented || (!field && !closesDrawer(event))) return;
    if (drawer === 'search') {
      event.preventDefault();
      return this.closeCommanderSearch();
    }
    event.preventDefault();
    // The first Escape takes a wide drawer back to narrow, the second closes it.
    if (this.panelWidth.expanded && (drawer === 'stats' || drawer === 'mana')) {
      this.togglePanelWidth();
      this.host.nativeElement
        .querySelector<HTMLElement>('.side-panel app-panel-width-button button')
        ?.focus({ preventScroll: true });
      return;
    }
    this.closeDrawer(drawer);
  }

  /** Switch the contents synchronously. Only a press on the active opener closes the panel. */
  openSidePanel(tab: SideTab, opened?: () => void): void {
    this.showFormatMenu = false;
    if (this.commanderSearchMode) this.closeCommanderSearch();
    if (this.sideTab === tab && this.sidePanelOpen) {
      this.closeDrawer(this.showManaSuggestPanel ? 'mana' : tab);
      return;
    }
    if (this.sideTab === 'commander' && this.showSidePanel && !this.breakpoints.isNavCollapsed())
      this.commanderEntry.release();
    if (!this.swapMode) this.showSearchPanel = false;
    this.showManaSuggestPanel = false;
    this.showSuggestionsPanel = false;
    this.showRefinePanel = false;
    // Every opening, and every other tab, starts narrow.
    this.panelWidth.reset();
    this.sideTab = tab;
    this.focusCommanderId = null;
    const body = this.host.nativeElement.querySelector('.side-panel-body');
    if (body) body.scrollTop = 0;
    if ((tab === 'commander' || this.breakpoints.isNavCollapsed()) && !this.commanderEntry.held)
      this.commanderEntry.push();
    // Old entries carry only deckCommander.
    this.rememberPanelTab(tab);
    this.showSidePanel = true;
    this.cdr.markForCheck();
    if (opened) {
      this.cdr.detectChanges();
      opened();
    }
  }

  private switchRightPanel(openFn: () => void): void {
    if (!this.commanderSearchMode && this.sidePanelOpen) this.commanderEntry.release();
    // In swap mode the search panel is the board itself.
    if (!this.swapMode) this.showSearchPanel = false;
    this.showManaSuggestPanel = false;
    this.showSuggestionsPanel = false;
    this.showRefinePanel = false;
    this.showSidePanel = false;
    openFn();
  }

  toggleSearchPanel(): void {
    if (this.showSearchPanel && this.commanderSearchMode) return this.closeCommanderSearch();
    if (this.showSearchPanel) {
      const host: HTMLElement = this.host.nativeElement;
      const hadFocus = focusIsInDrawer(host, 'search');
      this.showSearchPanel = false;
      this.commanderSearchMode = false;
      this.cdr.markForCheck();
      // Closed from inside, focus would fall to <body> with the panel.
      if (hadFocus) returnFocusFromDrawer(host, 'search');
      return;
    }
    this.switchRightPanel(() => {
      this.showSearchPanel = true;
      this.cdr.markForCheck();
    });
  }

  // ---- Build ----------------------------------------------------

  // A resize can leave the hidden board too short to keep its old scroll offset.
  private boardScroll = 0;

  toggleSwapMode(): void {
    const board = this.host.nativeElement.querySelector<HTMLElement>('.groups-area');
    this.swapMode = !this.swapMode;
    if (this.swapMode) {
      this.boardScroll = board?.scrollTop ?? 0;
      if (this.sidePanelOpen) this.commanderEntry.release();
      this.showManaSuggestPanel = false;
      this.showSuggestionsPanel = false;
      this.showSidePanel = false;
      this.showSearchPanel = true;
    } else {
      if (this.commanderSearchMode) this.commanderEntry.release();
      this.showSearchPanel = false;
      this.commanderSearchMode = false;
      // Build is opened from the View panel, so focus returns to View once the board and its
      // toolbar are drawn again (#446).
      afterNextRender(
        () => {
          this.focusViewButton();
          if (board) board.scrollTop = this.boardScroll;
        },
        { injector: this.injector },
      );
    }
    this.rememberOnDevice('deck-swap-mode', this.swapMode ? '1' : '0');
    this.prefs.save({ deckSwapMode: this.swapMode });
    this.cdr.markForCheck();
  }

  /** `opened` runs once the drawer is drawn open. */
  toggleRefinePanel(opened?: () => void): void {
    if (this.showRefinePanel) {
      this.showRefinePanel = false;
      this.cdr.markForCheck();
      return;
    }
    this.switchRightPanel(() => {
      this.showRefinePanel = true;
      this.cdr.markForCheck();
      if (opened) {
        this.cdr.detectChanges();
        opened();
      }
    });
  }

  /** Swaps were written, so the board has to be re-read rather than patched. */
  onRefineApplied(): void {
    this.store.dispatch(DeckActions.loadDeck({ id: this.deckId }));
  }

  /** `opened` runs once the drawer is drawn open. */
  toggleSuggestionsPanel(opened?: () => void): void {
    if (this.showSuggestionsPanel) {
      this.showSuggestionsPanel = false;
      this.cdr.markForCheck();
      return;
    }
    this.switchRightPanel(() => {
      this.showSuggestionsPanel = true;
      this.cdr.markForCheck();
      if (opened) {
        this.cdr.detectChanges();
        opened();
      }
    });
  }

  private readonly commanderEntry = new BackEntry('deckCommander');

  /** Reload and Forward can land on the drawer's own entry, just as for Filters. */
  private restoreCommander(): void {
    if (
      !this.commanderEntry.waiting ||
      !this.currentDeck ||
      this.commanderSearchMode ||
      this.sidePanelOpen
    )
      return;
    const saved = history.state?.deckPanelTab ?? 'commander';
    // Mana is Insights' second view, not a tab of its own.
    const tab: SideTab = saved === 'mana' ? 'stats' : saved;
    if (!isSideTab(tab) || (tab === 'commander' && !this.hasCommander))
      return this.commanderEntry.release();
    this.openSidePanel(tab);
    if (saved === 'mana') this.showInsights('mana');
  }

  @HostListener('window:popstate')
  backFromCommander() {
    if (this.commanderEntry.held) return this.restoreCommander();
    if (this.commanderSearchMode) this.closeCommanderSearch();
    else if (
      this.sidePanelOpen &&
      (this.sideTab === 'commander' || this.breakpoints.isNavCollapsed())
    )
      this.closeDrawer(this.showManaSuggestPanel ? 'mana' : this.sideTab);
  }

  private focusCommanderId: string | null = null;

  private focusChosenCommander() {
    const button = this.host.nativeElement.querySelector<HTMLElement>(
      '.side-panel.is-open .cp-portrait-wrap .change',
    );
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private closeCommanderSearch() {
    this.showSearchPanel = this.swapMode;
    this.commanderSearchMode = false;
    this.commanderEntry.release();
    this.cdr.markForCheck();
    returnFocusFromDrawer(this.host.nativeElement, 'commander');
  }

  openCommanderSearch(): void {
    if (!this.commanderEntry.held) this.commanderEntry.push();
    this.commanderSearchMode = true;
    this.switchRightPanel(() => {
      if (!this.commanderSearchMode) return;
      this.showSearchPanel = true;
      this.cdr.markForCheck();
    });
  }

  // ---- Tile info overlay ---------------------------------------
  //
  // Single click toggles the card-description overlay on a tile; double click opens
  // the card modal (its two leading clicks toggle the overlay on and off again, so no
  // click-delay timer is needed). A drag arms a one-tick click suppression so the
  // click that browsers fire after pointerup never toggles anything.

  tileInfoKey: string | null = null;
  private suppressTileClick = false;
  private lastTileClick: { key: string; time: number } | null = null;

  /** Swallow the single click the browser dispatches right after a drag's pointerup. */
  private armClickSuppression(): void {
    this.suppressTileClick = true;
    // The post-drag click (if any) fires synchronously after pointerup. The next press
    // or the next macrotask clears the block, whichever comes first.
    const clear = () => {
      this.suppressTileClick = false;
      window.removeEventListener('pointerdown', clear, true);
    };
    window.addEventListener('pointerdown', clear, true);
    setTimeout(clear);
  }

  /** A drag given up with the button still down: its release must not count as a click. */
  private suppressReleaseClick(): void {
    const waiting = new AbortController();
    const { signal } = waiting;
    const up = () => {
      waiting.abort();
      this.armClickSuppression();
    };
    window.addEventListener('pointerup', up, { signal });
    // A release that never came is forgotten at the next press.
    window.addEventListener('pointerdown', () => waiting.abort(), { capture: true, signal });
  }

  /** The tile whose quantity sheet a touch tap opened; `colId` for a free-layout tile. */
  qtySheet: { card: CollectionCardDto; slotKey: string; colId: string | null } | null = null;

  onTileClick(card: CollectionCardDto, slotKey: string, e: MouseEvent, colId?: string): void {
    e.stopPropagation();
    if (this.suppressTileClick) return;
    // A finger cannot hover, so the strip never appears for it, and a double tap is a zoom
    // gesture before it is a modal. One tap raises the tile's controls instead (MtgEngine#244).
    if (isTouchTap(e, this.breakpoints.isTouch)) {
      this.lastTileClick = null;
      this.tileInfoKey = null;
      this.qtySheet = { card, slotKey, colId: colId ?? null };
      this.cdr.markForCheck();
      return;
    }
    // Double-click detection from the click stream itself: the drag handler's
    // preventDefault on pointerdown makes the native dblclick event unreliable.
    const now = performance.now();
    if (this.lastTileClick?.key === slotKey && now - this.lastTileClick.time < 350) {
      this.lastTileClick = null;
      this.tileInfoKey = null;
      this.openCard(card, slotKey);
      return;
    }
    this.lastTileClick = { key: slotKey, time: now };
    this.tileInfoKey = this.tileInfoKey === slotKey ? null : slotKey;
    this.cdr.markForCheck();
  }

  closeQtySheet(): void {
    this.qtySheet = null;
    this.cdr.markForCheck();
  }

  openCardFromSheet(): void {
    const sheet = this.qtySheet;
    if (!sheet) return;
    this.closeQtySheet();
    this.openCard(sheet.card, sheet.slotKey);
  }

  /** List rows keep single-click-to-open, but never from the click a drag leaves behind. */
  onListRowClick(card: CollectionCardDto): void {
    if (this.suppressTileClick) return;
    this.openCard(card);
  }

  /** Briefly set to the board whose tab just received a card, driving its bump animation. */
  bumpedBoard: 'main' | 'side' | 'maybe' | null = null;
  private boardBumpTimer: ReturnType<typeof setTimeout> | null = null;

  /** Pulses a board tab to acknowledge its count ticking up. */
  private bumpBoardTab(board: 'main' | 'side' | 'maybe'): void {
    this.bumpedBoard = board;
    this.cdr.markForCheck();
    if (this.boardBumpTimer) clearTimeout(this.boardBumpTimer);
    // Must outlast the board-tab bump animation so the class is not removed mid-play.
    this.boardBumpTimer = setTimeout(() => {
      this.bumpedBoard = null;
      this.boardBumpTimer = null;
      this.cdr.markForCheck();
    }, 500);
  }

  /**
   * Animates an add into the target board's tab. With a flight source the card's ghost
   * flies there and the tab bumps as it lands; without one — drag-and-drop, where the drag
   * itself was the motion — the tab just bumps. Both parts quietly skip when there is
   * nowhere to land.
   */
  private flyIntoBoard(flight: FlightSource | undefined, board: 'main' | 'side' | 'maybe'): void {
    const idx = board === 'main' ? 0 : board === 'side' ? 1 : 2;
    const to = visibleRect(this.host.nativeElement.querySelectorAll('.board-tab')[idx]);
    if (!to) return;
    if (!flight) {
      this.bumpBoardTab(board);
      return;
    }
    flyCardGhost({ from: flight.from, to, imageUrl: flight.imageUrl }).then(() =>
      this.bumpBoardTab(board),
    );
  }

  /** The board a deck card lives on, normalized for tab lookups. */
  boardOf(card: CollectionCardDto): 'main' | 'side' | 'maybe' {
    return card.board === 'side' || card.board === 'maybe' ? card.board : 'main';
  }

  /** Briefly true while the commander target (portrait or header button) plays its bump. */
  commanderBumped = false;
  private commanderBumpTimer: ReturnType<typeof setTimeout> | null = null;

  private bumpCommanderTarget(): void {
    this.commanderBumped = true;
    this.cdr.markForCheck();
    if (this.commanderBumpTimer) clearTimeout(this.commanderBumpTimer);
    this.commanderBumpTimer = setTimeout(() => {
      this.commanderBumped = false;
      this.commanderBumpTimer = null;
      this.cdr.markForCheck();
    }, 500);
  }

  /**
   * Commander pick: the card flies to the commander portrait when it is visibly on screen,
   * else to the header Commander button (the search panel replaces the side panel mid-pick,
   * and the collapsed panel keeps the portrait in the DOM with a useless rect — hence the
   * visibility check, not a bare querySelector). No flight source (a drop on the slot) →
   * just the bump.
   */
  private flyToCommander(flight?: FlightSource): void {
    const to =
      visibleRect(this.host.nativeElement.querySelector('.cp-portrait-wrap')) ??
      visibleRect(this.host.nativeElement.querySelector('.tool-btn--cmdr'));
    if (!to) return;
    if (!flight) {
      this.bumpCommanderTarget();
      return;
    }
    flyCardGhost({ from: flight.from, to, imageUrl: flight.imageUrl }).then(() =>
      this.bumpCommanderTarget(),
    );
  }

  onPanelCardAdd(
    event: SearchCopy & {
      isCommanderEligible?: boolean;
      flight?: FlightSource;
    },
  ): void {
    if (this.commanderSearchMode && !event.isCommanderEligible) {
      this.refuseCommander();
      return;
    }
    // A commander pick lands on the commander slot, not the board tab.
    if (!this.commanderSearchMode) {
      this.flyIntoBoard(event.flight, this.activeBoard);
      this.store.dispatch(
        DeckActions.addCard({
          deckId: this.deckId,
          request: {
            oracleId: event.oracleId,
            ...searchCopyCounts(event),
            scryfallId: event.scryfallId,
            board: this.activeBoard,
          },
        }),
      );
      return;
    }
    this.flyToCommander(event.flight);
    // Keep the same Back entry while switching from Find to the chosen card.
    this.commanderSearchMode = false;
    this.showSearchPanel = this.swapMode;
    this.openSidePanel('commander');
    if (this.currentDeck?.commanderOracleId === event.oracleId)
      afterNextRender(() => this.focusChosenCommander(), { injector: this.injector });
    else this.focusCommanderId = event.oracleId;
    this.designateCommander(event);
  }

  addingCommander = false;

  /** Either add is out: both slots wait, so no card is added twice. */
  get commanderBusy(): boolean {
    return this.addingCommander || this.addingPartner;
  }

  /**
   * Adds the card first and names it only once it is in the deck: a refused add leaves the
   * old commander in place, and no deck names a card it does not hold.
   */
  private designateCommander(copy: SearchCopy): void {
    const { oracleId, scryfallId } = copy;
    const deck = this.currentDeck;
    if (!deck || this.commanderBusy) return;
    if (this.inMain(deck, oracleId)) {
      this.setCommander(oracleId);
      return;
    }
    this.addCommanderCard(deck, oracleId, { scryfallId, ...searchCopyCounts(copy) });
  }

  /** Both slots add first. Keep the answer across navigation, never across accounts. */
  private addCommanderCard(
    deck: DeckDetailDto,
    oracleId: string,
    pick: ({ scryfallId: string } & ReturnType<typeof oneCopy>) | { partner: string },
  ): void {
    const second = 'partner' in pick;
    this.addingPartner = second;
    this.addingCommander = !second;
    this.cpSlotDragOver = false;
    this.deckApi
      .addCard(deck.id, { oracleId, ...(second ? { quantity: 1 } : pick), board: 'main' })
      .pipe(takeUntil(this.sessionEnd))
      .subscribe({
        next: (row) => {
          this.addingCommander = this.addingPartner = false;
          this.store.dispatch(DeckActions.addCardSuccess({ deckId: deck.id, card: row }));
          const name = row.cardDetails?.name ?? (second ? pick.partner : 'The card');
          // A page that was left can no longer confirm the choice the card was added for.
          if (
            this.destroyed ||
            this.currentDeck?.id !== deck.id ||
            this.currentDeck.commanderOracleId !== deck.commanderOracleId ||
            this.currentDeck.format !== deck.format
          ) {
            this.focusCommanderId = null;
            // A reader who has left the page needs to know which deck got the card.
            const where = this.destroyed ? deck.name : 'the deck';
            this.toast.error(name + ' was added to ' + where + ', but not made commander.');
          } else if (second) {
            this.designateAdded(name, { secondaryCommanderOracleId: oracleId }, 'second commander');
          } else this.designateAdded(name, this.commanderPatch(oracleId), 'commander');
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.addingCommander = this.addingPartner = false;
          this.focusCommanderId = null;
          this.store.dispatch(
            DeckActions.addCardFailure({ deckId: deck.id, error: describeHttpError(err) }),
          );
          this.cdr.markForCheck();
        },
      });
  }

  /** Naming the second card first swaps the two in one write, so no card holds both slots. */
  private commanderPatch(oracleId: string | null) {
    const deck = this.currentDeck;
    return {
      commanderOracleId: oracleId,
      ...(oracleId && deck?.secondaryCommanderOracleId === oracleId
        ? { secondaryCommanderOracleId: deck.commanderOracleId ?? null }
        : {}),
    };
  }

  onFitRequested(event: { card: CardDto; commanderCard: CardDto }): void {
    const { card, commanderCard } = event;

    const isColorViolation =
      identityViolations(
        card.colorIdentity,
        (this.currentDeck && DeckCommanders.identity(this.currentDeck)) ??
          commanderCard.colorIdentity,
      ).length > 0;

    if (isColorViolation) {
      (this.build?.panel ?? this.searchPanel)?.setSynergyScore(card.oracleId, {
        score: 0,
        reason: `Color identity violation — cannot be played in a ${commanderCard.name} deck.`,
      });
      return;
    }

    this.deck$
      .pipe(
        take(1),
        switchMap((deck) => {
          const deckCardNames = (deck?.cards ?? [])
            .filter(
              (c) =>
                c.cardDetails?.oracleId !== card.oracleId &&
                c.cardDetails?.oracleId !== commanderCard.oracleId,
            )
            .map((c) => c.cardDetails?.name)
            .filter((n): n is string => !!n);

          return this.deckApi.analyzeSynergy({
            commanderOracleId: commanderCard.oracleId,
            commanderName: commanderCard.name,
            commanderText: commanderCard.oracleText,
            cardOracleId: card.oracleId,
            cardName: card.name,
            cardText: card.oracleText,
            deckCardNames,
          });
        }),
        takeUntil(this.destroy$),
        catchError((err) =>
          of({ score: null, reason: describeAiError(err, 'Failed to get synergy score.') }),
        ),
      )
      .subscribe((result) => {
        (this.build?.panel ?? this.searchPanel)?.setSynergyScore(card.oracleId, result);
      });
  }

  addSuggestedCard(event: { oracleId: string; scryfallId: string; flight?: FlightSource }): void {
    // Suggestions always add to the main board, wherever the active tab happens to be.
    this.flyIntoBoard(event.flight, 'main');
    this.store.dispatch(
      DeckActions.addCard({
        deckId: this.deckId,
        request: {
          oracleId: event.oracleId,
          scryfallId: event.scryfallId,
          quantity: 1,
          quantityFoil: 0,
        },
      }),
    );
  }

  removeSuggestedCard(oracleId: string): void {
    this.deck$.pipe(take(1)).subscribe((deck) => {
      const card = deck?.cards.find((c) => c.cardDetails?.oracleId === oracleId);
      if (card)
        this.store.dispatch(
          DeckActions.removeCard({
            deckId: this.deckId,
            // mutation-gate equivalent `card.cardDetails.name`: All three panels emit an oracle ID. A row without details cannot match the find above.
            cardId: card.id,
            name: card.cardDetails?.name,
          }),
        );
    });
  }

  // ---- Card quantity controls --------------------------------

  increment(card: CollectionCardDto): void {
    // No flight for another copy of a card already in the deck — the ghost communicates a
    // card traveling INTO the deck; a count change inside it just gets the tab bump.
    this.bumpBoardTab(this.boardOf(card));
    // Quantities come from the store at dispatch time, not the template binding:
    // the reducer applies updates optimistically, so rapid clicks each read the
    // value the previous click produced instead of racing on a stale snapshot.
    this.deck$.pipe(take(1)).subscribe((deck) => {
      const cur = deck?.cards.find((c) => c.id === card.id) ?? card;
      this.store.dispatch(
        DeckActions.updateCard({
          deckId: this.deckId,
          cardId: card.id,
          request: { quantity: cur.quantity + 1, quantityFoil: cur.quantityFoil },
        }),
      );
    });
  }

  decrement(card: CollectionCardDto): void {
    this.deck$.pipe(take(1)).subscribe((deck) => {
      // Fall back to the binding when the store doesn't know the card (it may not
      // have loaded the deck yet); the store copy wins when both exist.
      const cur = deck?.cards.find((c) => c.id === card.id) ?? card;
      if (this.cardCount(cur) <= 1) {
        this.store.dispatch(
          DeckActions.removeCard({
            deckId: this.deckId,
            cardId: cur.id,
            name: cur.cardDetails?.name,
          }),
        );
      } else if (cur.quantity > 0) {
        this.store.dispatch(
          DeckActions.updateCard({
            deckId: this.deckId,
            cardId: cur.id,
            request: { quantity: cur.quantity - 1, quantityFoil: cur.quantityFoil },
          }),
        );
      } else if (cur.quantityFoil > 0) {
        this.store.dispatch(
          DeckActions.updateCard({
            deckId: this.deckId,
            cardId: cur.id,
            request: { quantity: cur.quantity, quantityFoil: cur.quantityFoil - 1 },
          }),
        );
      } else {
        this.store.dispatch(
          DeckActions.updateCard({
            deckId: this.deckId,
            cardId: cur.id,
            request: {
              quantity: 0,
              quantityFoil: 0,
              quantityEtched: (cur.quantityEtched ?? 0) - 1,
            },
          }),
        );
      }
    });
  }

  freeIncrement(card: CollectionCardDto, colId: string): void {
    const col = this.freeColumns.find((c) => c.id === colId);
    if (col) {
      col.cardIds = [...col.cardIds, card.id];
      this.freeLayoutDirty = true;
    }
    this.increment(card);
    this.cdr.markForCheck();
  }

  freeDecrement(card: CollectionCardDto, colId: string, key?: string): void {
    const last = this.cardCount(card) <= 1;
    for (const col of this.freeColumns) {
      if (!last && col.id !== colId) continue;
      const keyed = key && !last ? Number(key.slice(key.lastIndexOf('/') + 1)) : -1;
      const index = col.cardIds[keyed] === card.id ? keyed : col.cardIds.lastIndexOf(card.id);
      if (index >= 0) this.removeFreeSlot(col, index);
    }
    this.selectedCardSlots.clear();
    this.freeLayoutDirty = true;
    this.decrement(card);
    this.cdr.markForCheck();
  }

  // ---- Card modal --------------------------------------------

  openCard(card: CollectionCardDto, slotKey?: string): void {
    this.selectedCard = card;
    this.modalSlotKey = slotKey ?? null;
    this._modalFlipped = slotKey ? this.flippedCardIds.has(slotKey) : false;
    const cached = this.printings.cached(card.oracleId);
    // A card that names no printing opens on the one its tile shows, not the newest (#1012).
    const shown = (list: PrintingDto[]) => shownPrintingId(list, card.cardDetails);
    this.modalViewScryfallId = card.scryfallId ?? shown(cached ?? []);
    if (!cached) {
      this.printings
        .get(card.oracleId)
        .pipe(takeUntil(this.destroy$))
        .subscribe((printings) => {
          if (this.selectedCard?.oracleId === card.oracleId && !this.modalViewScryfallId)
            this.modalViewScryfallId = shown(printings);
          this.cdr.markForCheck();
        });
    }
    this.cdr.markForCheck();
  }

  closeCard(): void {
    this.selectedCard = null;
    this.modalSlotKey = null;
    this.cdr.markForCheck();
  }

  toggleTileFlip(slotKey: string, _card: CollectionCardDto, event: MouseEvent): void {
    event.stopPropagation();
    if (this.flippedCardIds.has(slotKey)) this.flippedCardIds.delete(slotKey);
    else this.flippedCardIds.add(slotKey);
    if (this.modalSlotKey === slotKey) {
      this._modalFlipped = this.flippedCardIds.has(slotKey);
    }
    this.cdr.markForCheck();
  }

  tileImage(card: CollectionCardDto, slotKey: string): string | null {
    // Tiles render at a few hundred px — the "normal" scan is already larger than
    // that; "large" (672px) only wastes bandwidth here.
    const front = card.cardDetails?.imageUriNormal ?? card.cardDetails?.imageUriLarge ?? null;
    const back = card.cardDetails?.imageUriNormalBack ?? null;
    return this.flippedCardIds.has(slotKey) && back ? back : front;
  }

  /** ~60px list thumbnails need the small scan, not a full card image. */
  thumbImage(card: CollectionCardDto, slotKey: string): string | null {
    const front =
      card.cardDetails?.imageUriSmall ??
      card.cardDetails?.imageUriNormal ??
      card.cardDetails?.imageUriLarge ??
      null;
    const back = card.cardDetails?.imageUriNormalBack ?? null;
    return this.flippedCardIds.has(slotKey) && back ? back : front;
  }

  tileHasBack(card: CollectionCardDto): boolean {
    return !!card.cardDetails?.imageUriNormalBack;
  }

  getAlsoOwnedIds(deck: DeckDetailDto): string[] {
    if (!this.selectedCard) return [];
    return deck.cards
      .filter(
        (c) =>
          c.oracleId === this.selectedCard!.oracleId &&
          c.scryfallId &&
          c.scryfallId !== this.selectedCard!.scryfallId,
      )
      .map((c) => c.scryfallId!);
  }

  typeLine(card: CollectionCardDto): string {
    return card.cardDetails ? buildTypeLine(card.cardDetails) : '';
  }

  // ---- Rename -----------------------------------------------

  startRename(deck: DeckDetailDto): void {
    // The name's double-click reaches here too, past the disabled pencil (MtgEngine#445).
    if (this.offline() || this.rename.busy) return;
    this.rename.reset();
    this.renameDraft = deck.name;
    this.isRenaming = true;
    // Drawn now, inside the tap, so a phone raises its keyboard for the field.
    this.cdr.detectChanges();
    const field = this.host.nativeElement.querySelector<HTMLInputElement>('.rename-input');
    if (!field) return;
    // ngModel writes the name a tick later; it must be there to be selected.
    field.value = deck.name;
    field.focus();
    // Backward, so a long name shows its start.
    field.setSelectionRange(0, field.value.length, 'backward');
    field.scrollLeft = 0;
  }

  /**
   * Saves the draft. The field stays, with what was typed, until the server accepts it
   * (MtgEngine#1091). `left` is a save by blur.
   */
  commitRename(deck: DeckDetailDto, left = false): void {
    if (this.rename.busy) return;
    const name = this.renameDraft.trim();
    if (!name || name === deck.name) {
      this.endRename();
      if (!left) this.focusRenameOpener();
      return;
    }
    this.rename.run(
      name,
      (ticket) => DeckActions.updateDeckMeta({ id: this.deckId, name, ticket }),
      (gone) => {
        if (gone) return;
        const field = this.host.nativeElement.querySelector('.rename-input');
        const here = document.activeElement === field;
        this.endRename();
        if (here) this.focusRenameOpener();
      },
      left,
    );
  }

  /** Not while saving: the answer is on its way, and the typed name must outlive a failure. */
  cancelRename(): void {
    const name = this.renameDraft.trim();
    if (this.rename.busy && !this.rename.release(toldRename(this.toast, name))) return;
    this.endRename();
    this.focusRenameOpener();
  }

  private endRename(): void {
    this.isRenaming = false;
    this.cdr.markForCheck();
  }

  /** After Enter or Escape the field goes, so focus goes back to what opens it. */
  focusRenameOpener(): void {
    this.cdr.detectChanges();
    this.host.nativeElement
      .querySelector<HTMLElement>('.rename-btn, .deck-more-btn')
      ?.focus({ preventScroll: true });
  }

  removeTag(deck: DeckDetailDto, tag: string, press?: MouseEvent): void {
    const at = (deck.tags ?? []).indexOf(tag);
    const tags = (deck.tags ?? []).filter((t) => t !== tag);
    const row = (press?.currentTarget as HTMLElement | undefined)?.closest('.deck-tags-row');
    this.store.dispatch(DeckActions.updateDeckMeta({ id: deck.id, tags }));
    // A keyboard press (detail 0) took its own button away: the next tag's takes the focus,
    // else the one before, else the field. A pointer is left alone, or a phone's keyboard opens.
    if (press?.detail !== 0 || !row) return;
    this.cdr.detectChanges();
    const left = row.querySelectorAll<HTMLElement>('.deck-tag-remove');
    (left[at] ?? left[at - 1] ?? row.querySelector<HTMLElement>('.deck-tag-input'))?.focus();
  }

  /** Tags refused since the field was last sent, and what of them the field was given back. */
  private readonly refusedTags = new Set<string>();
  private restoredTags = '';

  /** A comma ends a tag, so several given back go out again as several. */
  commitTagInput(deck: DeckDetailDto): void {
    const typed = this.tagDraft.split(',').map((t) => t.trim().toLowerCase());
    const added = [...new Set(typed)].filter((t) => t && !(deck.tags ?? []).includes(t));
    this.tagDraft = this.restoredTags = '';
    this.refusedTags.clear();
    if (!added.length) return;
    added.forEach((t) => this.saveTagToHistory(t));
    const tags = [...(deck.tags ?? []), ...added];
    this.sendSave(
      (ticket) => DeckActions.updateDeckMeta({ id: deck.id, tags, ticket }),
      (error, gone) => {
        if (gone) return;
        if (error) {
          this.toast.error(error);
          added.forEach((t) => this.refusedTags.add(t));
        }
        this.giveBackRefusedTags();
      },
    );
  }

  /**
   * Refused tags go back into the field (MtgEngine#1091), except those the deck has by now and
   * unless the reader is typing something else there.
   */
  private giveBackRefusedTags(): void {
    if (this.tagDraft !== this.restoredTags) return;
    this.deck$.pipe(take(1)).subscribe((deck) => {
      const has = deck?.tags ?? [];
      this.restoredTags = [...this.refusedTags].filter((t) => !has.includes(t)).join(', ');
      this.tagDraft = this.restoredTags;
      this.cdr.markForCheck();
    });
  }

  // ---- Detail cover picker ----------------------------------

  openDetailCoverPicker(_deck: DeckDetailDto): void {
    this.showDetailCoverPicker = true;
    this.cdr.markForCheck();
  }

  closeDetailCoverPicker(): void {
    this.showDetailCoverPicker = false;
    this.cdr.markForCheck();
  }

  onDetailCoverSelected(uri: string | null): void {
    this.store.dispatch(DeckActions.updateDeckMeta({ id: this.deckId, coverUri: uri }));
    this.closeDetailCoverPicker();
  }

  // ---- Format / Commander -------------------------------------------------

  showFormatMenu = false;
  showCommanderPicker = false;
  cpSlotDragOver = false;
  commanderSearchMode = false;
  aiBuilding = false;
  aiBuildResult: {
    cardsAdded: number;
    sideboardAdded: number;
    maybeboardAdded: number;
    cardsSkipped: number;
  } | null = null;
  aiBuildError: string | null = null;
  aiBuildBracket = 3;
  aiBuildPrice = 'any';
  aiBuildSideboard = false;
  aiBuildMaybeboard = false;

  notesDraft = '';
  /** The notes last taken from the server; a draft still equal to them was not typed in. */
  private serverNotes: string | null = null;
  /** The reader's notes and the server's both changed: the draft stays, and the page says so. */
  notesConflict = false;
  /** A saved copy is read-only: leaving the box sends nothing until the latest arrive. */
  get notesConflictWords(): string {
    const changed = 'These notes changed on another device. ';
    return (
      changed +
      (this.notice.holding()
        ? 'Yours are not saved yet.'
        : 'Yours replace them when you leave this box.')
    );
  }
  readonly needsReason = needsReason;
  readonly needsReasonId = NEEDS_CONNECTION_ID;

  /** The text last sent to be saved, until the server's notes show it. */
  private sentNotes: string | null = null;
  /** Typed text left in the box while the deck was held: saved once the real read is in. */
  private leftUnsaved = false;
  /** A save of the notes waits for its answer: a read may predate it. */
  private notesSaving = false;

  private takeNotes(next: string): void {
    if (next === this.serverNotes) return;
    // A saved copy may be older than the last save: it says nothing once notes are in.
    if (this.notice.cutOff() && this.serverNotes !== null) return;
    const own = next === this.sentNotes;
    if (own) this.sentNotes = null;
    if (this.serverNotes === null || (!own && this.notesDraft === this.serverNotes))
      this.notesDraft = next;
    this.notesConflict = !own && this.notesDraft !== next;
    this.serverNotes = next;
    this.cdr.markForCheck();
  }

  toggleFormatMenu(): void {
    this.showFormatMenu = !this.showFormatMenu;
    this.cdr.markForCheck();
    if (this.showFormatMenu) {
      afterNextRender(() => this.placeFormatMenu(), { injector: this.injector });
    }
  }

  /** Keep every choice inside the visible part of the Rules drawer. */
  private placeFormatMenu(): void {
    const menu = this.host.nativeElement.querySelector<HTMLElement>('#format-menu');
    const wrap = menu?.parentElement;
    if (!menu || !wrap) return;
    const anchor = wrap.getBoundingClientRect();
    const safe = safeAreaBox(document);
    safe.top = Math.max(safe.top, navBarBottom(document));
    const body = wrap.closest('.side-panel-body')!;
    const bounds = body.getBoundingClientRect();
    safe.left = Math.max(safe.left, bounds.left);
    safe.right = Math.min(safe.right, bounds.left + body.clientWidth);
    safe.top = Math.max(safe.top, bounds.top);
    safe.bottom = Math.min(safe.bottom, bounds.top + body.clientHeight);
    // offset sizes: the entry animation scales the box it draws.
    const size = { width: menu.offsetWidth, height: menu.offsetHeight };
    const at = placeMenu(anchor, size, safe, { cover: true });
    const height = Math.min(size.height, at.maxHeight);
    const top = at.bottom === null ? at.top : at.bottom - height;
    Object.assign(menu.style, {
      left: `${at.left - anchor.left}px`,
      right: 'auto',
      top: `${top - anchor.top}px`,
      maxWidth: `${at.maxWidth}px`,
      maxHeight: `${height}px`,
    });
  }

  setFormat(format: string | null): void {
    this.showFormatMenu = false;
    // The Commander drawer goes with its format, and the rules drawer with the last format.
    const gone =
      (this.sideTab === 'commander' && this.hasCommander && !hasCommanders(format)) ||
      (this.sideTab === 'rules' && !format);
    if (gone) this.closeDrawer(this.sideTab);
    // Only the format travels: whether the commanders stay is one server rule, the same for
    // the deck list's format modal (Commander and Brawl keep them, every other format clears).
    this.store.dispatch(DeckActions.updateDeckMeta({ id: this.deckId, format }));
    this.cdr.markForCheck();
  }

  setCommander(oracleId: string | null): void {
    this.showCommanderPicker = false;
    this.store.dispatch(
      DeckActions.updateDeckMeta({ id: this.deckId, ...this.commanderPatch(oracleId) }),
    );
    this.cdr.markForCheck();
  }

  // These three run from listeners in this component's own template (the Remove button and the
  // dialog's outputs), and Angular marks an OnPush view dirty for those: no markForCheck.
  /** Remove only opens the question: one tap must not take the commander off the deck. */
  askRemoveCommander(card: CollectionCardDto): void {
    this.removingPartner = false;
    this.removeCommanderTarget = card;
  }

  removingPartner = false;

  askRemovePartner(): void {
    const id = this.currentDeck?.secondaryCommanderOracleId;
    this.removeCommanderTarget = this.currentDeck?.cards.find((c) => c.oracleId === id) ?? null;
    this.removingPartner = true;
  }

  confirmRemoveCommander(): void {
    this.removeCommanderTarget = null;
    const partner = this.removingPartner;
    if (partner) this.setSecondaryCommander(null);
    else this.setCommander(null);
    // The button that asked is gone with its card.
    const next = partner
      ? ['app-secondary-commander input', '.cp-portrait-wrap .change']
      : ['.cp-portrait-wrap button.cp-portrait'];
    afterNextRender(
      () =>
        next
          .map((s) => this.host.nativeElement.querySelector<HTMLElement>('.side-panel ' + s))
          .find((el) => el)
          ?.focus(),
      { injector: this.injector },
    );
  }

  cancelRemoveCommander(): void {
    this.removeCommanderTarget = null;
  }

  addingPartner = false;

  choosePartner(card: CardDto): void {
    const deck = this.currentDeck;
    if (!deck || this.commanderBusy || card.oracleId === deck.secondaryCommanderOracleId) return;
    if (this.inMain(deck, card.oracleId)) {
      this.setSecondaryCommander(card.oracleId);
      return;
    }
    this.addCommanderCard(deck, card.oracleId, { partner: card.name });
  }

  /** A refusal here leaves a card the reader did not add by hand, so it says so. */
  private designateAdded(
    name: string,
    patch: { commanderOracleId?: string | null; secondaryCommanderOracleId?: string | null },
    role: string,
  ): void {
    this.sendSave(
      (ticket) => DeckActions.updateDeckMeta({ id: this.deckId, ...patch, ticket }),
      (error, gone) => {
        if (error && !gone)
          this.toast.error(name + ' was added to the deck, but not made ' + role + ': ' + error);
      },
    );
  }

  private inMain(deck: DeckDetailDto | null, oracleId: string) {
    return deck?.cards.some((row) => row.oracleId === oracleId && (row.board ?? 'main') === 'main');
  }

  setSecondaryCommander(oracleId: string | null): void {
    this.store.dispatch(
      DeckActions.updateDeckMeta({ id: this.deckId, secondaryCommanderOracleId: oracleId }),
    );
  }
  saveNotes(): void {
    // Leaving the box unedited writes nothing: stored text over the limit would be refused.
    if (this.notesDraft === (this.currentDeck?.notes ?? '')) return;
    if (this.sentNotes === null && this.notesDraft === this.serverNotes) return;
    // A saved copy's newer notes are not in yet: the write waits for them.
    if (this.notice.holding()) {
      this.leftUnsaved = true;
      return;
    }
    this.sentNotes = this.notesDraft;
    this.notesConflict = false;
    this.cdr.markForCheck();
    this.store.dispatch(DeckActions.updateDeckMeta({ id: this.deckId, notes: this.notesDraft }));
  }

  onCpSlotDragOver(event: DragEvent, deck: DeckDetailDto): void {
    if (this.commanderBusy) return;
    const hasCommanderCard =
      event.dataTransfer?.types.includes('application/x-commander-card') ?? false;
    const search = event.dataTransfer?.types.includes('application/x-search-card');
    const draggedCard = deck.cards.find((c) => c.id === this.dragCardId);
    if (!search && !hasCommanderCard && !draggedCard) return;
    const eligible =
      hasCommanderCard || DeckCommanders.eligible(draggedCard?.cardDetails, deck.format);
    event.preventDefault();
    if (event.dataTransfer)
      event.dataTransfer.dropEffect = search || hasCommanderCard ? 'copy' : 'move';
    if (this.cpSlotDragOver !== eligible) {
      this.cpSlotDragOver = eligible;
      this.cdr.markForCheck();
    }
  }

  onCpSlotDrop(deck: DeckDetailDto, event: DragEvent): void {
    event.preventDefault();
    this.cpSlotDragOver = false;
    if (this.commanderBusy) return this.onDragEnd();

    const searchCard = this.parseSearchDrag(event);
    if (searchCard) {
      if (!(event.dataTransfer?.types.includes('application/x-commander-card') ?? false)) {
        this.refuseCommander();
        this.cdr.markForCheck();
        return;
      }
      // Dropped onto the commander slot — the drag was the motion, so just bump the slot.
      this.flyToCommander();
      this.designateCommander(searchCard);
      return;
    }

    if (this.dragCardId) {
      const card = deck.cards.find((c) => c.id === this.dragCardId);
      if (card && this.eligibleCommanders(deck).some((c) => c.id === card.id)) {
        this.setCommander(card.oracleId);
      } else if (card) this.refuseCommander();
      this.onDragEnd();
    }
    this.cdr.markForCheck();
  }

  aiBuildDeck(deck: DeckDetailDto): void {
    if (!deck.commanderOracleId || this.aiBuilding) return;
    this.aiBuilding = true;
    this.aiBuildResult = null;
    this.aiBuildError = null;
    this.cdr.markForCheck();
    this.deckApi
      .aiBuildDeck(
        deck.id,
        deck.commanderOracleId,
        this.aiBuildBracket,
        this.aiBuildPrice,
        this.aiBuildSideboard,
        this.aiBuildMaybeboard,
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (result) => {
          this.aiBuilding = false;
          this.aiBuildResult = result;
          this.store.dispatch(DeckActions.loadDeck({ id: deck.id }));
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.aiBuilding = false;
          this.aiBuildError = describeAiError(err, 'Build failed. Please try again.');
          this.cdr.markForCheck();
        },
      });
  }

  /** Cards the deck's format allows as primary commander. */
  // Legality / power-level derivations live in DeckLegalityService (pure, cached, tested);
  // these thin delegates keep the template bindings unchanged.
  eligibleCommanders(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.eligibleCommanders(deck);
  }

  commanderCard(deck: DeckDetailDto): CollectionCardDto | null {
    return this.legality.commanderCard(deck);
  }

  notLegalInCommander(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.notLegalInCommander(deck);
  }

  commanderProblem(deck: DeckDetailDto): string | null {
    return this.legality.commanderProblem(deck);
  }

  notLegalNote(card: CollectionCardDto, deck: DeckDetailDto): string {
    return this.legality.notLegalNote(card, deck);
  }

  gameChangerCards(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.gameChangerCards(deck);
  }

  gameChangerNames(deck: DeckDetailDto): string {
    return this.legality.gameChangerNames(deck);
  }

  extraTurnCards(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.extraTurnCards(deck);
  }

  mldCards(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.mldCards(deck);
  }

  hasChainingExtraTurns(deck: DeckDetailDto): boolean {
    return this.legality.hasChainingExtraTurns(deck);
  }

  commanderBracket(deck: DeckDetailDto): number {
    return this.legality.commanderBracket(deck);
  }

  mldCardNames(deck: DeckDetailDto): string {
    return this.legality.mldCardNames(deck);
  }

  extraTurnCardNames(deck: DeckDetailDto): string {
    return this.legality.extraTurnCardNames(deck);
  }

  bracketInfoOpen = false;

  toggleBracketInfo(e: MouseEvent): void {
    e.stopPropagation();
    this.bracketInfoOpen = !this.bracketInfoOpen;
  }

  singletonViolations(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.singletonViolations(deck);
  }

  totalOracleCount(card: CollectionCardDto, deck: DeckDetailDto): number {
    return this.legality.totalOracleCount(card, deck);
  }

  colorIdentityViolations(deck: DeckDetailDto): CollectionCardDto[] {
    return this.legality.colorIdentityViolations(deck);
  }

  /**
   * The format button's accessible name (MtgEngine#92): the name it shows, then what it is,
   * so voice control can say what it sees (WCAG 2.5.3, Label in Name).
   */
  formatButtonName(format: string | null): string {
    return format ? `${formatName(format)} format` : `${formatName(format)}: none chosen`;
  }

  cardViolationType(card: CollectionCardDto, deck: DeckDetailDto): string | null {
    return this.legality.cardViolationType(card, deck);
  }

  gameChangerClass(card: CollectionCardDto, deck: DeckDetailDto): string {
    return this.legality.gameChangerClass(card, deck);
  }

  tagHistory: string[] = [];

  private loadTagHistory(): void {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem('mtg-tag-history') || '[]');
      this.tagHistory = Array.isArray(parsed) ? parsed.filter((t) => typeof t === 'string') : [];
    } catch {
      this.tagHistory = [];
    }
  }

  private saveTagToHistory(tag: string): void {
    this.tagHistory = [...new Set([tag, ...this.tagHistory])].slice(0, 200);
    localStorage.setItem('mtg-tag-history', JSON.stringify(this.tagHistory));
  }
}

interface SearchCopy {
  oracleId: string;
  scryfallId: string;
  foil?: boolean;
  etched?: boolean;
}

function searchCopyCounts(copy: SearchCopy) {
  return oneCopy(copy.foil ? 'foil' : copy.etched ? 'etched' : 'nonfoil');
}
