import { BuildSearchToolsComponent } from '../../components/card-search-panel/build-search-tools.component';
import { CollectionUndoComponent } from '../../components/collection-undo/collection-undo.component';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Input,
  OnInit,
  DestroyRef,
  Output,
  signal,
  TemplateRef,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  BoardKey,
  BoardSwitchComponent,
} from '../../components/board-switch/board-switch.component';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { SelectMenuComponent } from '../../components/select-menu/select-menu.component';
import { LoadErrorComponent } from '../../components/load-error/load-error.component';
import { LoadMoreDirective } from '../../components/load-error/load-more.directive';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { TabKeysDirective } from '../../shared/tab-keys.directive';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { DeckDetailDto } from '../../services/deck-api.service';
import { finishTotal } from '../../models/card-finishes';
import { DeckBuildService } from './deck-build.service';
import { DeckBuildRowComponent } from './deck-build-row.component';
import { DeckCheckAnnouncerComponent } from '../deck-status/deck-check-announcer.component';
import { RuleWordsComponent } from '../rule-words.component';

@Component({
  selector: 'app-deck-build',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    BoardSwitchComponent,
    CardSearchPanelComponent,
    BuildSearchToolsComponent,
    SelectMenuComponent,
    LoadErrorComponent,
    LoadMoreDirective,
    DialogFocusDirective,
    TabKeysDirective,
    DeckBuildRowComponent,
    CollectionUndoComponent,
    DeckCheckAnnouncerComponent,
    RuleWordsComponent,
  ],
  providers: [DeckBuildService],
  templateUrl: './deck-build.component.html',
  styleUrl: './deck-build.component.scss',
})
export class DeckBuildComponent implements OnInit {
  readonly state = inject(DeckBuildService);
  readonly bp = inject(BreakpointsService);
  readonly phone = this.bp.isNavCollapsed;
  readonly deckTab = computed(() => this.phone() && this.state.inDeck());
  readonly sheet = signal<'Filters' | 'Rules' | null>(null);
  readonly narrow = signal(innerWidth < 360);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  @Input({ required: true }) set deck(value: DeckDetailDto) {
    this.state.deck.set(value);
  }
  @Input() set owned(value: ReadonlySet<string> | null) {
    this.state.owned.set(value);
  }
  @Input() set initialBoard(value: BoardKey) {
    this.state.board.set(value);
  }
  @Input() commander: CardDto | null = null;
  /** What the page behind has to say, and what to press: Build covers its own panel. */
  @Input() notice: TemplateRef<unknown> | null = null;
  readonly counts = signal<Readonly<Record<BoardKey, number>>>({ main: 0, side: 0, maybe: 0 });
  @Input() set boardCounts(value: Readonly<Record<BoardKey, number>>) {
    this.counts.set(value);
  }
  @Output() closed = new EventEmitter<void>();
  @Output() fit = new EventEmitter<{ card: CardDto; commanderCard: CardDto }>();
  @ViewChild(CardSearchPanelComponent) panel!: CardSearchPanelComponent;
  @ViewChild(SelectMenuComponent) private boardMenu?: SelectMenuComponent;
  @ViewChild('resultsPane') private resultsPane?: ElementRef<HTMLElement>;
  /** The rows of the last search stay until the answer: a new one is read from its start. */
  resultsToTop(): void {
    this.resultsPane?.nativeElement.scrollTo({ top: 0 });
  }
  readonly boards = { main: 'Main', side: 'Side', maybe: 'Maybe' };
  readonly options = computed(() =>
    Object.entries(this.boards).map(([value, name]) => {
      const label = name + ' (' + this.counts()[value as BoardKey] + ')';
      return this.deckTab()
        ? { value, label }
        : { value, label, buttonPrefix: 'To', buttonLabel: name };
    }),
  );
  readonly keyboard = signal(0);
  private readonly destroy = inject(DestroyRef);
  private pushed = false;
  constructor() {
    afterNextRender(() => {
      if (!this.phone()) this.focusField();
    });
  }
  @ViewChild(BuildSearchToolsComponent) private tools?: BuildSearchToolsComponent;
  ngOnInit() {
    if (this.phone()) this.pushEntry();
    const view = window.visualViewport;
    if (view) {
      const measure = () =>
        this.keyboard.set(view.scale === 1 ? Math.max(0, innerHeight - view.height) : 0);
      view.addEventListener('resize', measure);
      this.destroy.onDestroy(() => view.removeEventListener('resize', measure));
    }
  }
  private pushEntry() {
    if (!history.state?.deckBuild) history.pushState({ ...history.state, deckBuild: true }, '');
    this.pushed = true;
  }
  @HostListener('window:resize') resize() {
    this.narrow.set(innerWidth < 360);

    if (this.phone() && !this.pushed) this.pushEntry();
  }
  private dismissLayer() {
    if (this.boardMenu?.open) this.boardMenu.dismiss();
    else if (this.panel.setChoice?.open) this.panel.setChoice.dismiss();
    else if (this.sheet()) this.tools?.closeSheet();
    else if (this.panel.previewCard) this.panel.closePreview();
    else return false;
    return true;
  }
  @HostListener('window:popstate', ['$event']) back(event: PopStateEvent) {
    // A child with its own history entry just returned to Build.
    if (event.state?.deckBuild) return;
    if (this.pushed) {
      if (this.dismissLayer()) return this.pushEntry();
      this.pushed = false;
      this.closed.emit();
    }
  }
  done() {
    if (this.pushed && history.state?.deckBuild) {
      this.pushed = false;
      history.back();
    }
    this.closed.emit();
  }
  escape(event: Event) {
    if (event.defaultPrevented || SelectMenuComponent.isAnyOpen() || this.panel.previewCard) return;
    event.preventDefault();
    if (event.target instanceof HTMLInputElement && event.target.value && !this.sheet())
      return this.deckTab() ? this.state.query.set('') : this.panel.searchText.setValue('');
    if (!this.dismissLayer()) this.done();
  }
  focusField() {
    this.host.nativeElement
      .querySelector<HTMLInputElement>('.tools input')
      ?.focus({ preventScroll: true });
  }
  find() {
    this.state.inDeck.set(false);
    this.focusField();
  }
  clear() {
    this.state.query.set('');
    const keep = this.deckTab() && this.panel.searchText.value;
    this.panel.clearFilters();
    if (keep) this.panel.searchText.setValue(keep);
    this.focusField();
  }
  edit(row: CollectionCardDto, delta: 1 | -1, element: HTMLElement) {
    // mutation-gate equivalent `delta <= 0`: The only caller forwards the row buttons' -1 and 1. Neither emits zero.
    if (delta < 0 && finishTotal(row) === 1) {
      const rows = Array.from(
        this.host.nativeElement.querySelectorAll<HTMLElement>('.deck-list app-deck-build-row'),
      );
      const i = rows.indexOf(element);
      const next = (rows[i + 1] ?? rows[i - 1])?.querySelector<HTMLElement>(
        'button:not(:disabled)',
      );
      if (next) next.focus({ preventScroll: true });
      else if (this.phone())
        this.host.nativeElement
          .querySelector<HTMLElement>('[aria-controls="build-deck"]')
          ?.focus({ preventScroll: true });
      else this.focusField();
    }
    const { scryfallId, cardDetails } = row;
    const finish =
      scryfallId && cardDetails ? this.panel.defaultFinish(cardDetails, scryfallId) : undefined;
    this.state.change(row, delta, finish);
  }
  /**
   * The deck's row for the result's printing. Until a result without an id has its list,
   * no printing is known yet, so the first held row stands for it.
   */
  searchRow(card: CardDto) {
    const rows = this.state.byOracle().get(card.oracleId);
    // A result that names neither an id nor a number says nothing about its printing.
    if (!card.scryfallId && !card.collectorNumber) return rows?.[0];
    const id = this.panel.searchSelectedScryfallId.get(card.oracleId) ?? card.scryfallId;
    return id ? rows?.find((row) => row.scryfallId === id) : rows?.[0];
  }

  searchEdit(card: CardDto, delta: 1 | -1, printing?: string) {
    // The count is the deck's, so minus takes a held copy when this printing is not held.
    const current =
      this.searchRow(card) ??
      (delta < 0 ? this.state.byOracle().get(card.oracleId)?.[0] : undefined);
    // mutation-gate equivalent `delta <= 0`: Search row steps and the two preview bindings pass only -1 or 1.
    if (delta < 0 && this.panel.deckCount(card.oracleId) === 1) {
      const button = document.activeElement
        ?.closest('.steps')
        ?.querySelector<HTMLElement>('button:last-child');
      button?.focus({ preventScroll: true });
    }
    // mutation-gate equivalent `delta >= 0`: The preview passes 1 or -1 and the row emits the same two steps.
    if (delta > 0) this.panel.saveSearchTerm(card.name);
    const id =
      printing ??
      current?.scryfallId ??
      this.panel.searchSelectedScryfallId.get(card.oracleId) ??
      card.scryfallId ??
      null;
    this.state.fromSearch(card, delta, id, this.panel.defaultFinish(card, id));
  }
}
