import { FilterToken } from '../components/collection-filters/filter-tokens';
import { COLOR_CHIPS } from '../components/filter-chips/filter-chip-sets';
import { ExploreQuery } from '../services/explore-query.service';

/** The list's filters as keys of the address. Sort, direction, view and grouping are not. */
export const EXPLORE_FILTER_KEYS = [
  'q',
  'section',
  'color',
  'rarity',
  'type',
  'with',
  'without',
] as const;

type Change = (key: string, value: string) => void;

const colorChip = (code: string) => COLOR_CHIPS.find((chip) => chip.code === code);
const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** What the card list is narrowed by, one token each; a value from a link is named as it is. */
export function exploreTokens(
  query: Pick<ExploreQuery, 'q' | 'section' | 'color' | 'rarity' | 'type' | 'with' | 'without'>,
  sections: { value: string; label: string }[],
  change: Change,
): FilterToken[] {
  const chip = colorChip(query.color);
  const names: Record<(typeof EXPLORE_FILTER_KEYS)[number], string> = {
    q: 'Search: ' + query.q,
    section:
      'Section: ' + (sections.find((s) => s.value === query.section)?.label ?? query.section),
    color: 'Color: ' + (chip?.title ?? query.color),
    rarity: 'Rarity: ' + capitalized(query.rarity),
    type: 'Type: ' + query.type,
    with: 'With: ' + query.with,
    without: 'Without: ' + query.without,
  };
  return EXPLORE_FILTER_KEYS.filter((key) => query[key].trim()).map((key) => ({
    name: names[key],
    symbol: key === 'color' ? chip?.symbol : undefined,
    remove: () => change(key, ''),
  }));
}

/** The commander directory's: its search, one token per colour, and an exact colour match. */
export function directoryTokens(
  state: Partial<Record<string, string>>,
  identity: ReadonlySet<string>,
  change: Change,
  toggleColor: (code: string) => void,
): FilterToken[] {
  const tokens: FilterToken[] = [];
  const q = state['q'] ?? '';
  if (q.trim()) tokens.push({ name: 'Search: ' + q, remove: () => change('q', '') });
  for (const code of identity)
    tokens.push({
      name: 'Color: ' + colorChip(code)!.title,
      symbol: colorChip(code)!.symbol,
      remove: () => toggleColor(code),
    });
  if (state['mode'] === 'exact')
    tokens.push({ name: 'Exactly these colors', remove: () => change('mode', '') });
  return tokens;
}
