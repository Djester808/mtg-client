import { Injectable, inject } from '@angular/core';
import { BoardKey } from '../../components/board-switch/board-switch.component';
import { HostChoices } from '../../components/collection-filters/collection-filters.component';
import { CardFilters, CardFilterState, NO_BROKEN_CARD_HINT } from '../../models/card-filters';
import { deckStatus } from '../deck-status/deck-status';
import { CollectionCardDto } from '../../models/card.models';
import { DeckDetailDto } from '../../services/deck-api.service';
import { finishTotal } from '../../models/card-finishes';
import {
  CardGridFilterService,
  CardGroupMode,
  isLand,
} from '../../services/card-grid-filter.service';
import { CollectionChoices } from '../../services/collection-api.service';
import { DeckCommanders } from '../deck-commanders';
import { DeckLegalityService } from '../deck-legality.service';

/**
 * The deck state the bar reads: the open board and its filters, with what follows from them.
 * One per deck page. Everything is memoized, because the template asks on every pass.
 */
@Injectable()
export class DeckViewState {
  private readonly gridFilter = inject(CardGridFilterService);
  private readonly legality = inject(DeckLegalityService);
  filters = new CardFilters();
  board: BoardKey = 'main';
  /** Oracle ids in the account's collections; null until they are known. */
  owned: Set<string> | null = null;

  private boardMemo?: { deck: DeckDetailDto; board: BoardKey; cards: CollectionCardDto[] };

  /** The cards on the open board. */
  boardCards(deck: DeckDetailDto): CollectionCardDto[] {
    const m = this.boardMemo;
    // A new verdict changes the marks, not the order or membership of the open board.
    if (
      m &&
      m.board === this.board &&
      m.deck.cards === deck.cards &&
      m.deck.commanderOracleId === deck.commanderOracleId &&
      m.deck.secondaryCommanderOracleId === deck.secondaryCommanderOracleId
    )
      return m.cards;
    let cards = deck.cards.filter((c) => (c.board ?? 'main') === this.board);
    // The commander has its own panel; leaving it in the grid double-counts it.
    if (this.board === 'main' && deck.commanderOracleId)
      cards = cards.filter((c) => !DeckCommanders.isSelected(deck, c));
    this.boardMemo = { deck, board: this.board, cards };
    return cards;
  }

  private stacks?: { cards: CollectionCardDto[]; mode: CardGroupMode; count: number };

  /** Filters hide stacks without changing the width the full board gives them.
   * Cache separately so the filtered and full cuts do not evict each other on every pass. */
  stackCount(deck: DeckDetailDto, mode: CardGroupMode): number {
    const cards = this.boardCards(deck);
    if (this.stacks?.cards !== cards || this.stacks.mode !== mode) {
      this.stacks = { cards, mode, count: this.gridFilter.sections(cards, mode).length };
    }
    return this.stacks.count;
  }

  private shownMemo?: {
    base: CollectionCardDto[];
    owned: Set<string> | null;
    broken: Set<string>;
    key: string;
    cards: CollectionCardDto[];
  };

  /** The bar's choices as the shared rules read them for a deck. */
  private state(): CardFilterState {
    return { ...this.filters.toState(), landsOffCurve: true };
  }

  /**
   * The open board narrowed by the bar. The shared rules are CardGridFilterService's, the
   * collection's too; ownership and rules are things only a deck can ask.
   */
  filtered(deck: DeckDetailDto): CollectionCardDto[] {
    const base = this.gridFilter.apply(this.boardCards(deck), this.state());
    const { owned: want, breaksRule } = this.filters;
    if (!want && !breaksRule) return base;
    const broken = this.broken(deck);
    const key = `${want} ${breaksRule}`;
    const m = this.shownMemo;
    if (m && m.base === base && m.owned === this.owned && m.broken === broken && m.key === key)
      return m.cards;
    const cards = base.filter(
      (c) => this.hasOwnership(c, want) && (!breaksRule || broken.has(c.id)),
    );
    this.shownMemo = { base, owned: this.owned, broken, key, cards };
    return cards;
  }

  /** Unknown ownership hides nothing. */
  private hasOwnership(card: CollectionCardDto, want: '' | 'owned' | 'missing'): boolean {
    return !want || !this.owned || this.owned.has(card.oracleId) === (want === 'owned');
  }

  private brokenMemo?: { deck: DeckDetailDto; ids: Set<string> };

  /** The last list a verdict gave, with the deck and format it was for. */
  private judged?: { key: string; ids: Set<string> };

  /** Keep the same format's filtered rows in place during an edit. The marks themselves clear. */
  private broken(deck: DeckDetailDto): Set<string> {
    if (this.brokenMemo?.deck === deck) return this.brokenMemo.ids;
    const key = `${deck.id} ${deck.format}`;
    const ids = this.ruledOut(deck);
    if (!deck.legalityCheck) this.judged = { key, ids };
    else if (deck.legalityCheck === 'pending' && this.judged?.key === key)
      for (const id of this.judged.ids) ids.add(id);
    this.brokenMemo = { deck, ids };
    return ids;
  }

  /** What the deck as it stands rules out, before any memory of an earlier verdict. */
  private ruledOut(deck: DeckDetailDto): Set<string> {
    return new Set(
      deck.cards.filter((c) => this.legality.cardViolationType(c, deck)).map((c) => c.id),
    );
  }

  /**
   * What stands in for "No card here breaks a rule." when the deck breaks one all the same, or
   * was not fully checked: the drawer's own words.
   */
  ruleNotes(deck: DeckDetailDto): string[] {
    if (this.filters.filterHint !== NO_BROKEN_CARD_HINT) return [];
    const status = deckStatus(deck);
    if (status?.state === 'fix') return status.problems.map((p) => `${p.title}: ${p.note}`);
    return status?.state === 'unchecked' ? [status.uncheckedNote] : [];
  }

  private countMemo?: { cards: CollectionCardDto[]; copies: number };

  /** Copies, not rows: what the board switch counts. */
  private copiesOf(cards: CollectionCardDto[]): number {
    return cards.reduce((n, c) => n + finishTotal(c), 0);
  }

  copies(deck: DeckDetailDto): number {
    const cards = this.boardCards(deck);
    if (this.countMemo?.cards !== cards) this.countMemo = { cards, copies: this.copiesOf(cards) };
    return this.countMemo.copies;
  }

  shownCopies(deck: DeckDetailDto): number {
    return this.copiesOf(this.filtered(deck));
  }

  private insightsMemo?: { shown: CollectionCardDto[]; filters: CardFilters; commanders: number };

  /** The bar mutates its object in place. A new filtered result also invalidates the chart marks. */
  insights(deck: DeckDetailDto) {
    const shown = this.filtered(deck);
    if (this.insightsMemo?.shown === shown) return this.insightsMemo;
    const filters = this.filters;
    const commanders =
      this.board === 'main'
        ? new Set(
            deck.cards
              .filter(
                (c) =>
                  (c.board ?? 'main') === 'main' &&
                  DeckCommanders.isSelected(deck, c) &&
                  this.gridFilter.matches(c, this.state()) &&
                  this.hasOwnership(c, filters.owned) &&
                  (!filters.breaksRule || this.broken(deck).has(c.id)),
              )
              .map((c) => c.oracleId),
          ).size
        : 0;
    return (this.insightsMemo = { shown, filters, commanders });
  }

  private choicesMemo?: {
    cards: CollectionCardDto[];
    owned: Set<string> | null;
    broken: Set<string>;
    value: HostChoices;
  };

  /** The facet values of the open board, never of the filtered result. */
  choices(deck: DeckDetailDto): HostChoices {
    const cards = this.boardCards(deck);
    const broken = this.broken(deck);
    const m = this.choicesMemo;
    if (m && m.cards === cards && m.owned === this.owned && m.broken === broken) return m.value;
    const value = {
      choices: boardChoices(cards, this.gridFilter),
      ownership: !!this.owned && splits(cards, (c) => this.owned!.has(c.oracleId)),
      rules: splits(cards, (c) => broken.has(c.id)),
    };
    this.choicesMemo = { cards, owned: this.owned, broken, value };
    return value;
  }
}

/** Some cards pass and some do not. */
function splits(cards: CollectionCardDto[], test: (card: CollectionCardDto) => boolean): boolean {
  return cards.some(test) && !cards.every(test);
}

/** A board's facets in the shape the server describes a binder, so one panel reads both. */
function boardChoices(
  cards: CollectionCardDto[],
  gridFilter: CardGridFilterService,
): CollectionChoices {
  const present = gridFilter.facetsPresent(cards);
  // A card carries its set's code, not its name, so the code is the label.
  const sets = new Map<string, string>();
  for (const { cardDetails: d } of cards)
    if (d?.setCode) sets.set(d.setCode.toLowerCase(), d.setCode.toUpperCase());
  const facets = {
    types: [...present.types],
    colors: [...present.colors],
    // Mana value 0 is offered only where something other than a land costs 0.
    cmc: [...present.cmc].filter(
      (v) => v !== '0' || cards.some((c) => c.cardDetails?.manaValue === 0 && !isLand(c)),
    ),
    rarities: [...present.rarities],
    set: [...sets]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
  // A lone value narrows nothing only when every card has it.
  const has: Record<keyof typeof facets, (c: CollectionCardDto) => boolean> = {
    types: (c) => !!c.cardDetails?.cardTypes?.some((type) => type === facets.types[0]),
    colors: (c) => !!c.cardDetails,
    cmc: (c) => !!c.cardDetails && !isLand(c),
    rarities: (c) => c.cardDetails?.rarity === facets.rarities[0],
    set: (c) => !!c.cardDetails?.setCode,
  };
  const uniform = (Object.keys(has) as (keyof typeof facets)[]).filter(
    (key) => facets[key].length === 1 && cards.every(has[key]),
  );
  return { ...facets, tags: [], finish: [], condition: [], language: [], uniform };
}
