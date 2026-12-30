import {
  CardDto,
  CardType,
  ManaColor,
  CollectionCardDto,
  BRAWL_LEGALITY_KEY,
} from '../models/card.models';
import { finishTotal } from '../models/card-finishes';
import { CardLegalityIssue, DeckDetailDto } from '../services/deck-api.service';
import { colorIdentityViolations } from '../utils/card.utils';
import { DeckCommanders } from './deck-commanders';

export const reason: Record<CardLegalityIssue, string> = {
  ColorIdentity: 'Off color',
  TooManyCopies: 'Too many',
  Restricted: 'Restricted',
  Banned: 'Banned',
  NotLegal: 'Not legal',
};

/** A proposed add only: the deck is within the limit, and one more copy would break it. */
export const LIMIT_REACHED = 'Limit reached';

export function hasCommanders(format: string | null): boolean {
  return format === 'commander' || format === 'brawl';
}

/** The verdict aggregates boards. Side is counted only for its size in Commander and Brawl. */
export function judgedBoard(format: string | null, board?: string | null) {
  return board !== 'maybe' && (board !== 'side' || !hasCommanders(format));
}

/** Constructed verdicts group by English name and return just the first oracle id. */
export function groupedByName(format: string | null) {
  return !hasCommanders(format) && format !== 'oathbreaker';
}

export function judgedRows(deck: DeckDetailDto, oracleId: string): CollectionCardDto[] {
  const name = groupedByName(deck.format)
    ? deck.legality?.cards.find((c) => c.oracleId === oracleId)?.name.toLowerCase()
    : null;
  return deck.cards.filter(
    (c) =>
      judgedBoard(deck.format, c.board) &&
      (c.oracleId === oracleId || (!!name && c.cardDetails?.name.toLowerCase() === name)),
  );
}

const counts: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const landTypes = new Map([
  ['Plains', ManaColor.White],
  ['Island', ManaColor.Blue],
  ['Swamp', ManaColor.Black],
  ['Mountain', ManaColor.Red],
  ['Forest', ManaColor.Green],
]);

function landColors(card: CardDto) {
  if (!card.cardTypes?.includes(CardType.Land)) return [];
  return (card.subtypes ?? []).flatMap((type) => landTypes.get(type) ?? []);
}

/** CR 903.12e. Include the proposed copy when choosing the most frequent basic type. */
function brawlBasic(deck: SearchDeck) {
  const totals = new Map<string, number>();
  for (const row of deck.cards) {
    const card = row.cardDetails;
    if (!judgedBoard('brawl', row.board) || !card?.supertypes?.includes('Basic')) continue;
    for (const color of landColors(card))
      totals.set(color, (totals.get(color) ?? 0) + finishTotal(row));
  }
  return (colors: string[]) => {
    let best = '',
      count = 0;
    for (const color of landTypes.values()) {
      const n = (totals.get(color) ?? 0) + (colors.includes(color) ? 1 : 0);
      if (n > count) {
        best = color;
        count = n;
      }
    }
    return best;
  };
}

function outsideIdentity(
  card: CardDto,
  identity: readonly string[],
  preferred: ReturnType<typeof brawlBasic> | null,
) {
  const land: string[] = landColors(card);
  const basic = preferred && card.supertypes?.includes('Basic') ? preferred(land) : null;
  const colors = [...(card.colorIdentity ?? []), ...land];
  return colorIdentityViolations(colors, identity).some((c) => c !== basic || !land.includes(c));
}

/** Catalogue DTOs lack DeckLegality.CopyLimit. Mirror its named permissions only for a proposed add. */
function copyLimit(card: CardDto, standard: number) {
  if (card.supertypes?.includes('Basic') && card.cardTypes?.includes(CardType.Land))
    return Infinity;
  const permission = /A deck can have (?:any number of|up to (\w+)) cards named ([^.\r\n]+)\./gi;
  for (const [, count, name] of (card.oracleText ?? '').matchAll(permission)) {
    if (name.toLowerCase() !== card.name.toLowerCase()) continue;
    if (!count) return Infinity;
    return /^\d+$/.test(count) ? Number(count) : (counts[count.toLowerCase()] ?? standard);
  }
  return standard;
}

export type SearchDeck = Pick<
  DeckDetailDto,
  'cards' | 'format' | 'commanderOracleId' | 'secondaryCommanderOracleId'
>;

/**
 * As the server judges the card pool: anything but legal breaks it, a status the card lacks
 * included. Only a constructed format counts a restricted card as in.
 */
function poolProblem(status: string | undefined, format: string): 'Banned' | 'NotLegal' | null {
  if (status === 'banned') return 'Banned';
  if (status === 'legal' || (status === 'restricted' && groupedByName(format))) return null;
  return 'NotLegal';
}

/** Index the current deck once, then cache each prospective addition for the life of the search. */
export function searchWarnings(deck: SearchDeck, board: string) {
  const format = deck.format?.toLowerCase();
  const identity = DeckCommanders.identity(deck);
  const preferred =
    format === 'brawl' && identity?.every((c) => c === ManaColor.Colorless)
      ? brawlBasic(deck)
      : null;
  const byName = new Map<string, number>();
  if (format)
    for (const row of deck.cards) {
      const name = row.cardDetails?.name.toLowerCase();
      if (name && judgedBoard(format, row.board))
        byName.set(name, (byName.get(name) ?? 0) + finishTotal(row));
    }
  const memo = new WeakMap<CardDto, string[]>();
  const none: string[] = [];
  return (card: CardDto | null) => {
    // A prediction needs no verdict, so it stays through a check and rows do not jump.
    if (!card || !format || !judgedBoard(format, board)) return none;
    const prior = memo.get(card);
    if (prior) return prior;
    const found: string[] = [];
    const status =
      card.legalities?.[format === 'brawl' ? BRAWL_LEGALITY_KEY : format]?.toLowerCase();
    const pool = card.legalities && poolProblem(status, format);
    if (pool) found.push(reason[pool]);
    if (identity && outsideIdentity(card, identity, preferred)) found.push(reason.ColorIdentity);
    const copies = byName.get(card.name.toLowerCase()) ?? 0;
    if (copies && format !== 'oathbreaker') {
      const restricted = status === 'restricted' && groupedByName(format);
      const limit = restricted ? 1 : copyLimit(card, hasCommanders(format) ? 1 : 4);
      if (copies > limit) found.push(restricted ? reason.Restricted : reason.TooManyCopies);
      else if (copies === limit) found.push(LIMIT_REACHED);
    }
    memo.set(card, found);
    return found;
  };
}
