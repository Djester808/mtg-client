import { ownedPattern } from '../utils/owned-query';
import { escapeRegExp } from '../utils/regex.utils';
import { Injectable } from '@angular/core';
import { CollectionCardDto, CardType, ManaColor } from '../models/card.models';
import { CardFilterState, SortBy, SortDir } from '../models/card-filters';
import { CARD_FINISHES, FinishCounts, finishQuantity, finishTotal } from '../models/card-finishes';
import { CardFinish } from '../models/collection.models';
import { SelectMenuOption } from '../components/select-menu/select-menu.component';
import { matchesColorSelection } from '../utils/color-filter';

/**
 * How a grid cuts its cards into labelled sections. Both the deck grid and the collection
 * grid offer all of these.
 */
export type CardGroupMode =
  | 'price'
  | 'month'
  | 'none'
  | 'cmc'
  | 'name'
  | 'type'
  | 'subtype'
  | 'color'
  | 'color-identity'
  | 'rarity'
  | 'artist'
  | 'set'
  | 'creature-split';

/**
 * The facet values a set of cards actually contains, by chip code. A bar given this offers
 * only chips that would find something — a collection of red cards has no reason to show
 * six colour pips, four rarities and every mana value.
 */
export interface AvailableFacets {
  colors: ReadonlySet<string>;
  types: ReadonlySet<string>;
  rarities: ReadonlySet<string>;
  cmc: ReadonlySet<string>;
}

/** A labelled run of cards in a grid — one heading and the cards under it. */
export interface CardSection {
  label: string;
  key: string;
  cards: CollectionCardDto[];
  totalCount: number;
}

/**
 * The Group By picker's options, in the order they are offered. Lives here beside
 * `sections()` because two grids now show this list, and a mode present in one menu but
 * not the other is a mode the service can produce and a user cannot reach.
 */
export const CARD_GROUP_OPTIONS: SelectMenuOption[] = [
  // Every other mode imposes its own order inside each section, which overrides whatever
  // the Sort chips say. This one keeps the caller's order and draws no headings, so a grid
  // can still be a plain sorted list — the collection's behaviour before it had sections.
  { value: 'none', label: 'No grouping' },
  { value: 'cmc', label: 'Mana value' },
  { value: 'type', label: 'Type' },
  { value: 'creature-split', label: 'Creature / Non-Creature' },
  { value: 'name', label: 'Name' },
  { value: 'subtype', label: 'Subtype' },
  { value: 'color', label: 'Color' },
  { value: 'color-identity', label: 'Color Identity' },
  { value: 'rarity', label: 'Rarity' },
  { value: 'artist', label: 'Artist' },
  { value: 'set', label: 'Set' },
  { value: 'price', label: 'Price' },
  { value: 'month', label: 'Month added' },
];

/**
 * Section heading for a card type. A bare `+ 's'` rendered "Sorcerys" — wrong on the deck
 * for as long as grouping has existed, and now shown on the collection too.
 */
function pluralType(type: CardType): string {
  const name = CardType[type];
  return name.endsWith('y') ? `${name.slice(0, -1)}ies` : `${name}s`;
}

const COLOR_ORDER = ['White', 'Blue', 'Black', 'Red', 'Green', 'Multicolor', 'Colorless'];

const RARITY_ORDER = ['mythic', 'rare', 'uncommon', 'common', 'special', 'bonus'];

export const RARITY_LABEL: Record<string, string> = {
  mythic: 'Mythic Rare',
  rare: 'Rare',
  uncommon: 'Uncommon',
  common: 'Common',
  special: 'Special',
  bonus: 'Bonus',
};

const TYPE_ORDER: CardType[] = [
  CardType.Creature,
  CardType.Planeswalker,
  CardType.Instant,
  CardType.Sorcery,
  CardType.Enchantment,
  CardType.Artifact,
  CardType.Land,
];

const MANA_COLOR_LABEL: Partial<Record<ManaColor, string>> = {
  [ManaColor.White]: 'White',
  [ManaColor.Blue]: 'Blue',
  [ManaColor.Black]: 'Black',
  [ManaColor.Red]: 'Red',
  [ManaColor.Green]: 'Green',
};

const name = (c: CollectionCardDto): string => c.cardDetails?.name ?? '';
const mv = (c: CollectionCardDto): number => c.cardDetails?.manaValue ?? 0;
const byName = (a: CollectionCardDto, b: CollectionCardDto): number =>
  name(a).localeCompare(name(b));
const byCmcThenName = (a: CollectionCardDto, b: CollectionCardDto): number =>
  mv(a) - mv(b) || byName(a, b);

/** The one rule for what a land is: the Lands group, the curve and the deck's mana value 0. */
export function isLand(card: CollectionCardDto): boolean {
  return card.cardDetails?.cardTypes?.includes(CardType.Land) ?? false;
}

/** The name box matches on card name or on the oracle id, so an id can be pasted in. */
function matchesQuery(card: CollectionCardDto, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    (card.cardDetails?.name.toLowerCase().includes(q) ?? false) ||
    card.oracleId.toLowerCase().includes(q)
  );
}

// Colour matching lives in utils/color-filter.ts — the grid, the commander list, the forum
// list and the server all answer this question, and they used to answer it differently.

function matchesCmc(value: number, cmc: string | null): boolean {
  if (cmc === null) return true;
  if (cmc === '7+') return value >= 7;
  return cmc === '6+' ? value >= 6 : value === Number(cmc);
}

/** Price of the first finish actually present, shared by sorting and grouping. */
export function unitPrice(card: CollectionCardDto): number | null {
  const prices = card.cardDetails?.prices;
  return (
    (card.quantity > 0
      ? prices?.usd
      : card.quantityFoil > 0
        ? prices?.usdFoil
        : prices?.usdEtched) ?? null
  );
}

export function section(label: string, key: string, cards: CollectionCardDto[]): CardSection {
  return { label, key, cards, totalCount: cards.reduce((s, c) => s + finishTotal(c), 0) };
}

/** Groups by a per-card key, preserving first-seen order of the keys. */
export function bucket(
  cards: CollectionCardDto[],
  keyOf: (c: CollectionCardDto) => string,
): Map<string, CollectionCardDto[]> {
  const out = new Map<string, CollectionCardDto[]>();
  for (const c of cards) {
    const k = keyOf(c);
    const list = out.get(k);
    if (list) list.push(c);
    else out.set(k, [c]);
  }
  return out;
}

/** One card's value under a sort; null is unknown. */
function sortValue(c: CollectionCardDto, sort: SortBy): number | string | null {
  switch (sort) {
    case 'cmc':
      return mv(c);
    case 'quantity':
      return finishTotal(c);
    case 'added':
      return c.addedAt;
    case 'set':
      return c.cardDetails?.setCode ?? null;
    case 'rarity':
      return RARITY_ORDER.indexOf(c.cardDetails?.rarity ?? '');
    case 'price':
      return unitPrice(c);
    default:
      return name(c);
  }
}

/** The order of two cards under a sort: unknown values last either way, ties by name. */
export function compareCards(sort: SortBy, sortDir: SortDir) {
  const dir = sortDir === 'asc' ? 1 : -1;
  return (a: CollectionCardDto, b: CollectionCardDto): number => {
    if (sort !== 'name') {
      const x = sortValue(a, sort),
        y = sortValue(b, sort);
      if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
      const d =
        typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      if (d !== 0) return d * dir;
    }
    return byName(a, b) * dir;
  };
}

/** Each section's cards in the sort's order; the sections keep theirs. */
export function sortSections(
  sections: CardSection[],
  sort: SortBy,
  sortDir: SortDir,
): CardSection[] {
  const compare = compareCards(sort, sortDir);
  return sections.map((s) => ({ ...s, cards: [...s.cards].sort(compare) }));
}

/**
 * Filtering, sorting, same-card folding and section grouping for any grid of
 * `CollectionCardDto` — the collection grid and the deck grid both render one.
 *
 * Pure and memoized by input identity, the same shape as `deck-stats.service.ts`: both
 * grids bind these in a template, so they run on every change-detection pass and must not
 * re-scan the cards each time.
 *
 * It lives here rather than in a component because none of it needs a component — it is a
 * function of (cards, filter state), which is also what makes it testable without a
 * TestBed. It started as the collection's `CollectionFilterService`; the deck's grouping
 * was a private `computeGroups` in a 3000-line component and is now `sections()` below.
 */
@Injectable({ providedIn: 'root' })
export class CardGridFilterService {
  private ownedCards: CollectionCardDto[] | null = null;
  private readonly ownedMemo = new Map<string, CollectionCardDto | null>();
  ownedEntry(
    cards: CollectionCardDto[],
    oracleId: string,
    printing: string | null | undefined,
    language = 'en',
    preferredId?: string,
  ): CollectionCardDto | null {
    if (this.ownedCards !== cards) {
      this.ownedCards = cards;
      this.ownedMemo.clear();
    }
    const key = JSON.stringify([
      oracleId,
      printing === undefined ? '@any' : printing,
      language,
      preferredId,
    ]);
    if (this.ownedMemo.has(key)) return this.ownedMemo.get(key)!;
    const rows = cards.filter((c) => c.oracleId === oracleId && (c.language ?? 'en') === language);
    const preferred = rows.find((c) => c.id === preferredId);
    const pinned = printing
      ? (rows.find((c) => c.id === preferredId && c.scryfallId === printing) ??
        rows.find((c) => c.scryfallId === printing))
      : undefined;
    const value =
      printing === undefined
        ? (preferred ?? rows[0] ?? null)
        : (pinned ?? (rows.some((c) => c.scryfallId) ? null : (preferred ?? rows[0] ?? null)));
    this.ownedMemo.set(key, value);
    return value;
  }

  /** Serialises the state for memo comparison; Sets have no useful identity across edits. */
  stateKey(s: CardFilterState): string {
    return [
      s.query.trim(),
      s.finish,
      s.condition,
      s.language,
      s.tag,
      s.location,
      s.duplicatesOnly,
      s.matchCase,
      s.matchWord,
      s.regex,
      s.colorMode,
      [...s.colors].sort().join(''),
      [...s.types].sort().join('|'),
      [...s.rarities].sort().join('|'),
      s.cmc ?? '',
      s.landsOffCurve,
      s.set ?? '',
      s.sort,
      s.sortDir,
    ].join('~');
  }

  matches(card: CollectionCardDto, s: CardFilterState): boolean {
    const d = card.cardDetails;
    return (
      this.matchesOwnedQuery(card, s) &&
      (!s.finish || finishQuantity(card, s.finish as CardFinish) > 0) &&
      this.matchesFinishMetadata(card, s) &&
      (!s.language || card.language?.toLowerCase() === s.language.toLowerCase()) &&
      (!s.duplicatesOnly || finishTotal(card) > 1) &&
      (!s.location || (card.storageLocationId ?? 'none') === s.location) &&
      (!s.set || d?.setCode?.toLowerCase() === s.set) &&
      matchesColorSelection(d?.colorIdentity ?? [], s.colors, s.colorMode) &&
      (s.types.size === 0 || (d?.cardTypes ?? []).some((t) => s.types.has(t))) &&
      // A printing with no rarity recorded never matches a rarity filter — it is
      // unknown, not common.
      (s.rarities.size === 0 || s.rarities.has(d?.rarity ?? '')) &&
      (s.cmc === null || (!!d && matchesCmc(d.manaValue, s.cmc))) &&
      !(s.landsOffCurve && s.cmc === '0' && isLand(card))
    );
  }

  private matchesFinishMetadata(card: CollectionCardDto, s: CardFilterState): boolean {
    if (!s.condition && !s.tag) return true;
    const finishes = s.finish ? [s.finish as CardFinish] : CARD_FINISHES.map((f) => f.value);
    return finishes.some((f) => {
      if (finishQuantity(card, f) <= 0) return false;
      const data = card.finishData?.[f] ?? card;
      return (
        (!s.condition || data.condition?.toLowerCase() === s.condition.toLowerCase()) &&
        (!s.tag || !!data.tags?.some((t) => t.toLowerCase() === s.tag!.toLowerCase()))
      );
    });
  }
  private matchesOwnedQuery(card: CollectionCardDto, s: CardFilterState): boolean {
    if (s.regex) {
      const result = ownedPattern(s.query, s.matchCase, s.matchWord);
      return (
        !result.error &&
        (!result.pattern ||
          [card.cardDetails?.name ?? '', card.oracleId].some((v) =>
            result.pattern!.test(v.slice(0, 300)),
          ))
      );
    }
    if (!s.matchCase && !s.matchWord) return matchesQuery(card, s.query);
    const query = s.query.trim();
    if (!query) return true;
    const values = [card.cardDetails?.name ?? '', card.oracleId];
    if (s.matchWord) {
      const pattern = new RegExp('\\b' + escapeRegExp(query) + '\\b', s.matchCase ? '' : 'i');
      return values.some((v) => pattern.test(v));
    }
    return values.some((v) => v.includes(query));
  }

  private applyMemo: {
    cards: CollectionCardDto[];
    key: string;
    value: CollectionCardDto[];
  } | null = null;

  /** Matching cards in display order. Memoized on (cards identity, serialised state). */
  apply(cards: CollectionCardDto[], s: CardFilterState): CollectionCardDto[] {
    const key = this.stateKey(s);
    const m = this.applyMemo;
    if (m && m.cards === cards && m.key === key) return m.value;

    const value = cards.filter((c) => this.matches(c, s)).sort(compareCards(s.sort, s.sortDir));

    this.applyMemo = { cards, key, value };
    return value;
  }

  private groupMemo: {
    cards: CollectionCardDto[];
    choiceKey: string;
    value: { rows: CollectionCardDto[]; members: Map<string, CollectionCardDto[]> };
  } | null = null;

  /**
   * Collapses every copy of one card into a single row whose quantities are the totals.
   *
   * `choice` picks which member is displayed, by row id. A card owned in one set keeps
   * its *original* row object so tile identity (and therefore trackBy, and the DOM) does
   * not churn when grouping is toggled.
   */
  group(
    cards: CollectionCardDto[],
    choice: ReadonlyMap<string, string>,
  ): { rows: CollectionCardDto[]; members: Map<string, CollectionCardDto[]> } {
    const choiceKey = [...choice.entries()].sort().join('|');
    const m = this.groupMemo;
    if (m && m.cards === cards && m.choiceKey === choiceKey) return m.value;

    const members = bucket(cards, (c) => c.oracleId);

    const rows: CollectionCardDto[] = [];
    for (const [oracleId, group] of members) {
      if (group.length === 1) {
        rows.push(group[0]);
        continue;
      }
      const chosen = choice.get(oracleId);
      const display = group.find((r) => r.id === chosen) ?? group[0];
      rows.push({
        ...display,
        quantity: group.reduce((n, r) => n + r.quantity, 0),
        quantityFoil: group.reduce((n, r) => n + r.quantityFoil, 0),
        quantityEtched: group.reduce((n, r) => n + (r.quantityEtched ?? 0), 0),
      });
    }

    const value = { rows, members };
    this.groupMemo = { cards, choiceKey, value };
    return value;
  }

  /** Combined copies for a grouped card, or null when it is not grouped. */
  totals(members: ReadonlyMap<string, CollectionCardDto[]>, oracleId: string): FinishCounts | null {
    const rows = members.get(oracleId);
    if (!rows || rows.length < 2) return null;
    return {
      quantity: rows.reduce((n, r) => n + r.quantity, 0),
      quantityFoil: rows.reduce((n, r) => n + r.quantityFoil, 0),
      quantityEtched: rows.reduce((n, r) => n + (r.quantityEtched ?? 0), 0),
    };
  }

  private setOptionsMemo: { cards: CollectionCardDto[]; value: SelectMenuOption[] } | null = null;

  /**
   * The sets represented in these cards, for the bar's Set picker. Offering a set you own
   * nothing from is noise, so the list is derived from the cards rather than from the
   * whole of Scryfall. Memoized — the bar binds it.
   */
  setOptions(cards: CollectionCardDto[]): SelectMenuOption[] {
    const m = this.setOptionsMemo;
    if (m && m.cards === cards) return m.value;

    const seen = new Map<string, string>();
    for (const c of cards) {
      const code = c.cardDetails?.setCode;
      if (code) seen.set(code.toLowerCase(), code.toUpperCase());
    }
    const value: SelectMenuOption[] = [
      { value: '__all', label: 'All Sets' },
      ...[...seen.entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([lower, upper]) => ({ value: lower, label: upper, iconCode: lower })),
    ];

    this.setOptionsMemo = { cards, value };
    return value;
  }

  private facetsMemo: { cards: CollectionCardDto[]; value: AvailableFacets } | null = null;

  /**
   * Which facet values these cards actually contain, so the bar can offer only the chips
   * that would find something. Same idea as `setOptions` above, and memoized the same way.
   *
   * Two things this deliberately is not:
   *
   * A colour counts as present when *any* card's identity includes it, not when the pip
   * alone would match. Colour filtering means "within these colours", so in a pool of only
   * Boros cards neither R nor W matches on its own — testing that way would hide both pips
   * and leave the R+W combination that does match unreachable.
   *
   * And the caller must pass the *unfiltered* pool. Deriving this from the filtered result
   * would delete the chip you just used as soon as you used it, leaving no way to undo it.
   */
  facetsPresent(cards: CollectionCardDto[]): AvailableFacets {
    const m = this.facetsMemo;
    if (m && m.cards === cards) return m.value;

    const colors = new Set<string>();
    const types = new Set<string>();
    const rarities = new Set<string>();
    const cmc = new Set<string>();

    for (const c of cards) {
      const d = c.cardDetails;
      if (!d) continue;

      const identity = d.colorIdentity ?? [];
      for (const colour of identity) colors.add(String(colour).toUpperCase());
      // The two pseudo-pips are cardinality questions, so they are counted, not collected.
      if (identity.length === 0) colors.add('C');
      if (identity.length >= 2) colors.add('M');

      for (const t of d.cardTypes ?? []) types.add(String(t));
      if (d.rarity) rarities.add(d.rarity);
      const mv = d.manaValue ?? 0;
      cmc.add(mv >= 7 ? '7+' : String(mv));
    }

    const value: AvailableFacets = { colors, types, rarities, cmc };
    this.facetsMemo = { cards, value };
    return value;
  }

  private sectionsMemo: {
    cards: CollectionCardDto[];
    mode: CardGroupMode;
    value: CardSection[];
  } | null = null;

  /**
   * Cuts already-filtered cards into the labelled sections a grid renders.
   *
   * Memoized on (cards identity, mode). The caller's `cards` array must itself be stable
   * — the deck's `filteredCards` is memoized on (deck, board, query), so a change to any
   * of those produces a new array and re-cuts these sections, and nothing else does.
   */
  sections(cards: CollectionCardDto[], mode: CardGroupMode): CardSection[] {
    const m = this.sectionsMemo;
    if (m && m.cards === cards && m.mode === mode) return m.value;

    const value = this.computeSections(cards, mode);
    this.sectionsMemo = { cards, mode, value };
    return value;
  }

  /** The same cut for other cards than the grid's, which must not take the grid's memo. */
  cut(cards: CollectionCardDto[], mode: CardGroupMode): CardSection[] {
    return this.computeSections(cards, mode);
  }

  private computeSections(cards: CollectionCardDto[], mode: CardGroupMode): CardSection[] {
    switch (mode) {
      case 'none':
        // Untouched order — the caller has already sorted, and re-sorting here is what
        // makes the Sort control look broken.
        return [section('', 'none', cards)];
      case 'name':
        return [section('All Cards', 'all', [...cards].sort(byName))];
      case 'type':
        return this.byType(cards);
      case 'subtype':
        return this.bySubtype(cards);
      case 'color':
        return this.byColor(
          cards,
          (c) => {
            const pips = new Set(
              [...(c.cardDetails?.manaCost ?? '')].filter((ch) => 'WUBRG'.includes(ch)),
            );
            if (pips.size === 0) return 'Colorless';
            if (pips.size > 1) return 'Multicolor';
            if (pips.has('W')) return 'White';
            if (pips.has('U')) return 'Blue';
            if (pips.has('B')) return 'Black';
            if (pips.has('R')) return 'Red';
            return 'Green';
          },
          'color',
        );
      case 'color-identity':
        return this.byColor(
          cards,
          (c) => {
            const ci = c.cardDetails?.colorIdentity ?? [];
            if (ci.length === 0) return 'Colorless';
            if (ci.length > 1) return 'Multicolor';
            return MANA_COLOR_LABEL[ci[0]] ?? 'Colorless';
          },
          'ci',
        );
      case 'rarity':
        return this.byRarity(cards);
      case 'artist':
        return this.bySortedKey(cards, (c) => c.cardDetails?.artist ?? 'Unknown', 'artist');
      case 'set':
        return this.bySortedKey(
          cards,
          (c) => (c.cardDetails?.setCode ?? 'unknown').toUpperCase(),
          'set',
        );
      case 'price':
        return this.bySortedKey(
          cards,
          (c) => {
            const price = unitPrice(c);
            return price == null
              ? 'Unpriced'
              : price < 1
                ? 'Under $1'
                : price < 5
                  ? '$1–$4.99'
                  : price < 10
                    ? '$5–$9.99'
                    : price < 25
                      ? '$10–$24.99'
                      : '$25+';
          },
          'price',
        );
      case 'month':
        return this.bySortedKey(
          cards,
          (c) => (/^\d{4}-\d{2}/.test(c.addedAt) ? c.addedAt.slice(0, 7) : 'Unknown date'),
          'month',
        );
      case 'creature-split':
        return this.byCreatureSplit(cards);
      default:
        return this.byCmc(cards);
    }
  }

  private byType(cards: CollectionCardDto[]): CardSection[] {
    const sections: CardSection[] = [];
    for (const type of TYPE_ORDER) {
      const inType = cards
        .filter((c) => c.cardDetails?.cardTypes?.includes(type))
        .sort(byCmcThenName);
      if (inType.length) sections.push(section(pluralType(type), `type-${type}`, inType));
    }
    // A card with no type we order by (or none at all) still has to land somewhere.
    const typed = new Set(sections.flatMap((g) => g.cards.map((c) => c.id)));
    const rest = cards.filter((c) => !typed.has(c.id));
    if (rest.length) sections.push(section('Other', 'type-other', rest));
    return sections;
  }

  private bySubtype(cards: CollectionCardDto[]): CardSection[] {
    const buckets = bucket(cards, (c) => c.cardDetails?.subtypes?.[0] ?? 'Other');
    return [...buckets.keys()]
      .sort((a, b) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)))
      .map((key) => section(key, `subtype-${key}`, buckets.get(key)!));
  }

  private byColor(
    cards: CollectionCardDto[],
    labelOf: (c: CollectionCardDto) => string,
    keyPrefix: string,
  ): CardSection[] {
    const buckets = bucket(cards, labelOf);
    return COLOR_ORDER.filter((label) => (buckets.get(label)?.length ?? 0) > 0).map((label) =>
      section(label, `${keyPrefix}-${label}`, buckets.get(label)!),
    );
  }

  private byRarity(cards: CollectionCardDto[]): CardSection[] {
    const buckets = bucket(cards, (c) => c.cardDetails?.rarity ?? 'unknown');
    const known = RARITY_ORDER.filter((r) => buckets.has(r));
    const other = [...buckets.keys()].filter((r) => !RARITY_ORDER.includes(r)).sort();
    return [...known, ...other].map((r) =>
      section(RARITY_LABEL[r] ?? r, `rarity-${r}`, buckets.get(r)!),
    );
  }

  private bySortedKey(
    cards: CollectionCardDto[],
    keyOf: (c: CollectionCardDto) => string,
    keyPrefix: string,
  ): CardSection[] {
    const buckets = bucket(cards, keyOf);
    return [...buckets.keys()]
      .sort((a, b) => a.localeCompare(b))
      .map((key) => section(key, `${keyPrefix}-${key}`, buckets.get(key)!));
  }

  private byCreatureSplit(cards: CollectionCardDto[]): CardSection[] {
    const creatures = cards
      .filter((c) => c.cardDetails?.cardTypes?.includes(CardType.Creature) && !isLand(c))
      .sort(byCmcThenName);
    const nonCreatures = cards
      .filter((c) => !c.cardDetails?.cardTypes?.includes(CardType.Creature) && !isLand(c))
      .sort(byCmcThenName);
    const lands = cards.filter(isLand).sort(byName);

    const sections: CardSection[] = [];
    if (creatures.length) sections.push(section('Creatures', 'split-creatures', creatures));
    if (nonCreatures.length)
      sections.push(section('Non-Creatures', 'split-noncreatures', nonCreatures));
    if (lands.length) sections.push(section('Lands', 'split-lands', lands));
    return sections;
  }

  private byCmc(cards: CollectionCardDto[]): CardSection[] {
    const nonLands = cards.filter((c) => !isLand(c)).sort(byCmcThenName);
    const lands = cards.filter(isLand).sort(byName);

    const buckets = bucket(nonLands, (c) => (mv(c) >= 7 ? '7+' : String(mv(c))));
    const sections: CardSection[] = [];
    for (const key of ['0', '1', '2', '3', '4', '5', '6', '7+']) {
      const inBucket = buckets.get(key);
      if (inBucket?.length) sections.push(section(`Mana value ${key}`, `cmc-${key}`, inBucket));
    }
    if (lands.length) sections.push(section('Lands', 'lands', lands));
    return sections;
  }
}
