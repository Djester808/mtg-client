import { RARITY_LABEL } from '../../services/card-grid-filter.service';
import { CardFilters } from '../../models/card-filters';
import { finishInfo } from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';
import { CardLanguage } from '../../services/card-languages.service';
import { COLOR_CHIPS, RARITY_CHIPS } from '../filter-chips/filter-chip-sets';

export interface FilterToken {
  name: string;
  symbol?: string;
  set?: string;
  /** The search field shows this one itself and has its own ×. */
  inField?: boolean;
  remove: () => void;
}

/**
 * A page whose filters are not `CardFilters`: it projects its own controls into the sheet
 * (`[cfSheet]`) and says what is chosen. The button, sheet, chips, Back and focus stay the
 * collection's.
 */
export interface HostSheet {
  /** Marks this sheet's history entry: a page with two sheets must not open one for the other. */
  key: string;
  /** What is filtered: the badge counts these and each one is a chip. */
  tokens: FilterToken[];
  /** The count beside the sheet's heading. */
  count: string;
  clear(): void;
  /**
   * For a page that keeps its filters in the address. Asked as the sheet closes, it returns
   * what writes the address again: giving the sheet's history entry back lands on the address
   * from before the sheet opened.
   */
  keepAddress(): () => void;
}

export const SEARCH_OPTIONS = [
  { key: 'matchCase', label: 'Match case', symbol: 'Aa' },
  { key: 'matchWord', label: 'Whole word', symbol: 'ab' },
  { key: 'regex', label: 'Regular expression', symbol: '.*' },
] as const;

/** Keep the badge, accessible names and individual removals on the same snapshot. */
export function filterTokens(f: CardFilters, languages: CardLanguage[] | null): FilterToken[] {
  const tokens: FilterToken[] = [];
  if (f.query.trim())
    tokens.push({ name: 'Search: ' + f.query, inField: true, remove: () => (f.query = '') });
  for (const t of f.types) tokens.push({ name: 'Type: ' + t, remove: () => f.toggleType(t) });
  // "Exactly black" and "Exactly green" would describe two contradictory filters.
  const removeColor = (code: string) => {
    f.toggleColor(code);
    if (!f.colors.size) f.colorMode = 'includes';
  };
  const picked = COLOR_CHIPS.filter((chip) => f.colors.has(chip.code));
  const identity = picked.filter((chip) => chip.code !== 'C' && chip.code !== 'M');
  if (identity.length)
    tokens.push({
      name: f.colorLabel,
      symbol: identity.length === 1 ? identity[0].symbol : undefined,
      remove: () => identity.forEach((chip) => removeColor(chip.code)),
    });
  for (const chip of picked) {
    if (chip.code === 'C' || chip.code === 'M')
      tokens.push({
        name: 'Color: ' + chip.title,
        symbol: chip.symbol,
        remove: () => removeColor(chip.code),
      });
  }
  for (const r of f.rarities)
    tokens.push({
      name: 'Rarity: ' + (RARITY_CHIPS.find((c) => c.code === r)?.title ?? RARITY_LABEL[r] ?? r),
      remove: () => f.toggleRarity(r),
    });
  if (f.cmc !== null) tokens.push({ name: 'Mana value: ' + f.cmc, remove: () => (f.cmc = null) });
  if (f.set)
    tokens.push({
      name: 'Set: ' + f.set.toUpperCase(),
      set: f.set,
      remove: () => f.selectSet(null),
    });
  if (f.finish)
    tokens.push({
      name: 'Finish: ' + finishInfo(f.finish as CardFinish).label,
      remove: () => (f.finish = ''),
    });
  if (f.condition)
    tokens.push({ name: 'Condition: ' + f.condition, remove: () => (f.condition = '') });
  if (f.language)
    tokens.push({
      name: 'Language: ' + (languages?.find((l) => l.code === f.language)?.name ?? f.language),
      remove: () => (f.language = ''),
    });
  if (f.tag) tokens.push({ name: 'Tag: ' + f.tag, remove: () => (f.tag = '') });
  if (f.duplicatesOnly)
    tokens.push({ name: 'Duplicates only', remove: () => (f.duplicatesOnly = false) });
  if (f.owned)
    tokens.push({
      name: f.owned === 'owned' ? 'Owned' : 'Missing',
      remove: () => (f.owned = ''),
    });
  if (f.breaksRule) tokens.push({ name: 'Breaks a rule', remove: () => (f.breaksRule = false) });
  for (const { key, label } of SEARCH_OPTIONS)
    if (f[key]) tokens.push({ name: label, remove: () => (f[key] = false) });
  return tokens;
}
