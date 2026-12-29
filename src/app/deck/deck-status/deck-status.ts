import { CollectionCardDto } from '../../models/card.models';
import {
  CardLegalityIssue,
  DeckDetailDto,
  DeckLegalityDto,
  DeckLegalityIssue,
} from '../../services/deck-api.service';
import { COMMANDER_PROBLEMS } from '../deck-legality.service';
import { DECK_FORMATS } from '../deck-formats';
import { finishTotal } from '../../models/card-finishes';

/** The format's name as the reader sees it; "No format" for a deck with none. */
export function formatName(format: string | null): string {
  return DECK_FORMATS.find((f) => f.value === format)?.label ?? format ?? 'No format';
}

/** What the reader can do about one problem. */
export type DeckFix = 'keep' | 'maybe' | 'remove' | 'add' | 'commander';

export interface DeckProblem {
  id: string;
  title: string;
  note: string;
  /** The row the problem is about; null for a problem of the whole deck. */
  card: CollectionCardDto | null;
  fixes: DeckFix[];
  /** How many copies a `keep` fix leaves. */
  keep: number;
}

export interface DeckCheck {
  label: string;
  /** Null while nobody has the answer: the deck is being checked, or the check failed. */
  ok: boolean | null;
}

/** The server's verdict on a deck, ready to draw. Nothing here judges a rule of its own. */
export interface DeckStatus {
  /** `unchecked` never reads as legal: no verdict yet, or cards the server could not read. */
  state: 'legal' | 'fix' | 'unchecked' | 'checking' | 'failed';
  /** Broken rules, counted as the deck list counts them: deck issues plus each card's issues. */
  count: number;
  label: string;
  problems: DeckProblem[];
  checks: DeckCheck[];
  /** What the panel says while the state is `unchecked`. */
  uncheckedNote: string;
}

/** The server judges no Oathbreaker construction rules, so no reload completes its check. */
function uncheckedNote(format: string): string {
  return format === 'oathbreaker'
    ? 'Not checked for this format yet.'
    : 'This deck is not fully checked. Check your connection and reload.';
}

/** Formats that allow one copy of a card; every other allows four. */
const SINGLETON_FORMATS = ['commander', 'brawl', 'oathbreaker'];

/** Brawl keeps Commander's construction rules (CR 903.12). */
const COMMANDER_FORMATS = ['commander', 'brawl'];

export function hasCommanders(format: string | null): boolean {
  return COMMANDER_FORMATS.includes(format ?? '');
}

/** A card's rows the rules count: never Maybe, nor Side where only its size counts (CR 903.5e). */
export function judgedRows(deck: DeckDetailDto, oracleId: string): CollectionCardDto[] {
  const side = !hasCommanders(deck.format);
  return deck.cards.filter(
    (c) => c.oracleId === oracleId && c.board !== 'maybe' && (side || c.board !== 'side'),
  );
}

const COMMANDER_ISSUES: readonly DeckLegalityIssue[] = [
  'NoCommander',
  'CommanderNotInDeck',
  'IneligibleCommander',
  'IncompatiblePair',
];

/** The status of a deck, or null for a deck with no format or one the server does not judge. */
export function deckStatus(deck: DeckDetailDto): DeckStatus | null {
  if (!deck.format) return null;
  const verdict = deck.legality;
  const note = uncheckedNote(deck.format);
  // Nobody has the answer yet, or the request for it failed: names only, no tick (#1024).
  if (deck.legalityCheck) {
    const failed = deck.legalityCheck === 'failed';
    return {
      state: failed ? 'failed' : 'checking',
      count: 0,
      label: failed ? 'Check failed' : 'Checking…',
      problems: [],
      checks: checks(deck).map(({ label }) => ({ label, ok: null })),
      uncheckedNote: failed ? (deck.legalityError ?? '') : 'Checking the deck…',
    };
  }
  // Only a Commander deck promises a verdict: it says so while it waits for one.
  if (!verdict) {
    return deck.format === 'commander'
      ? {
          state: 'unchecked',
          count: 0,
          label: 'Not checked',
          problems: [],
          checks: [],
          uncheckedNote: note,
        }
      : null;
  }

  const format = formatName(deck.format);
  const problems: DeckProblem[] = [];
  for (const issue of verdict.issues) problems.push(deckProblem(issue, deck, format));
  for (const entry of verdict.cards) problems.push(...cardProblems(entry, deck, format));

  const count = problems.length;
  const state =
    count > 0 || !verdict.isLegal ? 'fix' : verdict.isComplete === false ? 'unchecked' : 'legal';
  const label = state === 'fix' ? `${count} to fix` : state === 'legal' ? 'Legal' : 'Not checked';
  return { state, count, label, problems, checks: checks(deck), uncheckedNote: note };
}

/** One problem per rule a card breaks, with the fixes its rows allow. */
function cardProblems(
  entry: DeckLegalityDto['cards'][number],
  deck: DeckDetailDto,
  format: string,
): DeckProblem[] {
  const rows = judgedRows(deck, entry.oracleId);
  const card = rows.find((c) => (c.board ?? 'main') === 'main') ?? rows[0] ?? null;
  // The server's limit per card (Seven Dwarves has 7). An older server sends none: the
  // format's usual limit is said, and copies are not cut down to a number that is a guess.
  const limit = entry.limit ?? (SINGLETON_FORMATS.includes(deck.format!) ? 1 : 4);
  return entry.issues.map((issue) => {
    const max = issue === 'Restricted' ? 1 : limit;
    const canKeep = issue === 'Restricted' || (issue === 'TooManyCopies' && entry.limit != null);
    return {
      id: `${entry.oracleId}-${issue}`,
      title: entry.name,
      note: cardNote(issue, format, entry.copies, max, entry.outsideColors.join('')),
      card,
      fixes: !card ? [] : canKeep ? ['keep', 'maybe', 'remove'] : ['maybe', 'remove'],
      keep: max,
    };
  });
}

function deckProblem(issue: DeckLegalityIssue, deck: DeckDetailDto, format: string): DeckProblem {
  const base = { id: issue, card: null, keep: 0 };
  if (issue === 'DeckSize') {
    const { minCards: min, maxCards: max, cardCount } = deck.legality!;
    const need = min === max ? `exactly ${min}` : `at least ${min}`;
    return {
      ...base,
      title: 'Card count',
      note: `${cardCount} cards. ${format} needs ${need}.`,
      fixes: min != null && cardCount < min ? ['add'] : [],
    };
  }
  if (issue === 'SideboardSize') {
    return { ...base, title: 'Sideboard', note: 'The sideboard is too large.', fixes: [] };
  }
  return {
    ...base,
    title: 'Commander',
    note: COMMANDER_PROBLEMS[issue],
    fixes: ['commander'],
  };
}

function cardNote(
  issue: CardLegalityIssue,
  format: string,
  copies: number,
  max: number,
  colors: string,
): string {
  switch (issue) {
    case 'TooManyCopies':
      return `${copies} copies. The limit is ${max}.`;
    case 'Restricted':
      return `${copies} copies. Restricted to 1 in ${format}.`;
    case 'ColorIdentity':
      return `Outside your commander's colors: ${colors}.`;
    case 'Banned':
      return `Banned in ${format}.`;
    default:
      return `Not legal in ${format}.`;
  }
}

/** Every check the deck page showed, each passed or not by the server's issues. */
function checks(deck: DeckDetailDto): DeckCheck[] {
  const verdict = deck.legality;
  const has = (...wanted: string[]) =>
    !!verdict &&
    (verdict.issues.some((i) => wanted.includes(i)) ||
      verdict.cards.some((c) => c.issues.some((i) => wanted.includes(i))));
  const cardCheck = { label: 'Card count', ok: !has('DeckSize') };
  const copies = !has('TooManyCopies', 'Restricted');
  const legal = { label: 'Legality', ok: !has('Banned', 'NotLegal') };
  if (hasCommanders(deck.format)) {
    return [
      cardCheck,
      { label: 'Commander', ok: !has(...COMMANDER_ISSUES) },
      { label: 'Singleton', ok: copies },
      { label: 'Color identity', ok: !has('ColorIdentity') },
      legal,
    ];
  }
  return [
    cardCheck,
    { label: 'Sideboard', ok: !has('SideboardSize') },
    { label: 'Copies', ok: copies },
    legal,
  ];
}

/** A copy count to set on one row, or null to remove the row. */
export interface KeepChange {
  card: CollectionCardDto;
  request: { quantity: number; quantityFoil: number; quantityEtched: number } | null;
}

/**
 * The changes that leave `keep` copies of a card across the boards the rules count (see
 * `judgedRows`), the main board's copies first. A row gives up its non-foil copies first,
 * as the minus button does.
 */
export function keepCopies(deck: DeckDetailDto, oracleId: string, keep: number): KeepChange[] {
  const rank = (c: CollectionCardDto) => ((c.board ?? 'main') === 'main' ? 0 : 1);
  const rows = judgedRows(deck, oracleId).sort((a, b) => rank(a) - rank(b));
  let room = keep;
  const changes: KeepChange[] = [];
  for (const card of rows) {
    const total = finishTotal(card);
    const stays = Math.min(room, total);
    room -= stays;
    if (stays === total) continue;
    if (stays === 0) {
      changes.push({ card, request: null });
      continue;
    }
    let cut = total - stays;
    const take = (n: number) => {
      const taken = Math.min(n, cut);
      cut -= taken;
      return n - taken;
    };
    const quantity = take(card.quantity);
    const quantityFoil = take(card.quantityFoil);
    const quantityEtched = take(card.quantityEtched ?? 0);
    changes.push({ card, request: { quantity, quantityFoil, quantityEtched } });
  }
  return changes;
}
