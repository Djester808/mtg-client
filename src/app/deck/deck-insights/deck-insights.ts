import { TemplateRef } from '@angular/core';
import { formatCount } from '../../utils/format-count';
import { InsightCard } from '../../components/insight-cards/insight-cards.component';
import {
  CARD_TYPES,
  COLOR_CHIPS,
  RARITY_CHIPS,
} from '../../components/filter-chips/filter-chip-sets';
import { colorChoice } from '../../components/collection-insights/chart-actions';
import { PriceGrouping, priceCard } from './price-card';
import { markText } from '../../components/stats-chart/chart-mark';
import { CardFilters } from '../../models/card-filters';
import {
  displayChart,
  InsightChart,
  InsightPoint,
} from '../../services/collection-insights.service';
import { sections, View } from '../../services/chart-views';
import { DeckStats } from '../deck-stats.service';

type Body = TemplateRef<{ $implicit: View }>;
export function deckCards(
  s: DeckStats,
  prices: boolean,
  balance: Body,
  tokens: Body,
  grouping: PriceGrouping,
): InsightCard[] {
  const cards: InsightCard[] = [];
  const add = (
    key: string,
    title: string,
    views: View[],
    charts: InsightChart[],
    extra?: Pick<InsightCard, 'body' | 'artRows' | 'note'>,
  ) => {
    if (extra?.body || charts.some((c) => c.points.some((p) => p.value) || c.money))
      cards.push({ key, title, heading: '', views, sections: charts, ...extra });
  };
  add(
    'manaCurve',
    'Mana curve',
    ['columns', 'line', 'table'],
    [{ title: 'Mana curve', points: s.curve }],
  );
  const [, ...balanceViews] = sections.colorBalance;
  if (s.manaPips.length || s.manaProduction.length)
    add('colorBalance', 'Color balance', balanceViews, [{ title: 'Color balance', points: [] }], {
      body: balance,
    });
  const types = {
    Land: s.lands,
    Creature: s.creatures,
    Instant: s.instants,
    Sorcery: s.sorceries,
    Enchantment: s.enchantments,
    Artifact: s.artifacts,
    Planeswalker: s.planeswalkers,
    Other: s.other,
  };
  add(
    'types',
    'Types',
    ['icons', 'bars', 'table'],
    [
      displayChart(
        'Types',
        {},
        Object.entries(types)
          .filter(([, n]) => n)
          .map(([label, value]) => ({ label, value })),
      ),
    ],
  );
  if (prices && s.total) {
    const price = priceCard(grouping, s.unpriced);
    // A map of one group compares nothing. It stays where it says how many cards have no price.
    if (price.tiles?.points.length !== 1 || s.unpriced) cards.push(price);
  }
  if (prices && s.mostValuable.length)
    add(
      'mostValuable',
      'Most valuable',
      ['art', 'bars', 'table'],
      [displayChart('Most valuable', { money: true }, s.mostValuable, s.total)],
      { artRows: true },
    );
  const subtypes: InsightChart[] = [];
  const group = (name: string, rows: { name: string; count: number }[], total: number) => {
    if (rows.length)
      subtypes.push({
        title: name + (total > 5 ? ' · top 5 of ' + formatCount(total) : ''),
        points: rows.slice(0, 5).map((r) => ({ label: r.name, value: r.count })),
      });
  };
  group('Creature', s.creatureSubtypes, s.creatureSubtypeCount);
  group('Land', s.landSubtypes, s.landSubtypes.length);
  const [, ...subViews] = sections.subtypes;
  add(
    'subtypes',
    subtypes.length === 1 ? 'Subtypes · ' + subtypes[0].title : 'Subtypes',
    subViews,
    subtypes,
  );
  const [, ...rarityViews] = sections.deckRarity;
  add('deckRarity', 'Rarity', rarityViews, [{ title: 'Rarity', points: s.rarities }]);
  if (s.tokensNeeded.length || s.emblemSources.length)
    add('tokens', 'Tokens needed', ['art'], [{ title: 'Tokens needed', points: [] }], {
      body: tokens,
    });
  return cards;
}

function balanceRows(s: DeckStats) {
  const amounts = (values: DeckStats['manaPips']) => {
    const sum = values.reduce((n, p) => n + p.count, 0);
    return (code: string) => {
      const count = values.find((p) => p.color === code)?.count ?? 0;
      return { count, share: count ? markText('', count, sum).shareText : '' };
    };
  };
  const needed = amounts(s.manaPips);
  const made = amounts(s.manaProduction);
  return COLOR_CHIPS.map((c) => ({
    label: c.title!,
    code: c.code,
    value: needed(c.code).count,
    symbol: c.symbol,
    color: 'var(--chart-' + c.code.toLowerCase() + ')',
    needed: needed(c.code),
    made: made(c.code),
  })).filter((p) => p.value || p.made.count);
}

/**
 * What the Color balance card draws. `whole` has a row for every color needed or made. In
 * `keyed`, colors only made, all with one count, are folded into `rest`; a color in `kept`
 * keeps its own row.
 */
export function balanceCard(s: DeckStats, kept: ReadonlySet<string>) {
  const points = balanceRows(s);
  let rest = points.filter((p) => !p.value && !kept.has(p.code));
  if (rest.length < 2 || rest.some((p) => p.made.count !== rest[0].made.count)) rest = [];
  const ring = (side: 'needed' | 'made') =>
    points.map((p) => ({
      label: p.label,
      value: p[side].count,
      color: p.color,
      name: [`${p.label}, ${formatCount(p[side].count)} ${side}`, p[side].share]
        .filter(Boolean)
        .join(', '),
    }));
  const needed = ring('needed');
  const made = ring('made');
  const bars = [
    { name: 'Needed', slices: needed },
    { name: 'Made', slices: made },
  ].filter((bar) => bar.slices.some((slice) => slice.value));
  const missing = !points.some((p) => p.value)
    ? 'No cost here has a mana symbol.'
    : !points.some((p) => p.made.count)
      ? 'No card here makes mana.'
      : '';
  return {
    whole: { title: 'Color balance', points },
    keyed: { title: 'Color balance', points: points.filter((p) => !rest.includes(p)) },
    rest,
    restNames: rest.map((p) => p.label).join(', '),
    needed,
    made,
    bars,
    missing,
    note: missing
      ? `The ring shows mana ${bars[0]?.name.toLowerCase()}. ${missing}`
      : 'Outer ring needed, inner ring made.',
  };
}

/** Only filters the deck bar offers. A mana source alone says nothing about a card's cost. */
export function deckChoice(
  f: CardFilters,
  section: Pick<InsightChart, 'title'>,
  p: InsightPoint,
): { active: boolean; toggle: () => void } | undefined {
  // A price group stands for the filter another chart offers.
  if (p.group) return deckChoice(f, p.group, { label: p.group.label, value: p.value });
  const label = p.label;
  switch (section.title) {
    case 'Price color':
      return colorChoice(f, COLOR_CHIPS.find((c) => c.title === label)!.code);
    case 'Mana curve':
      return {
        active: f.activeAsSet(f.cmc).has(label),
        toggle: () => f.toggleCmc(f.cmc === '6+' && f.activeAsSet(f.cmc).has(label) ? '6+' : label),
      };
    case 'Types':
      if (CARD_TYPES.some((t) => t === label))
        return { active: f.types.has(label), toggle: () => f.toggleType(label) };
      break;
    case 'Rarity': {
      const code = RARITY_CHIPS.find((c) => c.title === label)?.code;
      if (code) return { active: f.rarities.has(code), toggle: () => f.toggleRarity(code) };
      break;
    }
    case 'Color balance': {
      const code = COLOR_CHIPS.find((c) => c.title === label)?.code;
      // A chosen color stays a button, to be undone, when nothing needs it any more.
      if (code && (p.value || f.colors.has(code)))
        return {
          active: f.colors.has(code),
          toggle: () => {
            if (!f.colors.has(code)) f.colorMode = 'includes';
            f.toggleColor(code);
          },
        };
    }
  }
  return undefined;
}
