import { computed, inject, Injectable, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { BoardKey } from '../../components/board-switch/board-switch.component';
import { CardSearchPanelComponent } from '../../components/card-search-panel/card-search-panel.component';
import { CardDto, CollectionCardDto } from '../../models/card.models';
import { EMPTY_FILTER } from '../../models/card-filters';
import { collectionValuation } from '../../models/collection-valuation';
import { CardGridFilterService, CardSection } from '../../services/card-grid-filter.service';
import { DeckDetailDto, CardLegalityIssue } from '../../services/deck-api.service';
import { DeckActions } from '../../store/deck/deck.actions';
import { colorIdentityViolations, isUnowned } from '../../utils/card.utils';
import { colorSelectionToken } from '../../utils/color-filter';
import { COMMANDER_PROBLEMS, DeckLegalityService } from '../deck-legality.service';

const reason: Record<CardLegalityIssue, string> = {
  ColorIdentity: 'Off color',
  TooManyCopies: 'Too many',
  Restricted: 'Too many',
  Banned: 'Banned',
  NotLegal: 'Not legal',
};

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
      (c) => (c.board ?? 'main') === 'main' && this.isUnowned(c.oracleId),
    );
    const { copies, value, priced } = collectionValuation(cards);
    return { count: copies, cost: value, unpriced: copies - priced };
  });
  readonly identity = computed(() => {
    const deck = this.deck();
    const main = deck.cards.filter((c) => (c.board ?? 'main') === 'main');
    const commander = main.find((c) => c.oracleId === deck.commanderOracleId)?.cardDetails;
    if (!commander || (deck.format !== 'commander' && deck.format !== 'brawl')) return null;
    const partner = main.find((c) => c.oracleId === deck.secondaryCommanderOracleId);
    return [...(commander.colorIdentity ?? []), ...(partner?.cardDetails?.colorIdentity ?? [])];
  });
  /** What an empty, unfiltered search asks for: colorless and the commander's colors. The query
   *  language has no legality word, so the format cannot narrow it. */
  readonly startQuery = computed(() => {
    const identity = this.identity();
    return identity && colorSelectionToken(new Set([...identity, 'C']));
  });
  readonly errors = computed(
    () =>
      new Map(this.deck().legality?.cards.map((c) => [c.oracleId, c.issues.map((i) => reason[i])])),
  );
  readonly rules = computed(() => {
    const deck = this.deck();
    const lines: string[] = [];
    if (deck.legality?.issues.includes('DeckSize')) {
      if (deck.format === 'commander') lines.push('Main must have 100 cards.');
      else if (deck.format === 'brawl') lines.push('Main must have exactly 60 cards.');
      else lines.push('Main must have at least 60 cards.');
    }
    if (deck.legality?.issues.includes('SideboardSize')) lines.push('Check the sideboard size.');
    const problem =
      deck.format === 'brawl' && deck.legality?.issues.includes('NoCommander')
        ? COMMANDER_PROBLEMS.NoCommander
        : this.legality.commanderProblem(deck);
    if (problem) lines.push(problem);
    for (const card of deck.legality?.cards ?? [])
      for (const issue of card.issues) lines.push(card.name + ' · ' + reason[issue]);
    if (!deck.legality)
      for (const card of this.legality.formatViolations(deck))
        lines.push(card.cardDetails?.name + ' · Not legal');
    return lines;
  });
  private readonly clean: string[] = [];
  private readonly offColor = ['Off color'];
  warnings(card: CardDto | null, oracleId: string) {
    const issues = this.errors().get(oracleId);
    if (issues?.length && this.board() === 'main') return issues;
    const identity = this.identity();
    return identity && card && colorIdentityViolations(card.colorIdentity, identity).length
      ? this.offColor
      : this.clean;
  }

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

  change(row: CollectionCardDto, delta: 1 | -1) {
    this.store.dispatch(DeckActions.buildStep({ deckId: this.deck().id, row, delta }));
  }
  fromSearch(card: CardDto, delta: 1 | -1, printing: string | null) {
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
    );
  }
}
