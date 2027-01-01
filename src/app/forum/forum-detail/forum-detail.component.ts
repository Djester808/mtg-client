import { needsSignIn, SIGN_IN_LIST } from '../../utils/http-error.utils';
import { SignInOffer } from '../../services/sign-in-offer.service';
import { SignInReturn } from '../../services/sign-in-return.service';
import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  ViewChild,
  inject,
} from '@angular/core';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { Observable, Subject, from, of, switchMap, concatMap, toArray, takeUntil } from 'rxjs';
import { LoadMoreDirective } from '../../components/load-error/load-more.directive';
import { SignInLinkDirective } from '../../shared/sign-in-link.directive';
import { AppState } from '../../store';
import { ForumActions } from '../../store/forum/forum.actions';
import { CommentBoxes } from './comment-boxes';
import {
  selectActiveForumPost,
  selectForumPostLoading,
  selectForumError,
  selectPostFailure,
  selectForumCommentPagination,
  selectCommentsSignIn,
} from '../../store/forum/forum.selectors';
import { selectIsLoggedIn, selectUsername } from '../../store/auth/auth.selectors';
import { ForumPostDetail, ForumComment, PublicDeckCard } from '../../models/forum.models';
import { CollectionCardDto, CardType, PrintingDto } from '../../models/card.models';
import { FinishCounts, finishTotal } from '../../models/card-finishes';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import {
  StatsChartComponent,
  ChartEntry,
} from '../../components/stats-chart/stats-chart.component';
import { CardModalComponent } from '../../components/card-modal/card-modal.component';
import { ConfirmDialogComponent } from '../../components/confirm-dialog/confirm-dialog.component';
import { ContentMenuComponent } from '../../components/content-menu/content-menu.component';
import { DeckApiService } from '../../services/deck-api.service';
import { PrintingsService } from '../../services/printings.service';
import { PreferencesApiService } from '../../services/preferences-api.service';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { CardOpenDirective } from '../../shared/card-open.directive';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { describeHttpError } from '../../utils/http-error.utils';
import { timeAgo as relativeTime } from '../../utils/time';
import { CardGridFiltersComponent } from '../../components/card-grid-filters/card-grid-filters.component';
import {
  SelectMenuComponent,
  SelectMenuOption,
} from '../../components/select-menu/select-menu.component';
import { CardFilters } from '../../models/card-filters';
import { libraryLimits } from '../../models/library-limits';
import {
  BoardKey,
  BoardSwitchComponent,
} from '../../components/board-switch/board-switch.component';
import { DECK_GROUP_OPTIONS, deckSections } from '../../deck/deck-detail/deck-layout';
import {
  AvailableFacets,
  CardGridFilterService,
  CardGroupMode,
  CardSection,
} from '../../services/card-grid-filter.service';

@Component({
  selector: 'app-forum-detail',
  standalone: true,
  imports: [
    TileArtComponent,
    LoadErrorComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    ManaCostComponent,
    StatsChartComponent,
    CardModalComponent,
    OracleSymbolsPipe,
    CardGridFiltersComponent,
    SelectMenuComponent,
    ContentMenuComponent,
    BoardSwitchComponent,
    ConfirmDialogComponent,
    CardOpenDirective,
    TabKeysDirective,
    LoadMoreDirective,
    SignInLinkDirective,
  ],
  templateUrl: './forum-detail.component.html',
  styleUrls: ['./forum-detail.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForumDetailComponent extends CommentBoxes implements OnInit, OnDestroy {
  post$: Observable<ForumPostDetail | null>;
  loading$: Observable<boolean>;
  error$: Observable<string | null>;
  isLoggedIn$: Observable<boolean>;
  username$: Observable<string | null>;

  readonly failure$ = this.store.select(selectPostFailure);
  recover(missing: boolean): void {
    if (missing) void this.router.navigate(['/community/forum']);
    else this.store.dispatch(ForumActions.loadPost({ id: this.postId }));
  }

  readonly signInComments = needsSignIn(SIGN_IN_LIST);
  readonly commentsSignIn$ = this.store.select(selectCommentsSignIn);
  /** A copy, report or hide that an ended session refused. */
  readonly offer = inject(SignInOffer);
  readonly pagination$ = this.store.select(selectForumCommentPagination);

  @ViewChild('commentsHeading') private commentsHeading?: ElementRef<HTMLElement>;
  /** `appLoadMore` holds a second press and places the focus after the last page. */
  loadMoreComments(id: string, offset: number, press: MouseEvent): void {
    // A click made by a key has no click count.
    this.pressedByKey = press.detail === 0;
    this.store.dispatch(ForumActions.loadMoreComments({ id, offset }));
  }

  currentUsername: string | null = null;
  activeTab: 'main' | 'side' | 'maybe' = 'main';
  viewMode: 'list' | 'visual' | 'text' = 'list';
  /** Widened from type/cmc/name to the full set now that grouping is the shared one. */
  sortMode: CardGroupMode = 'type';
  zoomLevel = 1.0;
  selectedCard: CollectionCardDto | null = null;
  modalViewScryfallId: string | null = null;
  copyState: 'idle' | 'copying' | 'done' | 'error' = 'idle';
  copyError: string | null = null;

  readonly viewOptions = [
    { value: 'list' as const, icon: 'bi-list-ul', title: 'List view' },
    { value: 'visual' as const, icon: 'bi-grid-3x3', title: 'Visual view' },
    { value: 'text' as const, icon: 'bi-text-left', title: 'Text only' },
  ];

  /**
   * The Group By list the other two grids offer, minus "Month added": a published deck does
   * not carry when its author acquired each card, so that grouping has nothing to group on.
   */
  readonly sortOptions = DECK_GROUP_OPTIONS.filter((o) => o.value !== 'month');

  private destroy$ = new Subject<void>();

  constructor(
    private store: Store<AppState>,
    private route: ActivatedRoute,
    private router: Router,
    private cdr: ChangeDetectorRef,
    private deckApi: DeckApiService,
    private printings: PrintingsService,
    private prefs: PreferencesApiService,
    private gridFilter: CardGridFilterService,
    login: SignInReturn,
  ) {
    super();
    const saved = login.keep(this, () => ({ filters: this.filters, activeTab: this.activeTab }));
    if (saved) Object.assign(this, saved);
    this.post$ = this.store.select(selectActiveForumPost);
    this.loading$ = this.store.select(selectForumPostLoading);
    this.error$ = this.store.select(selectForumError);
    this.isLoggedIn$ = this.store.select(selectIsLoggedIn);
    this.username$ = this.store.select(selectUsername);
  }

  get modalPrintings(): PrintingDto[] {
    return this.selectedCard ? (this.printings.cached(this.selectedCard.oracleId) ?? []) : [];
  }

  /** Loads printings through the shared cache; defaults the modal's viewed printing. */
  private loadPrintings(oracleId: string): void {
    this.printings
      .get(oracleId)
      .pipe(takeUntil(this.destroy$))
      .subscribe((printings) => {
        if (
          this.selectedCard?.oracleId === oracleId &&
          !this.modalViewScryfallId &&
          printings.length
        )
          this.modalViewScryfallId = printings[0].scryfallId;
        this.cdr.markForCheck();
      });
  }

  ngOnInit(): void {
    this.prefs
      .load()
      .pipe(takeUntil(this.destroy$))
      .subscribe((p) => {
        if (p.forumLayout) this.viewMode = p.forumLayout;
        if (p.forumSort && this.sortOptions.some((o) => o.value === p.forumSort))
          this.sortMode = p.forumSort as CardGroupMode;
        this.cdr.markForCheck();
      });

    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const id = params.get('id');
      this.forgetTyped();
      this.closeCard();
      this.copyState = 'idle';
      this.offer.clear();
      if (id) {
        this.postId = id;
        this.restoreTyped();
        this.store.dispatch(ForumActions.loadPost({ id }));
      }
    });
    this.username$.pipe(takeUntil(this.destroy$)).subscribe((u) => {
      // What one account typed is never shown to the next.
      if (this.currentUsername && u !== this.currentUsername) this.forgetTyped();
      this.currentUsername = u;
      this.cdr.markForCheck();
    });
    this.followSends(this.destroy$);
  }

  ngOnDestroy(): void {
    this.offer.clear();
    this.destroy$.next();
    this.destroy$.complete();
  }

  cardCount(card: FinishCounts): number {
    return finishTotal(card);
  }

  // ---- The shared filter bar --------------------------------------
  //
  // This page used to hand-roll its own grouping — a private copy of the service's cmc /
  // name / type cases, down to the same type order and the same quantity+foil totals — and
  // offered no filtering at all. It now runs the same CardGridFilterService the collection
  // and deck grids do, so a published deck can be searched and filtered like any other.

  readonly filters = new CardFilters('only');

  /**
   * The public rows as the shared grid's row type. A published deck's rows have no owner
   * fields (see `PublicDeckCard`), so those are filled with "none" rather than widening the
   * grid service for one caller. Memoized on the post's card array.
   */
  private rowsMemo: { cards: PublicDeckCard[]; value: CollectionCardDto[] } | null = null;

  private rows(post: ForumPostDetail): CollectionCardDto[] {
    const m = this.rowsMemo;
    if (m && m.cards === post.cards) return m.value;
    const value = post.cards.map(
      (c): CollectionCardDto => ({ ...c, notes: null, addedAt: '', tags: [] }),
    );
    this.rowsMemo = { cards: post.cards, value };
    return value;
  }

  /** The board's cards, memoized so `sections()` downstream keeps its own memo. */
  private boardMemo: {
    cards: CollectionCardDto[];
    board: string;
    value: CollectionCardDto[];
  } | null = null;

  private boardCards(post: ForumPostDetail): CollectionCardDto[] {
    const m = this.boardMemo;
    const cards = this.rows(post);
    if (m && m.cards === cards && m.board === this.activeTab) return m.value;
    const value = cards.filter((c) => (c.board ?? 'main') === this.activeTab);
    this.boardMemo = { cards, board: this.activeTab, value };
    return value;
  }

  private filteredMemo: {
    cards: CollectionCardDto[];
    key: string;
    value: CollectionCardDto[];
  } | null = null;

  filteredCards(post: ForumPostDetail): CollectionCardDto[] {
    const cards = this.boardCards(post);
    const key = this.gridFilter.stateKey(this.filters.toState());
    const m = this.filteredMemo;
    if (m && m.cards === cards && m.key === key) return m.value;
    const value = this.gridFilter.apply(cards, this.filters.toState());
    this.filteredMemo = { cards, key, value };
    return value;
  }

  getGroups(post: ForumPostDetail): CardSection[] {
    return deckSections(this.gridFilter.sections(this.filteredCards(post), this.sortMode));
  }

  /** Sets represented in this deck, for the bar's Set picker. */
  setFilterOptions(post: ForumPostDetail): SelectMenuOption[] {
    return this.gridFilter.setOptions(this.rows(post));
  }

  /** Whole deck, not the filtered board: a filter must not remove the chip that undoes it. */
  availableFacets(post: ForumPostDetail): AvailableFacets {
    return this.gridFilter.facetsPresent(this.rows(post));
  }

  filterSuggestions(post: ForumPostDetail): string[] {
    const q = this.filters.query.trim().toLowerCase();
    if (q.length < 2) return [];
    const names = new Set<string>();
    for (const c of post.cards) {
      const n = c.cardDetails?.name;
      if (n && n.toLowerCase().includes(q)) names.add(n);
    }
    return [...names].sort().slice(0, 8);
  }

  onFiltersChanged(): void {
    this.cdr.markForCheck();
  }

  getCurveData(post: ForumPostDetail): ChartEntry[] {
    const mainCards = post.cards.filter(
      (c) => (c.board ?? 'main') === 'main' && !c.cardDetails?.cardTypes?.includes(CardType.Land),
    );
    const counts = new Map<number, number>();
    for (const c of mainCards) {
      const cmc = Math.min(c.cardDetails?.manaValue ?? 0, 7);
      counts.set(cmc, (counts.get(cmc) ?? 0) + this.cardCount(c));
    }
    return [1, 2, 3, 4, 5, 6, 7].map((cmc) => ({
      label: cmc === 7 ? '7+' : String(cmc),
      value: counts.get(cmc) ?? 0,
      // One series, one colour, as the deck's own Mana Curve is drawn (MtgEngine#730).
      color: 'var(--accent)',
    }));
  }

  getTypeData(post: ForumPostDetail): ChartEntry[] {
    const main = post.cards.filter((c) => (c.board ?? 'main') === 'main');
    const count = (type: CardType) =>
      main
        .filter((c) => c.cardDetails?.cardTypes?.includes(type))
        .reduce((s, c) => s + this.cardCount(c), 0);
    return [
      { label: 'Creatures', value: count(CardType.Creature), color: '#22c55e' },
      { label: 'Instants', value: count(CardType.Instant), color: '#3b82f6' },
      { label: 'Sorceries', value: count(CardType.Sorcery), color: '#8b5cf6' },
      { label: 'Enchantments', value: count(CardType.Enchantment), color: '#ec4899' },
      { label: 'Artifacts', value: count(CardType.Artifact), color: '#9ca3af' },
      { label: 'Planeswalkers', value: count(CardType.Planeswalker), color: '#f59e0b' },
      { label: 'Lands', value: count(CardType.Land), color: '#84502a' },
    ].filter((e) => e.value > 0);
  }

  private boardsMemo: {
    post: ForumPostDetail;
    boards: BoardKey[];
    counts: Record<BoardKey, number>;
  } | null = null;

  /** Each board's count, and the boards that hold a card; memoized on the post. */
  private boardSummary(post: ForumPostDetail) {
    if (this.boardsMemo?.post !== post) {
      const counts = {
        main: this.totalCards(post, 'main'),
        side: this.totalCards(post, 'side'),
        maybe: this.totalCards(post, 'maybe'),
      };
      const boards = (['main', 'side', 'maybe'] as const).filter((b) => counts[b] > 0);
      this.boardsMemo = { post, boards, counts };
    }
    return this.boardsMemo;
  }

  /** The boards the switch offers: Mainboard always (the switch adds it), the others once they hold a card. */
  boards(post: ForumPostDetail): readonly BoardKey[] {
    return this.boardSummary(post).boards;
  }

  /** Cards on each board, for the board switch. */
  boardCounts(post: ForumPostDetail): Readonly<Record<BoardKey, number>> {
    return this.boardSummary(post).counts;
  }

  totalCards(post: ForumPostDetail, board = 'main'): number {
    return post.cards
      .filter((c) => (c.board ?? 'main') === board)
      .reduce((s, c) => s + this.cardCount(c), 0);
  }

  setViewMode(mode: 'list' | 'visual' | 'text'): void {
    this.viewMode = mode;
    this.prefs.save({ forumLayout: mode, forumSort: this.sortMode });
    this.cdr.markForCheck();
  }

  setSortMode(mode: CardGroupMode): void {
    this.sortMode = mode;
    this.prefs.save({ forumLayout: this.viewMode, forumSort: mode });
    this.cdr.markForCheck();
  }

  zoomIn(): void {
    this.zoomLevel = Math.min(2.0, +(this.zoomLevel + 0.25).toFixed(2));
    this.cdr.markForCheck();
  }
  zoomOut(): void {
    this.zoomLevel = Math.max(0.5, +(this.zoomLevel - 0.25).toFixed(2));
    this.cdr.markForCheck();
  }
  get zoomLabel(): string {
    return Math.round(this.zoomLevel * 100) + '%';
  }

  copyDeck(post: ForumPostDetail): void {
    if (this.copyState === 'copying') return;
    this.copyState = 'copying';
    this.copyError = null;
    this.offer.clear();
    this.cdr.markForCheck();

    this.deckApi
      .createDeck({
        // Room for the suffix, and no half of a two-unit character left at the cut.
        name: `${post.deckName.slice(0, libraryLimits.name - 7).replace(/[\uD800-\uDBFF]$/, '')} (Copy)`,
        format: post.deckFormat,
        commanderOracleId: post.commanderOracleId,
        secondaryCommanderOracleId: post.secondaryCommanderOracleId ?? null,
        coverUri: post.deckCoverUri,
      })
      .pipe(
        switchMap((deck) => {
          if (!post.cards.length) return of(deck.id);
          return from(post.cards).pipe(
            concatMap((c) =>
              this.deckApi.addCard(deck.id, {
                oracleId: c.oracleId,
                scryfallId: c.scryfallId,
                quantity: c.quantity,
                quantityFoil: c.quantityFoil,
                quantityEtched: c.quantityEtched ?? 0,
                board: c.board ?? 'main',
                // A copy takes the deck list, never the author's private notes (#24).
              }),
            ),
            toArray(),
            switchMap(() => of(deck.id)),
          );
        }),
      )
      .subscribe({
        next: (deckId) => {
          this.copyState = 'done';
          this.cdr.markForCheck();
          void this.router.navigate(['/deck', deckId]);
        },
        error: (err) => {
          const ended = this.offer.take(err, 'Deck not copied', 'Sign in to copy this deck');
          this.copyState = ended ? 'idle' : 'error';
          this.copyError = ended ? null : describeHttpError(err, 'Failed to copy deck.');
          this.cdr.markForCheck();
        },
      });
  }

  openCard(card: CollectionCardDto): void {
    this.selectedCard = card;
    const cached = this.printings.cached(card.oracleId);
    this.modalViewScryfallId = card.scryfallId ?? cached?.[0]?.scryfallId ?? null;
    if (!cached) this.loadPrintings(card.oracleId);
    this.cdr.markForCheck();
  }

  openCommanderCard(post: ForumPostDetail): void {
    if (!post.commanderName) return;
    this.deckApi.getCardByName(post.commanderName).subscribe((card) => {
      if (!card) return;
      const oracleId = post.commanderOracleId ?? card.oracleId;
      const collCard: CollectionCardDto = {
        id: '',
        oracleId,
        scryfallId: null,
        quantity: 1,
        quantityFoil: 0,
        notes: null,
        board: 'main',
        addedAt: '',
        cardDetails: card,
      };
      this.selectedCard = collCard;
      const cached = this.printings.cached(oracleId);
      this.modalViewScryfallId = cached?.[0]?.scryfallId ?? null;
      if (!cached) this.loadPrintings(oracleId);
      this.cdr.markForCheck();
    });
  }

  closeCard(): void {
    this.selectedCard = null;
    this.modalViewScryfallId = null;
    this.cdr.markForCheck();
  }

  cardImage(card: CollectionCardDto): string | null {
    return card.cardDetails?.imageUriNormal ?? null;
  }

  colorClass(c: string): string {
    return (
      (
        {
          W: 'pip-w',
          U: 'pip-u',
          B: 'pip-b',
          R: 'pip-r',
          G: 'pip-g',
          C: 'pip-c',
        } as Record<string, string>
      )[c] ?? 'pip-c'
    );
  }

  formatLabel(format: string | null | undefined): string {
    if (!format) return '';
    return format.charAt(0).toUpperCase() + format.slice(1);
  }

  /** Delegates to the shared helper; see `utils/time.ts`. */
  timeAgo(dateStr: string): string {
    return relativeTime(dateStr);
  }

  /** The comment waiting on the Delete confirmation, or null when it is closed. */
  deleteCommentTarget: { postId: string; commentId: string } | null = null;

  /** Delete asks first: a deleted comment cannot be brought back (MtgEngine#539). */
  askDeleteComment(postId: string, commentId: string): void {
    this.deleteCommentTarget = { postId, commentId };
  }

  confirmDeleteComment(target: { postId: string; commentId: string }): void {
    this.deleteCommentTarget = null;
    this.store.dispatch(ForumActions.deleteComment(target));
  }

  cancelDeleteComment(): void {
    this.deleteCommentTarget = null;
  }

  /** The member hid, reported or blocked the author of this deck: it is gone for them. */
  leavePost(): void {
    this.store.dispatch(ForumActions.loadPosts());
    this.router.navigate(['/community/forum']);
  }

  /** The refused action the header answers for: a comment's own stands at that comment. */
  refusedAt(post: ForumPostDetail) {
    const refused = this.offer.refused();
    return post.comments.some((c) => c.id === refused?.at) ? null : refused;
  }

  /** Keeps a comment's open menu or report dialog alive when the store hands back a new list. */
  trackComment(_: number, comment: ForumComment): string {
    return comment.id;
  }

  /**
   * The comment was hidden, reported or its author blocked. Its menu goes with it, so focus
   * moves to the Comments heading rather than falling to <body>. Deferred one task: a report
   * dialog closing in the same turn puts focus back on that menu's trigger first.
   */
  hideComment(postId: string, commentId: string): void {
    this.store.dispatch(ForumActions.commentHidden({ postId, commentId }));
    setTimeout(() => this.commentsHeading?.nativeElement.focus());
  }

  /** A blocked author's other comments on this deck go too. */
  authorBlocked(postId: string, username: string): void {
    this.store.dispatch(ForumActions.commentAuthorBlocked({ postId, username }));
  }

  /** The post waiting on the Delete confirmation, or null when it is closed. */
  deletePostTarget: string | null = null;

  /** Delete asks first, in the shared dialog: a deleted post cannot be brought back (MtgEngine#542). */
  askDeletePost(postId: string): void {
    this.deletePostTarget = postId;
  }

  confirmDeletePost(postId: string): void {
    this.deletePostTarget = null;
    this.store.dispatch(ForumActions.deletePost({ id: postId }));
  }

  cancelDeletePost(): void {
    this.deletePostTarget = null;
  }
}
