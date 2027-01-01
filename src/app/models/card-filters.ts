import { COLOR_CHIPS } from '../components/filter-chips/filter-chip-sets';
import { ColorMode } from '../utils/color-filter';

export type SortBy = 'name' | 'cmc' | 'set' | 'rarity' | 'price' | 'quantity' | 'added';
export type SortDir = 'asc' | 'desc';

/**
 * The filter vocabulary as plain data — what `CardGridFilterService` takes. `CardFilters`
 * below is the same vocabulary as mutable UI state; this is the snapshot of it, so the
 * rules can be a pure function of their inputs.
 */
export interface CardFilterState {
  location?: string;
  finish?: string;
  condition?: string;
  language?: string;
  tag?: string;
  duplicatesOnly?: boolean;
  matchCase?: boolean;
  matchWord?: boolean;
  regex?: boolean;
  query: string;
  colorMode?: ColorMode;
  colors: ReadonlySet<string>;
  types: ReadonlySet<string>;
  rarities: ReadonlySet<string>;
  cmc: string | null;
  /** Decks only: a land has no place in the mana curve, so mana value 0 leaves it out. */
  landsOffCurve?: boolean;
  set: string | null;
  sort: SortBy;
  sortDir: SortDir;
}

export const EMPTY_FILTER: CardFilterState = {
  query: '',
  colors: new Set<string>(),
  types: new Set<string>(),
  rarities: new Set<string>(),
  cmc: null,
  set: null,
  sort: 'name',
  sortDir: 'asc',
};

/** The hint when "Breaks a rule" is all that empties a list: true only of the cards. */
export const NO_BROKEN_CARD_HINT = 'No card here breaks a rule.';

/**
 * The one filter vocabulary: which colours, types, rarities, cost and set are selected,
 * and how the results are ordered.
 *
 * The collection grid and the card search panel each had their own copy of this — same
 * concepts under different names (`fColors` vs `selectedColors`), which meant a fix or a
 * new facet had to be made twice and the two screens quietly disagreed about what a chip
 * meant. Held by composition rather than inheritance so a component can own one without
 * also inheriting a search pipeline it has no use for.
 *
 * Every facet is offered wherever the underlying field exists, rarity included — a
 * collection row carries its printing's rarity, so the grid filters on it like any other.
 */
export class CardFilters {
  colorMode: ColorMode;

  constructor(private readonly defaultMode: ColorMode = 'includes') {
    this.colorMode = defaultMode;
  }

  location = '';
  finish = '';
  condition = '';
  language = '';
  tag = '';
  duplicatesOnly = false;
  /** Decks only (DeckViewState applies both): the card is, or is not, in a collection. */
  owned: '' | 'owned' | 'missing' = '';
  /** Decks only: just the cards that break a rule of the deck's format. */
  breaksRule = false;
  matchCase = false;
  matchWord = false;
  regex = false;
  query = '';
  readonly colors = new Set<string>();
  readonly types = new Set<string>();
  readonly rarities = new Set<string>();
  cmc: string | null = null;
  set: string | null = null;
  sort: SortBy = 'name';
  sortDir: SortDir = 'asc';

  private static toggleIn(bag: Set<string>, value: string): void {
    if (bag.has(value)) bag.delete(value);
    else bag.add(value);
  }

  private colorNames = '';

  get colorLabel(): string {
    return this.colorMode[0].toUpperCase() + this.colorMode.slice(1) + ' ' + this.colorNames;
  }

  get includeColors(): string {
    return this.colorMode === 'includes' ? '' : this.colorNames;
  }

  get filterHint(): string {
    if (this.colors.size) return 'Try removing a color filter.';
    if (this.types.size) return 'Try removing a card type.';
    if (this.rarities.size) return 'Try removing a rarity.';
    if (this.set) return 'Try searching all sets.';
    if (this.cmc) return 'Try another mana value.';
    if (this.finish) return 'Try all finishes.';
    if (this.condition) return 'Try all conditions.';
    if (this.language) return 'Try all languages.';
    if (this.tag) return 'Try removing the tag.';
    if (this.location) return 'Try all locations.';
    if (this.duplicatesOnly) return 'Try turning off Duplicates only.';
    if (this.owned) return 'Try any card, owned or not.';
    if (this.breaksRule) return NO_BROKEN_CARD_HINT;
    return 'Try a shorter search.';
  }

  toggleColor(code: string): void {
    CardFilters.toggleIn(this.colors, code);
    const names = COLOR_CHIPS.filter(
      (chip) => chip.code !== 'C' && chip.code !== 'M' && this.colors.has(chip.code),
    ).map((chip) => chip.title!.toLowerCase());
    this.colorNames = new Intl.ListFormat('en').format(names);
  }

  toggleType(type: string): void {
    CardFilters.toggleIn(this.types, type);
  }

  toggleRarity(rarity: string): void {
    CardFilters.toggleIn(this.rarities, rarity);
  }

  /** Single-select: picking the active value clears it. */
  toggleCmc(value: string): void {
    this.cmc = this.cmc === value ? null : value;
  }

  selectSet(code: string | null): void {
    this.set = code;
  }

  setSort(field: SortBy): void {
    this.sort = field;
  }

  toggleSortDir(): void {
    this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
  }

  clear(): void {
    this.clearFilters();
    this.sort = 'name';
    this.sortDir = 'asc';
  }

  /** A collection's display order belongs to View, independent of the filters. */
  clearFilters(): void {
    this.location = '';
    this.finish = '';
    this.condition = '';
    this.language = '';
    this.tag = '';
    this.duplicatesOnly = false;
    this.owned = '';
    this.breaksRule = false;
    this.matchCase = false;
    this.matchWord = false;
    this.regex = false;
    this.query = '';
    this.colorMode = this.defaultMode;
    this.colors.clear();
    this.colorNames = '';
    this.types.clear();
    this.rarities.clear();
    this.cmc = null;
    this.set = null;
  }

  get hasAny(): boolean {
    return this.hasFacets || !!this.query.trim();
  }

  /**
   * A filter that two printings of one card can answer differently, so it may hide some of a
   * card's rows. Colour, type and mana value are the card's own, the same on every printing.
   */
  get splitsPrintings(): boolean {
    return !!this.finish || this.splitsBeyondFinish;
  }

  /** The same, for every such filter but Finish: these can hide copies of the shown finish. */
  get splitsBeyondFinish(): boolean {
    return (
      !!this.location ||
      !!this.condition ||
      !!this.language ||
      !!this.tag ||
      this.duplicatesOnly ||
      this.rarities.size > 0 ||
      this.set !== null
    );
  }

  /** Any filter other than the name search: facets, set, finish, tag and the rest. */
  get hasFacets(): boolean {
    return (
      !!this.location ||
      !!this.finish ||
      !!this.condition ||
      !!this.language ||
      !!this.tag ||
      this.duplicatesOnly ||
      !!this.owned ||
      this.breaksRule ||
      this.colors.size > 0 ||
      this.types.size > 0 ||
      this.rarities.size > 0 ||
      this.cmc !== null ||
      this.set !== null
    );
  }

  /** A snapshot for the pure filter service, which takes data and not this object. */
  toState(): CardFilterState {
    return {
      ...(this.location && { location: this.location }),
      finish: this.finish,
      condition: this.condition,
      language: this.language,
      tag: this.tag,
      duplicatesOnly: this.duplicatesOnly,
      matchCase: this.matchCase,
      matchWord: this.matchWord,
      regex: this.regex,
      query: this.query,
      ...(this.colors.size && { colorMode: this.colorMode }),
      colors: this.colors,
      types: this.types,
      rarities: this.rarities,
      cmc: this.cmc,
      set: this.set,
      sort: this.sort,
      sortDir: this.sortDir,
    };
  }

  /** A single selection lights one chip, or both parts of the legacy 6+ range. */
  activeAsSet(value: string | null): ReadonlySet<string> {
    if (value === '6+') return new Set(['6', '7+']);
    return value === null ? EMPTY_SET : new Set([value]);
  }
}

const EMPTY_SET: ReadonlySet<string> = new Set<string>();
