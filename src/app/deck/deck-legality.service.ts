import { groupedByName, judgedBoard, reason } from './card-rules';
import { DeckCommanders } from './deck-commanders';
import { Injectable } from '@angular/core';
import { CollectionCardDto } from '../models/card.models';
import { CardLegalityIssue, DeckDetailDto, DeckLegalityIssue } from '../services/deck-api.service';
import { finishTotal } from '../models/card-finishes';

const NO_WARNINGS: string[] = [];
function markType(issues: CardLegalityIssue[]) {
  if (issues.includes('Banned')) return 'banned';
  if (issues.includes('NotLegal')) return 'not-legal';
  if (issues.includes('Restricted')) return 'restricted';
  if (issues.includes('ColorIdentity'))
    return issues.includes('TooManyCopies') ? 'both' : 'color-id';
  return 'singleton';
}

/** What the Commander check says when the designation itself is the problem. */
export const COMMANDER_PROBLEMS = {
  NoCommander: 'Choose a commander.',
  CommanderNotInDeck: 'The commander is not in the main deck.',
  IneligibleCommander: 'This card cannot be a commander.',
  IncompatiblePair:
    'These two cannot be commanders together: their partner abilities do not match.',
} as const satisfies Partial<Record<DeckLegalityIssue, string>>;

/**
 * All deck-legality and power-level derivations, extracted from DeckDetailComponent.
 *
 * Every method is a pure function of the deck: no DOM, no store, no change detection.
 * The heavy derivations are computed once per deck emission and cached on the deck's
 * object identity — the store hands out a new deck object on every mutation, so identity
 * is a sound key. The violation classes are bound on every tile and the header reads the
 * arrays repeatedly, so without the cache this did O(N) deck scans per card per
 * change-detection pass (O(N²) at pointer-event frequency).
 */
@Injectable({ providedIn: 'root' })
export class DeckLegalityService {
  private cache: {
    deck: DeckDetailDto;
    singleton: CollectionCardDto[];
    colorId: CollectionCardDto[];
    banned: CollectionCardDto[];
    gameChangers: CollectionCardDto[];
    warnings: Map<string, string[]>;
    typeByCardId: Map<string, string | null>;
    oracleCounts: Map<string, number>;
    outsideColors: Map<string, string>;
  } | null = null;

  private cardCount(card: CollectionCardDto): number {
    return finishTotal(card);
  }

  commanderCard(deck: DeckDetailDto): CollectionCardDto | null {
    if (!deck.commanderOracleId) return null;
    return deck.cards.find((c) => c.oracleId === deck.commanderOracleId) ?? null;
  }

  private compute(deck: DeckDetailDto): NonNullable<typeof this.cache> {
    if (this.cache?.deck === deck) return this.cache;

    const entries = deck.legalityCheck ? [] : (deck.legality?.cards ?? []);
    const byOracle = new Map(entries.map((e) => [e.oracleId, e]));
    const byName = new Map(
      groupedByName(deck.format) ? entries.map((e) => [e.name.toLowerCase(), e]) : [],
    );
    const outsideColors = new Map<string, string>();
    const typeByCardId = new Map<string, string>();
    const warnings = new Map<string, string[]>();
    const singleton: CollectionCardDto[] = [],
      colorId: CollectionCardDto[] = [],
      banned: CollectionCardDto[] = [];
    const gameChangers = deck.cards.filter(
      (c) => (c.board ?? 'main') === 'main' && c.cardDetails?.gameChanger === true,
    );
    for (const c of deck.cards) {
      if (!judgedBoard(deck.format, c.board)) continue;
      const entry = byOracle.get(c.oracleId) ?? byName.get(c.cardDetails?.name.toLowerCase() ?? '');
      if (!entry?.issues.length) continue;
      const issues = entry.issues;
      warnings.set(
        c.id,
        issues.map((i) => reason[i]),
      );
      outsideColors.set(c.id, entry.outsideColors.join(''));
      const copies = issues.includes('TooManyCopies');
      const color = issues.includes('ColorIdentity');
      if (copies) singleton.push(c);
      if (color) colorId.push(c);
      if (issues.includes('Banned') || issues.includes('NotLegal')) banned.push(c);
      typeByCardId.set(c.id, markType(issues));
    }
    const oracleCounts = new Map<string, number>();
    for (const c of deck.cards) {
      const key = `${c.oracleId}|${c.board ?? 'main'}`;
      oracleCounts.set(key, (oracleCounts.get(key) ?? 0) + this.cardCount(c));
    }

    this.cache = {
      deck,
      singleton,
      colorId,
      banned,
      gameChangers,
      warnings,
      typeByCardId,
      oracleCounts,
      outsideColors,
    };
    return this.cache;
  }

  /** Non-basic cards with more than one total copy — violates singleton. */
  singletonViolations(deck: DeckDetailDto): CollectionCardDto[] {
    return this.compute(deck).singleton;
  }

  /** Cards whose color identity falls outside the commander's. */
  colorIdentityViolations(deck: DeckDetailDto): CollectionCardDto[] {
    return this.compute(deck).colorId;
  }

  /**
   * The colours that put a card outside the commanders' combined identity, as the server
   * judged them (CR 903.5c, 903.5d, 702.124c), e.g. "R". Empty when the verdict lists none.
   */
  outsideColors(card: CollectionCardDto, deck: DeckDetailDto): string {
    return this.compute(deck).outsideColors.get(card.id) ?? '';
  }

  /** Cards that are banned in Commander or not legal in it at all. */
  notLegalInCommander(deck: DeckDetailDto): CollectionCardDto[] {
    return this.compute(deck).banned;
  }

  /** Cards on the Commander game changers list (legal but flagged as highly impactful). */
  gameChangerCards(deck: DeckDetailDto): CollectionCardDto[] {
    return this.compute(deck).gameChangers;
  }

  /** All reasons on a saved row, in the verdict's order. */
  rowWarnings(card: CollectionCardDto, deck: DeckDetailDto) {
    return this.compute(deck).warnings.get(card.id) ?? NO_WARNINGS;
  }

  /** Total copies of a card across all records with the same oracleId on the same board. */
  totalOracleCount(card: CollectionCardDto, deck: DeckDetailDto): number {
    return this.compute(deck).oracleCounts.get(`${card.oracleId}|${card.board ?? 'main'}`) ?? 0;
  }

  gameChangerNames(deck: DeckDetailDto): string {
    return this.gameChangerCards(deck)
      .map((c) => c.cardDetails?.name ?? '')
      .join(', ');
  }

  /** Cards the deck's format allows as primary commander. */
  eligibleCommanders(deck: DeckDetailDto): CollectionCardDto[] {
    return deck.cards.filter((c) => DeckCommanders.eligible(c.cardDetails, deck.format));
  }

  /** Cards that grant an extra turn. */
  extraTurnCards(deck: DeckDetailDto): CollectionCardDto[] {
    return deck.cards.filter(
      (c) =>
        (c.board ?? 'main') === 'main' &&
        /takes? an extra turn/i.test(c.cardDetails?.oracleText ?? ''),
    );
  }

  /** Cards that destroy or exile all (or all nonbasic) lands. */
  mldCards(deck: DeckDetailDto): CollectionCardDto[] {
    return deck.cards.filter((c) => {
      if ((c.board ?? 'main') !== 'main') return false;
      const text = c.cardDetails?.oracleText ?? '';
      return (
        /destroy all (?:nonbasic )?lands/i.test(text) ||
        /exile all (?:\w+, )*lands/i.test(text) ||
        /destroy all permanents/i.test(text) ||
        /exile all permanents/i.test(text)
      );
    });
  }

  /** True if the deck can chain extra turns (2+ extra-turn spells, or 1 + graveyard recursion). */
  hasChainingExtraTurns(deck: DeckDetailDto): boolean {
    const etCards = this.extraTurnCards(deck);
    if (etCards.length === 0) return false;
    if (etCards.length >= 2) return true;
    return deck.cards
      .filter((c) => (c.board ?? 'main') === 'main')
      .some((c) => {
        const text = c.cardDetails?.oracleText ?? '';
        return (
          /return target (?:instant or sorcery |instant |sorcery )?card from your graveyard/i.test(
            text,
          ) ||
          /cast target (?:instant or sorcery |instant |sorcery )?card from your graveyard/i.test(
            text,
          ) ||
          /you may cast (?:a card|target (?:instant or sorcery|instant|sorcery)) from your graveyard/i.test(
            text,
          )
        );
      });
  }

  /** Estimated Commander Bracket (1–4). Bracket 5 is intent-based and not computed. */
  commanderBracket(deck: DeckDetailDto): number {
    const gcCount = this.gameChangerCards(deck).length;
    const mld = this.mldCards(deck).length > 0;
    const chain = this.hasChainingExtraTurns(deck);
    if (gcCount > 3 || mld || chain) return 4;
    if (gcCount > 0) return 3;
    if (this.extraTurnCards(deck).length > 0) return 2;
    return 1;
  }

  mldCardNames(deck: DeckDetailDto): string {
    return this.mldCards(deck)
      .map((c) => c.cardDetails?.name ?? '')
      .join(', ');
  }

  extraTurnCardNames(deck: DeckDetailDto): string {
    return this.extraTurnCards(deck)
      .map((c) => c.cardDetails?.name ?? '')
      .join(', ');
  }

  /**
   * The main board's size against the bounds the server sent with its verdict (CR 100.2a,
   * 903.5a): how to write it, and whether it is outside them. A deck with no verdict, or a
   * format with no bounds, is a plain number.
   */
  deckSize(deck: DeckDetailDto, total: number): { text: string; wrong: boolean } {
    const { minCards: min, maxCards: max } = deck.legality ?? {};
    const wrong = !deck.legalityCheck && !!deck.legality?.issues.includes('DeckSize');
    if (min == null) return { text: `${total}`, wrong };
    return { text: min === max ? `${total} of ${min}` : `${total} (at least ${min})`, wrong };
  }

  formatLabel(format: string | null): string {
    const labels: Record<string, string> = {
      commander: 'CMDR',
      brawl: 'BRAWL',
      oathbreaker: 'OATH',
      standard: 'STD',
      pioneer: 'PIO',
      modern: 'MOD',
      legacy: 'LEG',
      vintage: 'VIN',
      pauper: 'PAU',
    };
    return format ? (labels[format] ?? format.toUpperCase()) : 'FORMAT';
  }

  /** The server's verdict; a Commander deck it has not judged yet shows no violations. */
  hasCommanderViolations(deck: DeckDetailDto): boolean {
    return deck.format === 'commander' && deck.legality?.isLegal === false;
  }

  /** Why the commander designation is not legal, in words; null when it is. */
  commanderProblem(deck: DeckDetailDto): string | null {
    if (deck.format !== 'commander') return null;
    const problems: Partial<Record<DeckLegalityIssue, string>> = COMMANDER_PROBLEMS;
    const issue = deck.legality?.issues.find((i) => problems[i]);
    return issue ? problems[issue]! : null;
  }

  /** The note under a card in the not-legal panel: banned and never-legal read differently. */
  notLegalNote(card: CollectionCardDto, deck: DeckDetailDto): string {
    const issues = deck.legality?.cards.find((c) => c.oracleId === card.oracleId)?.issues ?? [];
    return issues.includes('Banned') ? 'Banned in Commander' : 'Not legal in Commander';
  }

  /** The primary mark; the accessible label lists every issue. */
  cardViolationType(card: CollectionCardDto, deck: DeckDetailDto): string | null {
    return this.compute(deck).typeByCardId.get(card.id) ?? null;
  }

  cardViolationClass(card: CollectionCardDto, deck: DeckDetailDto): string {
    const classes: string[] = [];
    const type = this.cardViolationType(card, deck);
    if (type !== null) classes.push(`violation-${type}`);
    if (deck.format === 'commander' && card.cardDetails?.gameChanger)
      classes.push('is-game-changer');
    return classes.join(' ');
  }
}
