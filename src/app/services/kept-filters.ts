import {
  CMC_VALUES,
  COLOR_CHIPS,
  RARITY_CHIPS,
  SEARCH_TYPE_CHIPS,
} from '../components/filter-chips/filter-chip-sets';
import { CARD_FINISHES } from '../models/card-finishes';
import { CardFilters, SortBy } from '../models/card-filters';
import type { CollectionChoices } from './collection-api.service';

/**
 * The filters, the search and the sort chosen in one binder or deck, kept for this tab
 * (MtgEngine#1081): they survive a reload and leaving the page, a new tab starts clean, and
 * sign-out drops them. What is read back is checked value by value, so an old or broken
 * entry never becomes a filter that no chip names.
 */
export type FilterPlace = 'binder' | 'deck';

const PREFIX = 'compleat.filters.v1.';

/** `owner` is the account the page shows: another tab can replace the stored token. */
function key(owner: string | null, place: FilterPlace, id: string): string | null {
  return owner && `${PREFIX}${owner}.${place}.${id}`;
}

const text = (value: unknown, max = 200): string =>
  typeof value === 'string' && value.length <= max ? value : '';

const oneOf = <T extends string>(value: unknown, known: readonly T[], otherwise: T): T =>
  known.includes(value as T) ? (value as T) : otherwise;

const manyOf = (value: unknown, known: readonly string[]): string[] =>
  Array.isArray(value) ? known.filter((code) => value.includes(code)) : [];

const codes = (chips: readonly { code: string }[]): string[] => chips.map((c) => c.code);

const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'] as const;
const SORTS: readonly SortBy[] = ['name', 'cmc', 'set', 'rarity', 'price', 'quantity', 'added'];
const FLAGS = ['duplicatesOnly', 'breaksRule', 'matchCase', 'matchWord', 'regex'] as const;

/** Every field, as plain data: the same shape `apply` reads back. */
function snapshot(f: CardFilters): Record<string, unknown> {
  return {
    query: f.query,
    colorMode: f.colorMode,
    colors: [...f.colors],
    types: [...f.types],
    rarities: [...f.rarities],
    cmc: f.cmc,
    set: f.set,
    location: f.location,
    finish: f.finish,
    condition: f.condition,
    language: f.language,
    tag: f.tag,
    owned: f.owned,
    sort: f.sort,
    sortDir: f.sortDir,
    ...Object.fromEntries(FLAGS.map((flag) => [flag, f[flag]])),
  };
}

function apply(f: CardFilters, saved: Record<string, unknown>): void {
  f.query = text(saved['query']);
  f.location = text(saved['location'], 100);
  f.language = text(saved['language'], 20);
  f.tag = text(saved['tag']);
  f.set = text(saved['set'], 20) || null;
  f.finish = oneOf(saved['finish'], ['', ...CARD_FINISHES.map((c) => c.value)], '');
  f.condition = oneOf(saved['condition'], ['', ...CONDITIONS], '');
  f.cmc = oneOf(saved['cmc'], ['', ...CMC_VALUES, '6+'], '') || null;
  for (const code of manyOf(saved['colors'], codes(COLOR_CHIPS))) f.toggleColor(code);
  for (const type of manyOf(saved['types'], codes(SEARCH_TYPE_CHIPS))) f.toggleType(type);
  for (const rarity of manyOf(saved['rarities'], codes(RARITY_CHIPS))) f.toggleRarity(rarity);
  if (f.colors.size)
    f.colorMode = oneOf(saved['colorMode'], ['includes', 'only', 'exactly'], 'includes');
  f.owned = oneOf(saved['owned'], ['', 'owned', 'missing'], '');
  f.sort = oneOf(saved['sort'], SORTS, 'name');
  f.sortDir = oneOf(saved['sortDir'], ['asc', 'desc'], 'asc');
  for (const flag of FLAGS) f[flag] = saved[flag] === true;
}

const DEFAULTS = JSON.stringify(snapshot(new CardFilters()));

/** Writes what is chosen now; nothing chosen leaves no entry. */
export function keepFilters(
  owner: string | null,
  place: FilterPlace,
  id: string,
  filters: CardFilters,
): void {
  const at = key(owner, place, id);
  if (!at) return;
  const chosen = JSON.stringify(snapshot(filters));
  try {
    if (chosen === DEFAULTS) sessionStorage.removeItem(at);
    else sessionStorage.setItem(at, chosen);
  } catch {
    // A full or blocked store only means nothing is kept.
  }
}

/** Puts the kept choices into fresh `filters`; false when there is nothing usable. */
export function restoreFilters(
  owner: string | null,
  place: FilterPlace,
  id: string,
  filters: CardFilters,
): boolean {
  const at = key(owner, place, id);
  if (!at) return false;
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(at) ?? 'null');
    if (!saved || typeof saved !== 'object') return false;
    apply(filters, saved as Record<string, unknown>);
  } catch {
    return false;
  }
  return JSON.stringify(snapshot(filters)) !== DEFAULTS;
}

/** Sign-out, or a change of account. */
export function forgetKeptFilters(): void {
  for (const name of Object.keys(sessionStorage))
    if (name.startsWith(PREFIX)) sessionStorage.removeItem(name);
}

/** The values only the binder itself can vouch for. */
export type NamedFilters = Pick<CardFilters, 'set' | 'tag' | 'location' | 'language'>;

/**
 * Drops a kept set, tag, location or language the binder no longer has. Only a value still
 * as `asked` is judged: one chosen since came from the binder. A list an older server does
 * not send judges nothing. True when something was dropped.
 */
export function dropGone(
  filters: CardFilters,
  asked: NamedFilters,
  has: CollectionChoices,
): boolean {
  let dropped = false;
  const judge = (name: keyof NamedFilters, found: boolean | undefined, empty: null | '') => {
    if (!asked[name] || filters[name] !== asked[name] || found !== false) return;
    Object.assign(filters, { [name]: empty });
    dropped = true;
  };
  const same = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase();
  judge('set', has.set?.map((s) => s.code).some(same(asked.set ?? '')), null);
  // The asked tag was the prefix, and an exact match sorts first.
  judge('tag', has.tags.some(same(asked.tag)), '');
  judge(
    'location',
    asked.location === 'none'
      ? has.hasNoLocation
      : has.location?.some((box) => box.id === asked.location),
    '',
  );
  judge('language', has.language?.some(same(asked.language)), '');
  return dropped;
}
