import { loadFailure } from '../../utils/http-error.utils';
import { CardCommunityComponent } from '../card-community/card-community.component';
import { computed, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { OwnedCardBadgeComponent } from '../owned-card-badge/owned-card-badge.component';
import {
  Component,
  ElementRef,
  Input,
  Output,
  EventEmitter,
  HostListener,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  OnDestroy,
  OnChanges,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { CommonModule } from '@angular/common';
import {
  BRAWL_LEGALITY_KEY,
  CardDto,
  CardPricesDto,
  CardType,
  CollectionCardDto,
  PrintingDto,
  RulingDto,
} from '../../models/card.models';
import { CardHistoryPanelComponent } from '../card-history-panel/card-history-panel.component';
import { CardPricesPanelComponent } from '../card-prices-panel/card-prices-panel.component';
import { CardPrintingsComponent } from '../card-printings/card-printings.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { buildTypeLine } from '../../utils/card.utils';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { FinishCounts } from '../../models/card-finishes';
import { CountTabComponent } from '../count-tab/count-tab.component';
import { CardFinish } from '../../models/collection.models';
import { CardApiService } from '../../services/card-api.service';
import { ToBodyDirective } from '../../shared/to-body.directive';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { ScrollEdgesDirective } from '../../directives/scroll-edges.directive';
import { InViewDirective } from '../../shared/in-view.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { PrintingsService } from '../../services/printings.service';
import { cardArtWindow } from '../../shared/fly-card';
import { SelectMenuComponent } from '../select-menu/select-menu.component';
import {
  FINISH_PRICE,
  FinishChoices,
  heldRow,
  ModalPricePipe,
  movedSince,
  PriceDelta,
  priceWhenAdded,
  startingFinish,
} from './card-modal-price.pipe';
import { CardLens, lensOver } from './card-lens';
import { keepPlace } from './card-modal-place';
import {
  clampSize,
  currentViewport,
  ModalBox,
  openingBox,
  refitBox,
  UserGeometry,
} from './card-modal-geometry';

let nextTitleId = 0;

type InfoTab = 'details' | 'rulings' | 'prices' | 'history' | 'extra';
type InfoTabItem = { key: InfoTab; label: string };

@Component({
  selector: 'app-card-modal',
  standalone: true,
  imports: [
    LoadErrorComponent,
    CardCommunityComponent,
    OwnedCardBadgeComponent,
    CountTabComponent,
    CommonModule,
    ManaCostComponent,
    OracleSymbolsPipe,
    ModalPricePipe,
    CardHistoryPanelComponent,
    CardPricesPanelComponent,
    CardPrintingsComponent,
    SetIconComponent,
    SelectMenuComponent,
    DialogFocusDirective,
    TabKeysDirective,
    InViewDirective,
    ScrollEdgesDirective,
  ],
  templateUrl: './card-modal.component.html',
  styleUrls: ['./card-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Re-parent to <body> so the fixed overlay escapes .detail-body's stacking context and
  // paints above the app header instead of behind it.
  hostDirectives: [ToBodyDirective],
})
export class CardModalComponent implements OnChanges, OnDestroy {
  /** The title bar's card name labels the dialog. */
  readonly titleId = `card-modal-title-${nextTitleId++}`;
  /** `$bp-nav`: below it the portrait title pans, so it takes focus (see the template). */
  readonly breakpoints = inject(BreakpointsService);
  /** Only a sideways phone projects the copy controls into the scrolling info column. */
  readonly sideways = computed(
    () => this.breakpoints.isShortLandscape() && this.breakpoints.isTouch(),
  );
  @Input() commanderOracleId: string | null = null;
  @Input() card: CardDto | null = null;
  private readonly printingsApi = inject(PrintingsService);
  private given: PrintingDto[] = [];

  /** The host's list; after a Try again here, the one that load brought. */
  @Input() set printings(list: PrintingDto[]) {
    this.given = list;
  }
  get printings(): PrintingDto[] {
    if (this.given.length || !this.card) return this.given;
    return this.printingsApi.cached(this.card.oracleId) ?? this.given;
  }

  /** Cards whose retry is out: one that hangs must not hold the next card's button. */
  private readonly retrying = new Set<string>();

  get printingsLoading(): boolean {
    return !!this.card && this.retrying.has(this.card.oracleId);
  }

  /** The list arrived, empty or not. */
  get printingsKnown(): boolean {
    return !!this.card && !!this.printingsApi.cached(this.card.oracleId);
  }

  get printingsFailed(): { message: string } | null {
    return this.printings.length || !this.card
      ? null
      : this.printingsApi.failure(this.card.oracleId);
  }

  loadPrintings(oracleId: string): void {
    this.retrying.add(oracleId);
    this.printingsApi.get(oracleId).subscribe(() => {
      this.retrying.delete(oracleId);
      this.cdr.markForCheck();
    });
  }

  /** Two-way: which printing is being viewed. */
  @Input() viewedScryfallId: string | null = null;
  @Output() viewedScryfallIdChange = new EventEmitter<string | null>();

  /** Two-way: whether the back face is showing. */
  @Input() flipped = false;
  @Output() flippedChange = new EventEmitter<boolean>();

  @Output() closed = new EventEmitter<void>();

  /** Optional: scryfallId of the card entry the user owns (shows gold "Owned" banner). */
  @Input() primaryScryfallId: string | null = null;
  /** Optional: scryfallIds of other printings the user also owns (shows blue "Owned" banner). */
  @Input() alsoOwnedIds: string[] = [];

  /**
   * Optional: the copies of this card, per finish, that the host counts (owned in a
   * collection, in the deck on a deck) — a compact count tab beside the name (MtgEngine#635).
   */
  @Input() countRow: FinishCounts | null = null;
  /** Where those copies are, read after their split ("in deck"); owned copies need none. */
  @Input() countWhere = '';

  /**
   * Optional: the collection/deck entry this card was opened from. Supplies when it was
   * added and what it cost then, which the Details tab compares against today's price.
   */
  @Input() ownedEntry: CollectionCardDto | null = null;
  /** A deck row that pins no printing means the default one, not whichever is viewed. */
  @Input() unpinnedIsDefault = false;

  /**
   * Optional: label for a host-provided extra info tab (projected via [info-tab]),
   * e.g. a collection's Notes. Details and Rulings tabs are always present.
   */
  @Input() infoTabLabel: string | null = null;

  /** Which info tab is showing; snaps back to details when the card changes. */
  infoTab: InfoTab = 'details';

  /** The tab panel's id; each tab names it in aria-controls. */
  readonly panelId = `${this.titleId}-panel`;
  tabId(tab: InfoTab): string {
    return `${this.titleId}-tab-${tab}`;
  }

  private infoTabsMemo: { rulings: number; label: string | null; value: InfoTabItem[] } | null =
    null;

  /** The tab strip: the four card tabs, the ruling count, and the host's tab when it has one. */
  get infoTabs(): InfoTabItem[] {
    const rulings = this.rulings.length;
    const label = this.infoTabLabel;
    const m = this.infoTabsMemo;
    if (m && m.rulings === rulings && m.label === label) return m.value;
    const value: InfoTabItem[] = [
      { key: 'details', label: 'Details' },
      { key: 'rulings', label: rulings ? `Rulings (${rulings})` : 'Rulings' },
      { key: 'prices', label: 'Prices' },
      { key: 'history', label: 'History' },
    ];
    if (label) value.push({ key: 'extra', label });
    this.infoTabsMemo = { rulings, label, value };
    return value;
  }

  @Input() isGameChanger = false;
  /** Set to false to suppress the full-screen backdrop overlay (e.g. when the modal is embedded
   *  in a panel and click-outside is handled by the parent). */
  @Input() showOverlay = true;
  @Input() isBanned = false;

  /** Position and size, managed here (card-modal-geometry.ts): centred on open, then re-fit. */
  box: ModalBox = openingBox(currentViewport());
  isDragging = false;
  isResizing = false;
  /** Set by the first real move of a drag or a corner resize; a browser resize keeps them. */
  private readonly userGeometry: UserGeometry = {};
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private resizeStartX = 0;
  private resizeStartY = 0;
  private resizeStartW = 0;
  private resizeStartH = 0;

  rulings: RulingDto[] = [];
  rulingsLoading = false;
  rulingsFailed: { message: string } | null = null;
  private rulingsCache = new Map<string, RulingDto[]>();
  private rulingsRequest?: Subscription;

  /** The magnifier over the art; null while no mouse is on it. */
  lens: CardLens | null = null;
  private lensArt: HTMLImageElement | null = null;

  /**
   * True once a close has been requested: the template adds `.is-closing`, which plays the
   * exit animation, and only after it finishes do we emit `closed` so the parent unmounts us.
   * Driving it here (rather than Angular's :leave) keeps the exit reliable despite the host
   * being re-parented to <body> by ToBodyDirective, which was cancelling the :leave.
   */
  closing = false;

  /**
   * True once half the title bar's name has scrolled out of the sheet. At large text the title
   * bar scrolls with the sheet, and a compact bar with the name, the Added chip and a close
   * button takes its place (MtgEngine#490, #1013); the stylesheet decides where that applies.
   * The name is the title bar's first line, so the close button has not left before it.
   */
  titleOut = false;

  @ViewChild('titleClose') private titleClose?: ElementRef<HTMLButtonElement>;
  @ViewChild('barClose') private barClose?: ElementRef<HTMLButtonElement>;

  /** Bound to the title name's (inViewChange); a template listener marks this view for check. */
  onTitleInView(inView: boolean): void {
    // Only one of the two Close buttons is shown at a time, so focus on the one that is going
    // moves to the one that is coming, once it can take it. Where no bar is drawn, the
    // title's button stays and the bar's refuses the focus.
    const [from, to] = inView ? [this.barClose, this.titleClose] : [this.titleClose, this.barClose];
    const held = !!from && document.activeElement === from.nativeElement;
    this.titleOut = !inView;
    if (!held) return;
    this.cdr.detectChanges();
    to?.nativeElement.focus({ preventScroll: true });
  }

  /** Must match the .card-modal.is-closing animation duration in the SCSS. */
  private static readonly CLOSE_MS = 240;

  constructor(
    private gameApi: CardApiService,
    private host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef,
  ) {}

  private readonly place = keepPlace();

  /**
   * Screen rect of the card's art window (not the whole frame), for callers that fly a
   * ghost of the artwork (e.g. add-to-deck).
   */
  artRect(): DOMRect | null {
    const img = this.host.nativeElement.querySelector('.modal-card-img');
    return img ? cardArtWindow(img.getBoundingClientRect()) : null;
  }

  /** The artwork image for that ghost; falls back to the full card when no crop exists. */
  get artImageUrl(): string | null {
    return this.card?.imageUriArtCrop ?? this.modalImage;
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The host drops its tab with the last copy. If that tab was selected, the strip would have
    // no selected tab and so no Tab stop, and the panel would name a tab that is gone.
    if (!this.infoTabLabel && this.infoTab === 'extra') this.infoTab = 'details';
    // Another picture under a resting pointer: the lens waits for the next move.
    if (changes['card'] || changes['viewedScryfallId'] || changes['flipped']) this.hideLens();
    if (changes['card']) {
      this.rulingsFailed = null;
      this.rulingsRequest?.unsubscribe();
      this.rulingsLoading = false;
      this.infoTab = 'details';
      this.chosenFinish = null;
      const oracleId = this.card?.oracleId;
      if (!oracleId) {
        this.rulings = [];
        return;
      }
      if (this.rulingsCache.has(oracleId)) {
        this.rulings = this.rulingsCache.get(oracleId)!;
        return;
      }
      this.loadRulings(oracleId);
    }
  }

  loadRulings(oracleId: string): void {
    this.rulingsLoading = true;
    this.rulings = [];
    this.cdr.markForCheck();
    this.rulingsRequest = this.gameApi.getCardRulings(oracleId).subscribe({
      next: (r) => {
        this.rulingsFailed = null;
        this.rulingsCache.set(oracleId, r);
        this.rulings = r;
        this.rulingsLoading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.rulingsFailed = loadFailure(err);
        this.rulingsLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  /**
   * The window re-fits whenever the browser window changes size (MtgEngine#423): rotation,
   * a fold, a desktop resize. Without it the close button ended up past the edge of the glass.
   * A host listener marks this OnPush view for check itself.
   */
  @HostListener('window:resize')
  onWindowResize(): void {
    this.hideLens();
    this.box = refitBox(currentViewport(), this.userGeometry);

    const restore = this.place.turn();
    requestAnimationFrame(() => {
      const sideways = this.sideways();
      const turned = sideways !== this.wasSideways;
      this.wasSideways = sideways;
      restore(turned ? this.infoTab !== 'details' : null);
    });
  }

  private wasSideways = this.sideways();

  // ---- Derived card data ----------------------------------------------

  // The template reads currentPrinting/effectiveCard 20+ times per change-detection
  // pass; without memoization each read was a linear scan plus (for effectiveCard) a
  // fresh object whose new identity forced child bindings to re-render every pass.
  private printingMemo: {
    printings: PrintingDto[];
    id: string | null;
    value: PrintingDto | undefined;
  } | null = null;

  get currentPrinting(): PrintingDto | undefined {
    const m = this.printingMemo;
    if (m && m.printings === this.printings && m.id === this.viewedScryfallId) return m.value;
    const value = this.printings.find((p) => p.scryfallId === this.viewedScryfallId);
    this.printingMemo = { printings: this.printings, id: this.viewedScryfallId, value };
    return value;
  }

  private effectiveMemo: {
    card: CardDto | null;
    printing: PrintingDto | undefined;
    value: CardDto | null;
  } | null = null;

  /** Base card merged with printing-specific overrides. */
  get effectiveCard(): CardDto | null {
    const p = this.currentPrinting;
    const m = this.effectiveMemo;
    if (m && m.card === this.card && m.printing === p) return m.value;
    let value: CardDto | null;
    if (!this.card) value = null;
    else if (!p) value = this.card;
    else
      value = {
        ...this.card,
        oracleText: p.oracleText ?? this.card.oracleText,
        flavorText: p.flavorText ?? null,
        artist: p.artist ?? this.card.artist,
        manaCost: p.manaCost ?? this.card.manaCost,
        setCode: p.setCode ?? this.card.setCode,
      };
    this.effectiveMemo = { card: this.card, printing: p, value };
    return value;
  }

  /** Use the base card only when no printing is selected. A null price belongs to that printing. */
  get currentPrices(): CardPricesDto | null {
    return (this.currentPrinting ?? this.card)?.prices ?? null;
  }

  /** The open entry's copies, when they are of the printing on view (`heldRow`). */
  get heldCopies(): CollectionCardDto | null {
    const unpinned = this.unpinnedIsDefault ? this.card : null;
    return heldRow(this.ownedEntry, this.viewedScryfallId, this.currentPrinting, unpinned);
  }

  // ---- Price movement since the card was added -------------------------

  private chosenFinish: CardFinish | null = null;

  get priceFinish(): CardFinish {
    const offered = this.priceFinishes.map((f) => f.value);
    return startingFinish(this.chosenFinish, offered, this.heldCopies, this.currentPrices);
  }
  set priceFinish(finish: CardFinish) {
    this.chosenFinish = finish;
  }

  private readonly finishChoices = new FinishChoices();

  get priceFinishes() {
    return this.finishChoices.of(this.currentPrinting?.finishes, this.heldCopies);
  }
  get priceAtAdd(): number | null {
    return priceWhenAdded(this.heldCopies, this.priceFinish);
  }
  private deltaMemo: {
    entry: CollectionCardDto | null;
    prices: CardPricesDto | null;
    finish: string;
    value: PriceDelta | null;
  } | null = null;

  /**
   * Today's price against the price when this copy was added. Null when the card was
   * not opened from a collection, the entry predates price tracking, or the printing
   * has no current price — all cases where a comparison would be invented.
   */
  get priceDelta(): PriceDelta | null {
    const entry = this.heldCopies;
    const prices = this.currentPrices;
    const m = this.deltaMemo;
    if (m && m.entry === entry && m.prices === prices && m.finish === this.priceFinish)
      return m.value;

    const now = prices?.[FINISH_PRICE[this.priceFinish]] ?? null;
    const value = movedSince(this.priceAtAdd, now);
    this.deltaMemo = { entry, prices, finish: this.priceFinish, value };
    return value;
  }

  /**
   * Changes whenever this card's stored copies or pinned printing do, so the History tab
   * refetches after a change made from inside the modal. A plain string, not an object:
   * Angular propagates it to the child only when the value actually differs, so a card
   * sitting still costs nothing.
   *
   * The host store updates optimistically and then again when the server value
   * reconciles, so this fires twice on a change — the second is what guarantees the tab
   * ends up showing the event even if the write was slow.
   */
  get historyReloadKey(): string {
    const row = this.countRow;
    return `${row?.quantity ?? 0}:${row?.quantityFoil ?? 0}:${this.ownedEntry?.quantityEtched ?? 0}:${this.ownedEntry?.scryfallId ?? ''}`;
  }

  get hasBack(): boolean {
    const p = this.currentPrinting;
    return !!(p?.imageUriNormalBack ?? this.card?.imageUriNormalBack);
  }

  private readonly failedImages = new Set<string>();

  onImageError(): void {
    const image = this.modalImage;
    if (image) this.failedImages.add(image);
    this.hideLens();
  }

  get modalImage(): string | null {
    const p = this.currentPrinting;
    const front =
      p?.imageUriLarge ??
      p?.imageUriNormal ??
      this.card?.imageUriLarge ??
      this.card?.imageUriNormal ??
      null;
    const back = p?.imageUriNormalBack ?? this.card?.imageUriNormalBack ?? null;
    const image = this.flipped && back ? back : front;
    return image && !this.failedImages.has(image) ? image : null;
  }

  /** Active face name — handles DFC "Front // Back" format. */
  get displayName(): string {
    const name = this.card?.name ?? '';
    if (!this.hasBack) return name;
    const parts = name.split(' // ');
    return this.flipped && parts.length > 1 ? parts[1] : parts[0];
  }

  /**
   * The name up to its last word, and that word. The title draws the last word and the count
   * tab together, so a long name wraps a word down with the tab, never the tab alone.
   */
  get nameLead(): string {
    const name = this.displayName;
    return name.slice(0, name.lastIndexOf(' ') + 1);
  }

  get nameTail(): string {
    const name = this.displayName;
    return name.slice(name.lastIndexOf(' ') + 1);
  }

  /** Active face oracle text — handles DFC split. */
  get displayOracleText(): string | null {
    const text = this.effectiveCard?.oracleText ?? null;
    if (!text || !this.hasBack) return text;
    const parts = text.split('\n//\n');
    return this.flipped && parts.length > 1 ? parts[1] : parts[0];
  }

  get typeLine(): string {
    const c = this.effectiveCard;
    return c ? buildTypeLine(c) : '';
  }

  get isLand(): boolean {
    return this.effectiveCard?.cardTypes.includes(CardType.Land) ?? false;
  }

  readonly FORMAT_ORDER = [
    { key: 'standard', label: 'Standard' },
    { key: 'pioneer', label: 'Pioneer' },
    { key: 'modern', label: 'Modern' },
    { key: 'legacy', label: 'Legacy' },
    { key: 'vintage', label: 'Vintage' },
    { key: 'commander', label: 'Commander' },
    { key: 'oathbreaker', label: 'Oathbreaker' },
    { key: 'pauper', label: 'Pauper' },
    { key: 'explorer', label: 'Explorer' },
    { key: 'historic', label: 'Historic' },
    { key: 'alchemy', label: 'Alchemy' },
    { key: BRAWL_LEGALITY_KEY, label: 'Brawl' },
    { key: 'brawl', label: 'Brawl (Arena, 100 cards)' },
  ];

  get hasLegalities(): boolean {
    const leg = this.card?.legalities;
    return !!leg && Object.keys(leg).length > 0;
  }

  private formatsMemo: {
    card: CardDto | null;
    legal: { label: string; status: string }[];
    illegal: { label: string; status: string }[];
  } | null = null;

  private formats(): NonNullable<typeof this.formatsMemo> {
    if (this.formatsMemo?.card === this.card) return this.formatsMemo;
    const leg = this.card?.legalities ?? {};
    const all = this.FORMAT_ORDER.map((f) => ({
      label: f.label,
      status: leg[f.key] ?? 'not_legal',
    }));
    this.formatsMemo = {
      card: this.card,
      legal: all.filter((f) => f.status !== 'not_legal'),
      illegal: all.filter((f) => f.status === 'not_legal'),
    };
    return this.formatsMemo;
  }

  get legalFormats(): { label: string; status: string }[] {
    return this.formats().legal;
  }

  get illegalFormats(): { label: string; status: string }[] {
    return this.formats().illegal;
  }

  // ---- User actions ---------------------------------------------------

  close(): void {
    // Play the exit animation first, then tell the parent to unmount. Guard re-entry so a
    // second click (or Escape during the fade) doesn't stack timers.
    if (this.closing) return;
    this.closing = true;
    setTimeout(() => this.closed.emit(), CardModalComponent.CLOSE_MS);
  }

  selectPrinting(p: PrintingDto): void {
    this.viewedScryfallId = p.scryfallId;
    this.viewedScryfallIdChange.emit(p.scryfallId);
    this.flipped = false;
    this.flippedChange.emit(false);
  }

  /** A printing's own flip: view that printing's back, or turn the viewed one over. */
  flipToPrintingBack(p: PrintingDto): void {
    if (this.viewedScryfallId === p.scryfallId) {
      this.flipped = !this.flipped;
      this.flippedChange.emit(this.flipped);
    } else {
      this.viewedScryfallId = p.scryfallId;
      this.viewedScryfallIdChange.emit(p.scryfallId);
      this.flipped = true;
      this.flippedChange.emit(true);
    }
  }

  toggleFlip(): void {
    this.flipped = !this.flipped;
    this.flippedChange.emit(this.flipped);
  }

  /** A finger covers what it points at, and its tap would leave the lens behind: mouse only. */
  onArtPointerMove(e: PointerEvent): void {
    if (e.pointerType === 'touch' || this.isResizing) return;
    this.lensArt = e.target as HTMLImageElement;
    this.lens = lensOver(e, this.lensArt.getBoundingClientRect(), currentViewport());
    // Scroll does not bubble, so one capturing listener hears the column, the body and the sheet.
    document.addEventListener('scroll', this.onScrollUnderLens, true);
  }

  /**
   * A scroll that carries the art moves it from under a lens placed on the screen. The
   * information column beside it does not, and its event can come 100 ms after a focus call.
   */
  private readonly onScrollUnderLens = (e: Event): void => {
    if ((e.target as Node).contains(this.lensArt)) this.hideLens();
  };

  hideLens(): void {
    this.lens = null;
    document.removeEventListener('scroll', this.onScrollUnderLens, true);
    this.cdr.markForCheck();
  }

  // ---- Drag / resize --------------------------------------------------

  onDragStart(e: MouseEvent): void {
    this.isDragging = true;
    this.dragOffsetX = e.clientX - this.box.x;
    this.dragOffsetY = e.clientY - this.box.y;
    this.attachMoveListener();
    e.preventDefault();
  }

  onResizeStart(e: MouseEvent): void {
    this.isResizing = true;
    this.resizeStartX = e.clientX;
    this.resizeStartY = e.clientY;
    this.resizeStartW = this.box.width;
    this.resizeStartH = this.box.height;
    this.attachMoveListener();
    e.preventDefault();
    e.stopPropagation();
  }

  // The move listener exists only between mousedown and mouseup. A permanent
  // document:mousemove host listener ran change detection for the whole app on
  // every pointer movement while the modal was open.
  private readonly onDocMouseMove = (e: MouseEvent): void => {
    if (this.isDragging) {
      const [x, y] = [e.clientX - this.dragOffsetX, e.clientY - this.dragOffsetY];
      this.userGeometry.place = { x: Math.max(0, x), y: Math.max(0, y) };
      this.box = { ...this.box, ...this.userGeometry.place };
    }
    if (this.isResizing) {
      const d = (e.clientX - this.resizeStartX + (e.clientY - this.resizeStartY)) / 2;
      const v = currentViewport();
      const [width, height] = clampSize(this.resizeStartW + d, this.resizeStartH + d, v);
      this.userGeometry.size = { width, height };
      this.box = { ...this.box, ...this.userGeometry.size };
    }
    this.cdr.markForCheck();
  };

  private attachMoveListener(): void {
    document.addEventListener('mousemove', this.onDocMouseMove);
  }

  private detachMoveListener(): void {
    document.removeEventListener('mousemove', this.onDocMouseMove);
  }

  @HostListener('document:mouseup')
  onMouseUp(): void {
    if (this.isDragging || this.isResizing) this.detachMoveListener();
    this.isDragging = false;
    this.isResizing = false;
  }

  ngOnDestroy(): void {
    this.rulingsRequest?.unsubscribe();
    this.hideLens();
    this.detachMoveListener();
  }

  /**
   * An open select menu is the innermost layer: Escape closes it and leaves the modal open
   * (the import sheet's rule). The menu marks the Escape it used; if the modal hears it first,
   * the menu is still open.
   */
  @HostListener('document:keydown.escape', ['$event'])
  onEscape(e: Event): void {
    if (e.defaultPrevented || SelectMenuComponent.isAnyOpen()) return;
    this.close();
  }
}
