import { TileArtComponent } from '../../components/tile-art/tile-art.component';
import { Subject, Subscription, takeUntil } from 'rxjs';
import { BuilderDraftService } from '../../services/builder-draft.service';
import { OwnerDraftsService } from '../../services/owner-drafts.service';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import {
  SelectMenuComponent,
  SelectMenuOption,
} from '../../components/select-menu/select-menu.component';
import { HttpClient } from '@angular/common/http';
import { AiBuilderApiService } from '../../services/ai-builder-api.service';
import { CardModalComponent } from '../../components/card-modal/card-modal.component';
import { ManaCostComponent } from '../../components/mana-cost/mana-cost.component';
import { PrintingsService } from '../../services/printings.service';
import { CardDto, PrintingDto } from '../../models/card.models';
import { DeckApiService } from '../../services/deck-api.service';
import { ToastService } from '../../services/toast.service';
import { AiBuildPlan, CommanderSuggestion, PlannedCard } from '../../models/ai-builder.models';
import { describeAiError, describeHttpError, loadFailure } from '../../utils/http-error.utils';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

type Step = 'brief' | 'commanders' | 'plan';

/** The brackets, as the shared select wants them: value strings with labels. */
const BRACKETS: SelectMenuOption[] = [
  { value: '1', label: '1 — Exhibition' },
  { value: '2', label: '2 — Core' },
  { value: '3', label: '3 — Upgraded' },
  { value: '4', label: '4 — Optimised' },
  { value: '5', label: '5 — cEDH' },
];

/** WUBRG, in the order the game writes them. */
const COLORS = [
  { letter: 'W', label: 'White' },
  { letter: 'U', label: 'Blue' },
  { letter: 'B', label: 'Black' },
  { letter: 'R', label: 'Red' },
  { letter: 'G', label: 'Green' },
];

/** The order roles are shown in, matching how the doctrine talks about a deck. */
const ROLE_ORDER = ['Lands', 'Creatures', 'Spells'];

/**
 * A card in the review list, with how many copies the plan holds.
 *
 * A 99-card deck is mostly basics, and printing each one on its own row made the Lands tab
 * thirty-six identical lines of "Forest" — a list you cannot read and cannot check. The
 * counts stay honest: the tab still says 36, the row says Forest ×36.
 */
interface StackedCard {
  card: PlannedCard;
  count: number;
}

/**
 * Collapses repeats, keeping the order the plan produced.
 *
 * Keyed on oracle id rather than name so two printings of one card stack and two cards
 * that happen to share a name do not.
 */
function stackCards(cards: PlannedCard[]): StackedCard[] {
  const rows: StackedCard[] = [];
  const seen = new Map<string, StackedCard>();

  for (const card of cards) {
    const key = card.oracleId || card.name;
    const copies = Math.max(1, card.quantity ?? 1);
    const existing = seen.get(key);
    if (existing) {
      existing.count += copies;
      continue;
    }
    const row: StackedCard = { card, count: copies };
    seen.set(key, row);
    rows.push(row);
  }

  return rows;
}

/**
 * Build a Commander deck from a description: say what you want, pick from the commanders
 * the model proposes, then review all 99 cards before any of it is written.
 *
 * The review step is the point. The build endpoint has always been able to insert a whole
 * deck in one call, which makes a bad build something you undo by hand, card by card. This
 * stops one step earlier and asks.
 */
@Component({
  selector: 'app-ai-deck-builder',
  standalone: true,
  imports: [
    TileArtComponent,
    CommonModule,
    FormsModule,
    RouterModule,
    SelectMenuComponent,
    CardModalComponent,
    ManaCostComponent,
    TabKeysDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ai-deck-builder.component.html',
  styleUrls: ['./ai-deck-builder.component.scss'],
})
export class AiDeckBuilderComponent implements OnDestroy {
  readonly draftStore = inject(BuilderDraftService);
  private draftCommitted = false;
  saveAttemptDeckId: string | null = null;
  previousSaveNeedsReview = false;
  readonly colors = COLORS;
  readonly brackets = BRACKETS;
  readonly maxBrief = 600;

  step: Step = 'brief';

  // ---- Step 1: the brief ----
  brief = '';
  chosenColors = new Set<string>();
  bracket = 3;
  ownedOnly = false;

  // ---- Step 2: commanders ----
  suggestions: CommanderSuggestion[] = [];
  discarded = 0;
  picked: CommanderSuggestion | null = null;

  // ---- Step 3: the plan ----
  plan: AiBuildPlan | null = null;
  deckId: string | null = null;

  /**
   * The deck this screen created and has not yet committed to.
   *
   * The build needs somewhere to write before the player has agreed to anything, so a deck
   * is created up front and the plan is streamed against it. That deck is this screen's
   * responsibility until the player accepts it: discarding, or leaving the page, has to
   * take it away again.
   *
   * Left alone, it did not. Every abandoned build put an empty deck named after a commander
   * in the player's list, permanently — 47 of one account's 69 decks were these. Null once
   * the plan is committed, because from that point the deck is the player's.
   */
  private createdDeckId: string | null = null;

  suggesting = false;
  planning = false;

  /**
   * Seconds spent on the current long call.
   *
   * Shown instead of a percentage for the suggestion step, whose stages the server does
   * not report. A progress bar that invents its own numbers and then sits at 90% is worse
   * than an honest count of how long you have been waiting.
   */
  elapsed = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;

  /** Where the build has got to, from the server's own stages. */
  stageLabel = '';
  stageStep = 0;
  stageTotal = 4;

  /**
   * What the page's one status line says while a long call runs (MtgEngine#92).
   *
   * The stage, and how far through the stages it is, and nothing that ticks: the seconds
   * counter beside it changes every second, and a live region that changes every second
   * is read out every second. The line only changes when the server reports a new stage.
   */
  get progressAnnouncement(): string {
    if (this.suggesting) return 'Suggesting commanders. Usually under a minute.';
    if (!this.planning) return '';
    if (this.stageStep <= 0) return 'Starting';
    // Built from the step alone. The server's label is live: during step 2 it says
    // "Choosing cards — 33 named" once per card, and a status region reads every change,
    // so passing it through spoke about a hundred times in one build.
    const name = AiDeckBuilderComponent.STEP_NAMES[this.stageStep] ?? 'Building the deck';
    return `${name}, step ${this.stageStep} of ${this.stageTotal}`;
  }

  /** What a screen reader hears for each build step; the screen shows the server's label. */
  private static readonly STEP_NAMES: Readonly<Record<number, string>> = {
    1: 'Reading the commander',
    2: 'Choosing the cards',
    3: 'Checking the deck balance',
    4: 'Finishing',
  };

  /**
   * The card open in the detail modal, or null.
   *
   * The real <app-card-modal>, the same one the deck and collection pages use — not a
   * picture of the card. It carries the printings picker, the rules text, legality and the
   * rest, and opening it here keeps you on the shortlist instead of navigating away.
   */
  modalCard: CardDto | null = null;
  modalPrintings: PrintingDto[] = [];
  modalViewScryfallId: string | null = null;
  modalFlipped = false;
  modalLoading = false;
  private modalRequest = new Subscription();
  private readonly destroyed$ = new Subject<void>();
  private destroyed = false;
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly page = inject(OwnerDraftsService);

  /** Cards the model has named so far, reported live from the streamed answer. */
  namedSoFar = 0;
  applying = false;
  error: string | null = null;

  /**
   * Why the last build failed (MtgEngine#298): shown in the picked commander's card, or in
   * the review when the deck had already arrived before the failure.
   *
   * Kept apart from `error`, the page-level alert at the top. A build fails after the list
   * of commanders has grown back under the picked card, so the top of the page is often
   * off screen by then, and the card is where the player was looking.
   */
  buildError: string | null = null;

  constructor(
    private api: AiBuilderApiService,
    private decks: DeckApiService,
    private toast: ToastService,
    private router: Router,
    private http: HttpClient,
    private printings: PrintingsService,
    private cdr: ChangeDetectorRef,
  ) {
    const draft = this.draftStore.load();
    if (draft) {
      this.brief = draft.brief;
      this.chosenColors = new Set(draft.colors);
      this.bracket = draft.bracket;
      this.ownedOnly = draft.ownedOnly;
      this.suggestions = draft.suggestions;
      this.picked = draft.picked;
      this.plan = draft.plan;
      this.step = draft.plan ? 'plan' : draft.step === 'plan' ? 'commanders' : draft.step;
      this.stageLabel = draft.stageLabel;
      this.stageStep = draft.stageStep;
      this.saveAttemptDeckId = draft.saveAttemptDeckId;
      if (this.saveAttemptDeckId) this.restoreSaveAttempt(this.saveAttemptDeckId);
    }
  }
  @HostListener('document:input')
  @HostListener('document:change')
  @HostListener('document:click')
  persistDraft(): void {
    if (this.draftCommitted) return;
    this.draftStore.save({
      version: 1,
      brief: this.brief,
      colors: [...this.chosenColors],
      bracket: this.bracket,
      ownedOnly: this.ownedOnly,
      step: this.step,
      suggestions: this.suggestions,
      picked: this.picked,
      plan: this.plan,
      saveAttemptDeckId: this.saveAttemptDeckId,
      stageLabel: this.stageLabel,
      stageStep: this.stageStep,
    });
  }
  private restoreSaveAttempt(id: string): void {
    this.previousSaveNeedsReview = true;
    this.decks.getDeck(id).subscribe({
      next: (deck) => {
        if (!deck.cards.length) {
          this.deckId = id;
          this.createdDeckId = id;
          this.previousSaveNeedsReview = false;
        }
        this.cdr.markForCheck();
      },
      error: (error) => {
        if (error?.status === 404) {
          this.saveAttemptDeckId = null;
          this.previousSaveNeedsReview = false;
          this.persistDraft();
        } else this.previousSaveNeedsReview = true;
        this.cdr.markForCheck();
      },
    });
  }
  openPreviousSave(): void {
    if (this.saveAttemptDeckId) void this.router.navigate(['/deck', this.saveAttemptDeckId]);
  }

  get busy(): boolean {
    return this.suggesting || this.planning || this.applying;
  }

  /**
   * The commanders to render: all of them, or only the one being built.
   *
   * Once you commit to a commander the others are no longer choices, and leaving them on
   * screen with dead buttons invites clicking one and wondering why nothing happened.
   */
  get visibleCommanders(): CommanderSuggestion[] {
    return this.picked && (this.planning || this.step === 'plan')
      ? [this.picked]
      : this.suggestions;
  }

  /** The shared select speaks in strings; the request wants a number. */
  setBracket(value: string): void {
    this.bracket = Number(value) || 3;
    this.cdr.markForCheck();
  }

  private startTimer(): void {
    this.stopTimer();
    this.elapsed = 0;
    this.ticker = setInterval(() => {
      this.elapsed++;
      this.cdr.markForCheck();
    }, 1000);
  }

  private stopTimer(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.modalCard) this.closeCard();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.destroyed$.next();
    this.destroyed$.complete();
    this.modalRequest.unsubscribe();
    // Leaving the page mid-build must not leave a timer running against a dead view.
    this.stopTimer();
    this.persistDraft();

    // Nor an empty deck. Navigating within the app is the commonest way to abandon a
    // build — commoner than pressing Discard — and it left exactly the same orphan behind.
    this.deleteUncommittedDeck();
  }

  /**
   * The same cleanup, for the one exit Angular never sees.
   *
   * Closing the tab, reloading, or following a link out of the app tears the page down
   * without running ngOnDestroy, and any request started there dies with the context.
   * Measured: discard and in-app navigation both cleaned up, a hard unload left the deck
   * behind every time.
   *
   * `keepalive` is what survives that — the browser finishes the request after the page is
   * gone. sendBeacon cannot be used here because it carries no Authorization header, and
   * this endpoint is owner-only.
   */
  @HostListener('window:pagehide')
  onPageHide(): void {
    this.persistDraft();
    const id = this.createdDeckId;
    if (!id) return;

    this.createdDeckId = null;
    const { token } = this.page.session();

    fetch(`/api/decks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      keepalive: true,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => undefined);
  }

  /**
   * Opens the card detail modal for any oracle id on this page.
   *
   * Serves the commander tiles and the review rows alike: both are just a card the reader
   * wants to look at properly.
   */
  openCard(oracleId: string, event?: Event): void {
    event?.preventDefault();
    if (!oracleId) return;

    this.modalRequest.unsubscribe();
    this.modalRequest = new Subscription();
    this.modalCard = null;
    this.modalPrintings = [];
    this.modalLoading = true;
    this.modalFlipped = false;
    this.modalViewScryfallId = null;
    this.cdr.markForCheck();

    this.modalRequest.add(
      this.http.get<CardDto>(`/api/cards/${encodeURIComponent(oracleId)}`).subscribe({
        next: (card) => {
          this.modalCard = card;
          this.modalLoading = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.modalLoading = false;
          this.toast.error(`Could not load that card. ${loadFailure(err).message}`.trim());
          this.cdr.markForCheck();
        },
      }),
    );

    // Printings arrive separately and are cached by the shared service, so reopening the
    // same card costs nothing.
    this.modalRequest.add(
      this.printings.get(oracleId).subscribe({
        next: (p) => {
          this.modalPrintings = p;
          this.cdr.markForCheck();
        },
        error: () => {
          this.modalPrintings = [];
          this.cdr.markForCheck();
        },
      }),
    );
  }

  closeCard(): void {
    this.modalRequest.unsubscribe();
    this.modalLoading = false;
    this.modalCard = null;
    this.modalPrintings = [];
    this.cdr.markForCheck();
  }

  toggleColor(letter: string): void {
    if (this.chosenColors.has(letter)) this.chosenColors.delete(letter);
    else this.chosenColors.add(letter);
    this.cdr.markForCheck();
  }

  // ---- Step 1 -> 2 --------------------------------------------------------

  suggestCommanders(): void {
    if (this.busy) return;

    this.suggesting = true;
    this.error = null;
    this.buildError = null;
    this.startTimer();
    this.cdr.markForCheck();

    this.api
      .suggestCommanders({
        brief: this.brief.trim() || null,
        colors: [...this.chosenColors],
        bracket: this.bracket,
        ownedOnly: this.ownedOnly,
        count: 10,
      })
      .pipe(takeUntil(this.destroyed$))
      .subscribe({
        next: (result) => {
          this.suggestions = result.commanders;
          this.discarded = result.discarded;
          this.suggesting = false;
          this.stopTimer();

          if (result.commanders.length === 0) {
            // Almost always the filters rather than the model: colours plus owned-only can
            // legitimately leave nothing to choose from.
            this.error =
              'No commanders matched. Try widening the colours, or turn off "only cards I own".';
          } else {
            this.step = 'commanders';
            this.focusAfterRender('[data-step-focus]');
          }
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.suggesting = false;
          this.stopTimer();
          this.error = describeAiError(err, 'Could not suggest commanders.');
          this.cdr.markForCheck();
        },
      });
  }

  // ---- Step 2 -> 3 --------------------------------------------------------

  /**
   * Creates the deck, then plans into it.
   *
   * The plan endpoint works against a deck because it needs to know how many slots are
   * free, so the deck is made first, named after the commander. Abandoning the review
   * leaves an empty deck with its commander already set — a reasonable starting point
   * rather than litter.
   */
  buildAround(commander: CommanderSuggestion): void {
    if (this.busy) return;

    this.picked = commander;
    this.planning = true;
    this.error = null;
    this.buildError = null;
    this.startTimer();
    // The pressed button gives its slot to the progress readout; focus goes there with it
    // instead of falling to <body>.
    this.focusAfterRender('.ab-cmd-progress');
    this.cdr.markForCheck();

    this.decks
      .createDeck({
        name: commander.name,
        format: 'commander',
        commanderOracleId: commander.oracleId,
        coverUri: commander.imageUriArtCrop ?? undefined,
      })
      .subscribe({
        next: (deck) => {
          if (this.destroyed) {
            this.decks.deleteDeck(deck.id).subscribe({ error: () => undefined });
            return;
          }
          this.deckId = deck.id;
          this.createdDeckId = deck.id;
          this.planInto(deck.id, commander);
        },
        error: (err) => this.failBuild(describeHttpError(err, 'Could not create the deck.')),
      });
  }

  /**
   * Ends a build that failed, and says why where the player is looking (MtgEngine#298).
   *
   * The progress readout that held focus goes away with the build, which dropped focus to
   * <body>, and the other commanders come back above the picked one, so the page-level alert
   * ended up off screen. Focus goes to the message instead: in the picked card, or, when the
   * deck had already arrived and only its assessment failed, in the review where the
   * assessment's progress was. Focusing it scrolls it into view and a screen reader reads it
   * once.
   */
  private failBuild(message: string): void {
    this.planning = false;
    this.stopTimer();
    this.buildError = message;
    this.focusAfterRender('.ab-build-error');
    this.cdr.markForCheck();
  }

  /**
   * Whether the bar has anything real to measure yet.
   *
   * Measured against the live API: the model emits nothing at all for roughly 160 seconds
   * and then writes every card name in about eight. There are no thinking deltas to count
   * either — the stream is genuinely silent for that whole first phase. So the bar sweeps
   * to show the call is alive, rather than parking at a number it made up, and only becomes
   * a real measure once card names start arriving.
   */
  get indeterminate(): boolean {
    return this.namedSoFar === 0;
  }

  /** Percentage for the track, once there is something honest to report. */
  get progress(): number {
    return this.namedSoFar === 0 ? 0 : Math.min(99, Math.round((this.namedSoFar / 99) * 100));
  }

  /** True while the deck is on screen but the verdict is still being written. */
  get assessing(): boolean {
    return this.planning && !!this.plan;
  }

  private planInto(deckId: string, commander: CommanderSuggestion): void {
    this.stageLabel = 'Starting';
    this.stageStep = 0;
    this.namedSoFar = 0;

    // Same source the suggestions stream uses: this path is fetch-based, so the auth
    // interceptor never runs and the header has to be attached by hand.
    const { token } = this.page.session();

    this.api
      .planBuildStream(
        deckId,
        commander.oracleId,
        this.bracket,
        'any',
        token,
        this.brief.trim() || null,
      )
      .pipe(takeUntil(this.destroyed$))
      .subscribe({
        next: (event) => {
          if (event.type === 'stage') {
            this.stageLabel = event.label;
            this.stageStep = event.step;
            this.stageTotal = event.total;
            // The count the server streams off the model's answer. Without reading it the
            // bar has nothing to measure and never leaves its starting position, which is
            // exactly how a working stream looked like a dead one.
            if (event.named !== undefined) this.namedSoFar = event.named;
          } else if (event.type === 'plan' || event.type === 'final') {
            // 'plan': the deck exists; show it while the assessment is still running.
            // 'final': the verdict too (and the deck, if no 'plan' came first).
            const arrived = this.step !== 'plan';
            this.plan = event.plan;
            this.step = 'plan';
            if (event.type === 'plan') this.persistDraft();
            else this.planning = false;
            if (arrived) this.focusAfterRender('[data-step-focus]');
          } else {
            this.failBuild(event.message);
          }
          this.cdr.markForCheck();
        },
        error: (err) =>
          this.failBuild(describeAiError(err, 'Could not build a deck for that commander.')),
        complete: () => {
          // A stream that ends without a final event still has to release the UI.
          this.planning = false;
          this.stopTimer();
          this.cdr.markForCheck();
        },
      });
  }

  // ---- Step 3: accept or discard ------------------------------------------

  acceptPlan(): void {
    if (!this.plan || this.busy || this.previousSaveNeedsReview) return;
    if (!this.deckId) {
      this.applying = true;
      this.cdr.markForCheck();
      this.decks
        .createDeck({
          name: this.plan.commanderName,
          format: 'commander',
          commanderOracleId: this.plan.commanderOracleId,
        })
        .subscribe({
          next: (deck) => {
            if (this.destroyed) {
              this.decks.deleteDeck(deck.id).subscribe({ error: () => undefined });
              return;
            }
            this.deckId = deck.id;
            this.createdDeckId = deck.id;
            this.applying = false;
            this.acceptPlan();
          },
          error: () => {
            this.applying = false;
            this.error = 'The deck could not be created. Your draft is retained.';
            this.cdr.markForCheck();
          },
        });
      return;
    }

    this.applying = true;
    this.cdr.markForCheck();

    const deckId = this.deckId;
    this.saveAttemptDeckId = deckId;
    this.persistDraft();

    // Handed over before the write, not after. Leaving the page while the apply is in
    // flight would otherwise run the cleanup against a deck that is mid-write; if the
    // apply fails, the claim is taken back below so Discard can still tidy up.
    this.createdDeckId = null;

    this.api
      .applyPlan(deckId, {
        commanderOracleId: this.plan.commanderOracleId,
        priceRange: this.plan.priceRange ?? 'any',
        bracket: this.bracket,
        cards: this.plan.cards,
      })
      .subscribe({
        next: (result) => {
          this.applying = false;
          this.draftCommitted = true;
          this.draftStore.clear();
          this.saveAttemptDeckId = null;
          this.plan = null;
          this.toast.show(`Added ${result.cardsAdded} cards`, 'success');
          this.router.navigate(['/deck', deckId]);
        },
        error: (err) => {
          this.applying = false;
          // The write failed, so the deck is this screen's responsibility again and
          // Discard can still take it away.
          this.createdDeckId = deckId;
          this.toast.error(describeHttpError(err, 'Could not save the deck.'));
          this.cdr.markForCheck();
        },
      });
  }

  /**
   * Throws the proposal away, and the empty deck it was written against with it.
   *
   * No cards were written, but the deck itself was — created before planning so the stream
   * had somewhere to go. Discarding has to undo that too, or the player is left holding a
   * deck they never agreed to.
   */
  discardPlan(): void {
    this.plan = null;
    this.picked = null;
    this.step = 'commanders';
    this.deleteUncommittedDeck();
    this.focusAfterRender('[data-step-focus]');
    this.cdr.markForCheck();
  }

  /**
   * Removes the deck this screen created, if the player never committed to it.
   *
   * Deliberately silent. It is tidying up after something the player did not ask for in the
   * first place, so a failure is not theirs to act on — the worst case is the empty deck
   * that used to be left behind every time.
   */
  private deleteUncommittedDeck(): void {
    const id = this.createdDeckId;
    if (!id) return;

    this.createdDeckId = null;
    this.deckId = null;
    this.decks.deleteDeck(id).subscribe({ error: () => undefined });
  }

  backToBrief(): void {
    this.step = 'brief';
    this.focusAfterRender('.ab-textarea');
    this.cdr.markForCheck();
  }

  /**
   * Renders now and moves focus to `selector` (MtgEngine#92).
   *
   * Each step replaces the section the pressed button lived in, which drops focus to
   * <body>: the next Tab then starts again from the top of the page, and a screen reader
   * says nothing about the new step. Focus goes to the new step's heading (or its first
   * field) instead, the same rule RouteFocusService applies to a whole page.
   */
  private focusAfterRender(selector: string): void {
    this.cdr.detectChanges();
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }

  // ---- Plan presentation ---------------------------------------------------

  /** Memo for the grouped plan, which the template binds. */
  private grouped: {
    cards: PlannedCard[];
    result: { role: string; cards: PlannedCard[]; rows: StackedCard[] }[];
  } | null = null;

  /**
   * The plan split into the groups a player reads a decklist in.
   *
   * Memoized on the card array's identity: a template-bound getter runs on every
   * change-detection pass, and this one buckets ninety-nine cards.
   */
  get planByRole(): { role: string; cards: PlannedCard[]; rows: StackedCard[] }[] {
    const cards = this.plan?.cards ?? [];
    if (this.grouped && this.grouped.cards === cards) return this.grouped.result;

    const buckets = new Map<string, PlannedCard[]>(ROLE_ORDER.map((r) => [r, []]));
    for (const card of cards) {
      const type = (card.typeLine ?? '').toLowerCase();
      const role = type.includes('land')
        ? 'Lands'
        : type.includes('creature')
          ? 'Creatures'
          : 'Spells';
      buckets.get(role)!.push(card);
    }

    // Both shapes are kept: `cards` is every copy, which is what the deck actually holds
    // and what the tab counts; `rows` is what the list draws.
    const result = ROLE_ORDER.map((role) => ({
      role,
      cards: buckets.get(role)!,
      rows: stackCards(buckets.get(role)!),
    })).filter((g) => g.cards.length > 0);

    this.grouped = { cards, result };
    return result;
  }

  /**
   * Whether the assessment's findings are expanded.
   *
   * Closed by default. Measured at 375px: a 925-character verdict and eleven findings ran
   * about 2,200px, so the deck the player asked for sat below the critique of it. The
   * verdict is always visible; the detail is one tap away.
   */
  findingsOpen = false;

  toggleFindings(): void {
    this.findingsOpen = !this.findingsOpen;
    this.cdr.markForCheck();
  }

  /** Which review tab is open. */
  reviewTab = 'Lands';

  setReviewTab(role: string): void {
    this.reviewTab = role;
    this.cdr.markForCheck();
  }

  /**
   * The tab that is open: the chosen one, or the first group when the plan has none of it
   * (a plan with no lands has no Lands tab). Exactly one tab is selected, so the tab list
   * always has one stop in the Tab order and the panel is never empty.
   */
  get activeReviewTab(): string {
    const groups = this.planByRole;
    return groups.some((g) => g.role === this.reviewTab)
      ? this.reviewTab
      : (groups[0]?.role ?? this.reviewTab);
  }

  /**
   * Keeps each review tab's element when the plan is replaced (the verdict arrives with a
   * fresh copy of the deck), so a tab that has keyboard focus keeps it.
   */
  trackGroup(_: number, group: { role: string }): string {
    return group.role;
  }

  /** Cards in the open tab only — the list is ninety-nine long unsplit. */
  get reviewRows(): StackedCard[] {
    const tab = this.activeReviewTab;
    return this.planByRole.find((g) => g.role === tab)?.rows ?? [];
  }

  manaClass(color: string): string {
    return `ms-${color.toLowerCase()}`;
  }

  /** Rejections are surfaced rather than hidden — see the DTO's remarks for why. */
  get skippedSummary(): string {
    const reasons = this.plan?.skippedByReason ?? {};
    const parts = Object.entries(reasons).map(([reason, count]) => `${reason} ×${count}`);
    return parts.join(', ');
  }
}
