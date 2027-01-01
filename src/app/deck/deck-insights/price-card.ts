import { InsightCard } from '../../components/insight-cards/insight-cards.component';
import { CARD_TYPES, RARITY_CHIPS } from '../../components/filter-chips/filter-chip-sets';
import { CollectionCardDto } from '../../models/card.models';
import { collectionValuation } from '../../models/collection-valuation';
import { sections } from '../../services/chart-views';
import { CardGroupMode, CardSection } from '../../services/card-grid-filter.service';
import {
  displayChart,
  InsightPoint,
  moneyMark,
  TilePoint,
  usd,
} from '../../services/collection-insights.service';
import { formatCount } from '../../utils/format-count';

/** The main board cut as the deck's grid cuts it, and whether a commander's price is in it. */
export interface PriceGrouping {
  mode: CardGroupMode;
  sections: CardSection[];
  commander: boolean;
}

const words: Record<CardGroupMode, string> = {
  none: 'type',
  name: 'type',
  cmc: 'mana value',
  type: 'type',
  'creature-split': 'creature split',
  subtype: 'subtype',
  color: 'color',
  'color-identity': 'color identity',
  rarity: 'rarity',
  artist: 'artist',
  set: 'set',
  price: 'price range',
  month: 'month added',
};

/** A small group still gets this much of the map, so it can be seen and pressed. */
const LEAST = 0.08;
/**
 * No group counts for more than this share of the money when the map is sized, so that the others
 * keep some of it. A leader's tile can still be much more than this share of the map.
 */
const MOST = 0.5;
const REST_NAMES = 5;

/** The filter that stands for a section of the grid, if the deck's bar has one. */
function groupFilter({ key }: CardSection): InsightPoint['group'] {
  const [kind, ...rest] = key.split('-');
  const value = rest.join('-');
  if (key === 'lands' || key === 'split-lands') return { title: 'Types', label: 'Land' };
  if (kind === 'cmc') return { title: 'Mana curve', label: value };
  if (kind === 'type') {
    return CARD_TYPES.some((t) => t === value) ? { title: 'Types', label: value } : undefined;
  }
  // The color filter reads the color identity. The grid's "color" is the mana cost: a Forest stands
  // under Colorless there, so such a group has no filter that shows it.
  if (kind === 'ci') return { title: 'Price color', label: value };
  // By the chip's own title: the grid says "Mythic Rare" where the chip says "Mythic".
  const chip = kind === 'rarity' ? RARITY_CHIPS.find((c) => c.code === value)?.title : undefined;
  return chip ? { title: 'Rarity', label: chip } : undefined;
}

export function priceCard({ mode, sections: groups, commander }: PriceGrouping, unpriced: number) {
  const title = 'Price by ' + words[mode];
  const priced = groups
    .map((section) => ({ section, ...collectionValuation(section.cards) }))
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = priced.reduce((sum, g) => sum + g.value, 0);
  const area = (value: number) => Math.min(Math.max(value, LEAST * total), MOST * total);
  const points = priced.map(({ section, value, copies }) =>
    moneyMark({ label: section.label, value, copies, group: groupFilter(section) }, false),
  );
  const chart = displayChart(title, { money: true }, points);
  chart.column = words[mode][0].toUpperCase() + words[mode].slice(1);
  chart.empty = 'No card here has a price.';
  const [, ...views] = sections.priceByGroup;
  const card: InsightCard = {
    key: 'priceByGroup',
    title,
    heading: '',
    views: points.length ? views : [views[0]],
    sections: [chart],
  };
  if (!points.length) return card;
  card.tiles = {
    bars: false,
    total,
    tailCount: 0,
    points: points.map((p) => ({
      ...p,
      key: p.label,
      tail: false,
      name: p.name!,
      text: p.amount,
      short:
        mode === 'cmc' && p.label.startsWith('Mana value') ? 'MV' + p.label.slice(10) : undefined,
      area: area(p.value),
    })),
    rest: (folded: TilePoint[]) => {
      const value = folded.reduce((sum, p) => sum + p.value, 0);
      const names = folded.slice(0, REST_NAMES).map((p) => p.label);
      if (folded.length > REST_NAMES) names.push(formatCount(folded.length - REST_NAMES) + ' more');
      const amount = usd.format(value);
      return {
        key: 'Rest',
        label: 'Rest',
        value,
        text: amount,
        tail: true,
        name: `Rest, ${amount}, ${formatCount(folded.length)} groups (${names.join(', ')})`,
        area: area(value),
      };
    },
  };
  const ids = groups.flatMap((g) =>
    g.cards.filter((c: CollectionCardDto) => collectionValuation([c]).priced).map((c) => c.id),
  );
  card.note =
    [
      unpriced &&
        `${formatCount(unpriced)} ${unpriced === 1 ? 'card has' : 'cards have'} no price.`,
      commander && 'Includes the commander.',
      new Set(ids).size < ids.length && 'A card with two types counts in both.',
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  return card;
}
