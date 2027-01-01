import { HostSheet } from '../components/collection-filters/filter-tokens';
import { SelectMenuOption } from '../components/select-menu/select-menu.component';
import {
  ExploreQuery,
  ExploreQueryService,
  QueriedExploreSection,
} from '../services/explore-query.service';
import { ExploreSection } from '../services/explore-api.service';
import { formatCount } from '../utils/format-count';
import { EXPLORE_FILTER_KEYS, exploreTokens } from './explore-tokens';

/** The list's sort menu; on a phone the button says it is the sort, having no caption. */
export function exploreSorts(compact: boolean): SelectMenuOption[] {
  return [
    { value: 'decks', label: 'Deck count' },
    { value: 'name', label: 'Name' },
    { value: 'inclusion', label: 'Inclusion' },
    { value: 'synergy', label: 'Synergy' },
    { value: 'price', label: 'Price (USD)' },
    { value: 'mv', label: 'Mana value' },
  ].map((option) => (compact ? { ...option, buttonPrefix: 'Sort' } : option));
}

export interface ExploreSheetInput {
  query: ExploreQuery;
  sections: { value: string; label: string }[];
  /** The list before and after the filters. */
  source: ExploreSection[];
  visible: QueriedExploreSection[];
  noun: string;
  rules: ExploreQueryService;
  change: (key: string, value: string) => void;
  /** Writes these keys of the address. */
  write: (keys: Record<string, null>) => void;
  keepAddress: () => () => void;
}

/** What the shared filter sheet shows for a card list. */
export function exploreSheet(input: ExploreSheetInput): HostSheet {
  const tokens = exploreTokens(input.query, input.sections, input.change);
  const total = (list: QueriedExploreSection[]) => list.reduce((n, s) => n + s.total, 0);
  const shown = total(input.visible);
  const none = { q: '', section: '', color: '', type: '', rarity: '', with: '', without: '' };
  const all = tokens.length
    ? total(input.rules.run(input.source, { ...input.query, ...none }))
    : shown;
  const count = `${formatCount(all)} ${input.noun}${all === 1 ? '' : 's'}`;
  return {
    key: 'explore',
    tokens,
    count: tokens.length ? `${formatCount(shown)} of ${count}` : count,
    clear: () => input.write(Object.fromEntries(EXPLORE_FILTER_KEYS.map((k) => [k, null]))),
    keepAddress: input.keepAddress,
  };
}
