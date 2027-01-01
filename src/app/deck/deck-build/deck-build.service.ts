import { computed, inject, Injectable, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { BoardKey } from '../../components/board-switch/board-switch.component';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { CardDto, CardFinish, CollectionCardDto } from '../../models/card.models';
import { EMPTY_FILTER } from '../../models/card-filters';
import { collectionValuation } from '../../models/collection-valuation';
import { CardGridFilterService, CardSection } from '../../services/card-grid-filter.service';
import { DeckDetailDto } from '../../services/deck-api.service';
import { DeckActions } from '../../store/deck/deck.actions';
import { isUnowned } from '../../utils/card.utils';
import { colorSelectionToken } from '../../utils/color-filter';
import { COMMANDER_PROBLEMS, DeckLegalityService } from '../deck-legality.service';
import { deckStatus } from '../deck-status/deck-status';

import { reason, searchWarnings } from '../card-rules';
import { DeckCommanders } from '../deck-commanders';

@Injectable()
export class DeckBuildService {
  private readonly store = inject(Store);
  private readonly grid = inject(CardGridFilterService);
  private readonly legality = inject(DeckLegalityService);
  readonly deck = signal<DeckDetailDto>(null!);
  readonly board = signal<BoardKey>('main');
  readonly inDeck = signal(false);
  readonly query = signal('');
  readonly owned = signal<ReadonlySet<string> | null>(null);
  readonly rows = computed(() =>
    this.deck().cards.filter((c) => (c.board ?? 'main') === this.board()),
  );
  readonly byOracle = computed(() => {
    const groups = new Map<string, CollectionCardDto[]>();
    for (const c of this.rows()) groups.set(c.oracleId, [...(groups.get(c.oracleId) ?? []), c]);
    return groups;
  });
  isUnowned(oracleId: string) {
    return isUnowned(this.owned(), oracleId);
  }
  readonly missing = computed(() => {
    const cards = this.deck().cards.filter(
      (c) => (c.board ?? 'main') === this.board() && this.isUnowned(c.oracleId),
    );
    const { copies, value, priced } = collectionValuation(cards);
    return { count: copies, cost: value, unpriced: copies - priced };
  });
  readonly identity = computed(() => DeckCommanders.identity(this.deck()));
  /** Keeps a search with no typed name to the cards the deck's format allows. A format that is
   *  not one plain word would be read as a card name. The API ignores a format it does not know. */
  readonly pool = computed(() => {
    const format = this.deck().format;
    return format && /^[a-z]+$/i.test(format) ? 'f:' + format : null;
  });
  /** What an empty, unfiltered search asks for: the format's cards, inside colorless and the
   *  commander's colors. `cmc>=0` stands in for the colors: an API without `f:` would search a
   *  lone format word as a card name and list nothing. */
  readonly startQuery = computed(() => {
    const identity = this.identity();
    const colors = identity && colorSelectionToken(new Set([...identity, 'C']));
    const pool = this.pool();
    return pool ? `${colors ?? 'cmc>=0'} ${pool}` : colors;
  });
  private readonly predict = computed(() => searchWarnings(this.deck(), this.board()));
  warnings(card: CardDto | null) {
    return this.predict()(card);
  }
  rowWarnings(row: CollectionCardDto) {
    return this.legality.rowWarnings(row, this.deck());
  }
  previewRow: CollectionCardDto | null = null;

  /** Whether the server's verdict is being asked for, or could not be had. */
  readonly check = computed(() => this.deck().legalityCheck);
  readonly status = computed(() => deckStatus(this.deck()));
  private shown = 0;
  /** How many rules were broken at the last verdict, so their button can keep its place. */
  readonly rulesShown = computed(() => {
    if (!this.check()) this.shown = this.rules().length;
    return this.shown;
  });
  recheck() {
    this.store.dispatch(DeckActions.recheckLegality({ deckId: this.deck().id }));
  }
  readonly rules = computed(() => {
    const deck = this.deck();
    const lines: string[] = [];
    // No line is a result while nobody has one (#1024).
    if (deck.legalityCheck) return lines;
    if (deck.legality?.issues.includes('DeckSize')) {
      if (deck.format === 'commander') lines.push('Main must have 100 cards.');
      else if (deck.format === 'brawl') lines.push('Main must have exactly 60 cards.');
      else lines.push('Main must have at least 60 cards.');
    }
    if (deck.legality?.issues.includes('SideboardSize')) lines.push('Check the sideboard size.');
    for (const issue of deck.legality?.issues ?? [])
      if (issue !== 'DeckSize' && issue !== 'SideboardSize') lines.push(COMMANDER_PROBLEMS[issue]);
    for (const card of deck.legality?.cards ?? [])
      for (const issue of card.issues) lines.push(card.name + ' · ' + reason[issue]);
    return lines;
  });

  private grouped?: { rows: CollectionCardDto[]; key: string; result: CardSection[] };
  groups(panel: CardSearchPanelComponent, deckTab = false) {
    const rows = this.rows();
    const state = deckTab
      ? {
          ...panel.filters.toState(),
          query: this.query(),
          matchCase: panel.matchCase,
          matchWord: panel.matchWord,
          regex: panel.useRegex,
        }
      : EMPTY_FILTER;
    const key = this.grid.stateKey(state);
    if (this.grouped?.rows === rows && this.grouped.key === key) return this.grouped.result;
    const result = this.grid.sections(this.grid.apply(rows, state), 'type');
    this.grouped = { rows, key, result };
    return result;
  }

  change(row: CollectionCardDto, delta: 1 | -1, finish?: CardFinish) {
    this.store.dispatch(
      DeckActions.buildStep({
        deckId: this.deck().id,
        row,
        delta,
        ...(finish && finish !== 'nonfoil' && delta === 1 ? { finish } : {}),
      }),
    );
  }
  fromSearch(card: CardDto, delta: 1 | -1, printing: string | null, finish?: CardFinish) {
    const rows = this.byOracle().get(card.oracleId);
    // A row that names no printing stands for whichever one is shown, but only to remove it.
    const current =
      rows?.find((r) => r.scryfallId === printing) ??
      (delta === -1 ? rows?.find((r) => !r.scryfallId) : undefined);
    if (delta === -1 && !current) return;
    this.change(
      current ?? {
        id: 'pending-' + this.board() + '-' + (printing ?? card.oracleId),
        oracleId: card.oracleId,
        scryfallId: printing,
        quantity: 1,
        quantityFoil: 0,
        quantityEtched: 0,
        board: this.board(),
        cardDetails: card,
        notes: null,
        addedAt: '',
      },
      delta,
      finish,
    );
  }
}
