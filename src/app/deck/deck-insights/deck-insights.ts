import { TemplateRef } from '@angular/core';
import { InsightCard } from '../../components/insight-cards/insight-cards.component';
import {
  CARD_TYPES,
  COLOR_CHIPS,
  RARITY_CHIPS,
} from '../../components/filter-chips/filter-chip-sets';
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
  if (s.manaPips.length || s.manaProduction.length)
    add('colorBalance', 'Color balance', ['table'], [{ title: 'Color balance', points: [] }], {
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
  if (prices && s.mostValuable.length)
    add(
      'mostValuable',
      'Most valuable',
      ['art', 'bars', 'table'],
      [displayChart('Most valuable', { money: true }, s.mostValuable, s.total)],
      {
        artRows: true,
        note: s.unpriced
          ? `${s.unpriced} ${s.unpriced === 1 ? 'card has' : 'cards have'} no price.`
          : undefined,
      },
    );
  const subtypes: InsightChart[] = [];
  const group = (name: string, rows: { name: string; count: number }[], total: number) => {
    if (rows.length)
      subtypes.push({
        title: name + (total > 5 ? ' · top 5 of ' + total : ''),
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

export function balanceRows(s: DeckStats) {
  const amounts = (values: DeckStats['manaPips']) => {
    const sum = values.reduce((n, p) => n + p.count, 0);
    return (code: string) => {
      const count = values.find((p) => p.color === code)?.count ?? 0;
      return { count, share: sum ? Math.round((count * 100) / sum) : 0 };
    };
  };
  const needed = amounts(s.manaPips);
  const made = amounts(s.manaProduction);
  return COLOR_CHIPS.map((c) => ({
    label: c.title!,
    value: needed(c.code).count,
    symbol: c.symbol,
    needed: needed(c.code),
    made: made(c.code),
  })).filter((p) => p.value || p.made.count);
}

/** Only filters the deck bar offers. A mana source alone says nothing about a card's cost. */
export function deckChoice(f: CardFilters, section: InsightChart, p: InsightPoint) {
  const label = p.label;
  switch (section.title) {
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
