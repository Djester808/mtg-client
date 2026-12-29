import { Injectable, inject } from '@angular/core';
import { BoardKey } from '../../components/board-switch/board-switch.component';
import { HostChoices } from '../../components/collection-filters/collection-filters.component';
import { CardFilters, NO_BROKEN_CARD_HINT } from '../../models/card-filters';
import { deckStatus, judgedRows } from '../deck-status/deck-status';
import { CollectionCardDto } from '../../models/card.models';
import { DeckDetailDto } from '../../services/deck-api.service';
import { finishTotal } from '../../models/card-finishes';
import { CardGridFilterService } from '../../services/card-grid-filter.service';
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
  readonly filters = new CardFilters();
  board: BoardKey = 'main';
  /** Oracle ids in the account's collections; null until they are known. */
  owned: Set<string> | null = null;

  private boardMemo?: { deck: DeckDetailDto; board: BoardKey; cards: CollectionCardDto[] };

  /** The cards on the open board. */
  boardCards(deck: DeckDetailDto): CollectionCardDto[] {
    const m = this.boardMemo;
    if (m && m.deck === deck && m.board === this.board) return m.cards;
    let cards = deck.cards.filter((c) => (c.board ?? 'main') === this.board);
    // The commander has its own panel; leaving it in the grid double-counts it.
    if (this.board === 'main' && deck.commanderOracleId)
      cards = cards.filter((c) => !DeckCommanders.isSelected(deck, c));
    this.boardMemo = { deck, board: this.board, cards };
    return cards;
  }

  private shownMemo?: {
    base: CollectionCardDto[];
    owned: Set<string> | null;
    broken: Set<string>;
    key: string;
    cards: CollectionCardDto[];
  };

  /**
   * The open board narrowed by the bar. The shared rules are CardGridFilterService's, the
   * collection's too; ownership and rules are things only a deck can ask.
   */
  filtered(deck: DeckDetailDto): CollectionCardDto[] {
    const base = this.gridFilter.apply(this.boardCards(deck), this.filters.toState());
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

  /**
   * Cards the page marks as against a rule of the deck's format: in Commander the server's verdict,
   * elsewhere the card data and the server's cards together. While the deck is checked the last
   * list of the same format stands. A check still out or failed leaves the card data, which needs
   * no server and which only the other formats are read from (#1024).
   */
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
    const ids = new Set(this.legality.formatViolations(deck).map((c) => c.id));
    // Both are empty while a Commander deck is checked: its card marks are the verdict's.
    for (const card of deck.cards)
      if (this.legality.cardViolationType(card, deck)) ids.add(card.id);
    // Outside Commander the card data does not know every rule (copies, restricted, colours),
    // so the server's cards are listed too. A Commander deck's are marked above.
    if (deck.format !== 'commander')
      for (const { oracleId } of deck.legality?.cards ?? [])
        for (const card of judgedRows(deck, oracleId)) ids.add(card.id);
    return ids;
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
    cmc: [...present.cmc],
    rarities: [...present.rarities],
    set: [...sets]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
  // A lone value narrows nothing only when every card has it.
  const has: Record<keyof typeof facets, (c: CollectionCardDto) => boolean> = {
    types: (c) => !!c.cardDetails?.cardTypes?.some((type) => type === facets.types[0]),
    colors: (c) => !!c.cardDetails,
    cmc: (c) => !!c.cardDetails,
    rarities: (c) => c.cardDetails?.rarity === facets.rarities[0],
    set: (c) => !!c.cardDetails?.setCode,
  };
  const uniform = (Object.keys(has) as (keyof typeof facets)[]).filter(
    (key) => facets[key].length === 1 && cards.every(has[key]),
  );
  return { ...facets, tags: [], finish: [], condition: [], language: [], uniform };
}
