import { TemplateRef } from '@angular/core';
import { CardDto, CardType, CollectionCardDto } from '../../models/card.models';
import { View } from '../../services/chart-views';
import { CardSection } from '../../services/card-grid-filter.service';
import { DeckDetailDto } from '../../services/deck-api.service';
import { makeCard } from '../../testing/test-factories';
import { DeckStatsService } from '../deck-stats.service';
import { balanceCard, deckCards } from './deck-insights';

// MtgEngine#1159: what a small deck's Insights say, and what they leave out.

const row = (
  id: string,
  usd: number | null,
  details: Parameters<typeof makeCard>[0] = {},
): CollectionCardDto => ({
  id,
  oracleId: id,
  scryfallId: id,
  quantity: 1,
  quantityFoil: 0,
  notes: null,
  board: 'main',
  addedAt: '2026-01-01',
  cardDetails: makeCard({
    name: id,
    cardTypes: [CardType.Artifact],
    rarity: 'rare',
    manaCost: '{2}',
    prices: (usd === null ? null : { usd }) as CardDto['prices'],
    ...details,
  }),
});

const section = (label: string, cards: CollectionCardDto[]): CardSection => ({
  key: 'type-' + label,
  label,
  cards,
  totalCount: cards.length,
});

function shown(groups: CardSection[]) {
  const cards = groups.flatMap((g) => g.cards);
  const stats = new DeckStatsService().getDeckStats({ cards } as DeckDetailDto);
  const body = {} as TemplateRef<{ $implicit: View }>;
  return deckCards(stats, true, body, body, {
    mode: 'type',
    sections: groups,
    commander: false,
  }).map((c) => c.key);
}

describe('Insights of a small deck', () => {
  it('draws no map of a single price group', () => {
    expect(shown([section('Artifacts', [row('ring', 2)])])).toEqual([
      'manaCurve',
      'types',
      'mostValuable',
      'deckRarity',
    ]);
  });

  it('compares two priced groups', () => {
    const keys = shown([
      section('Artifacts', [row('ring', 2)]),
      section('Creatures', [row('bear', 1, { cardTypes: [CardType.Creature] })]),
    ]);
    expect(keys).toContain('priceByGroup');
  });

  it('keeps the price card of one group where it says how many cards have no price', () => {
    const keys = shown([section('Artifacts', [row('ring', 2), row('bare', null)])]);
    expect(keys).toContain('priceByGroup');
  });

  it('writes no share beside a count of none', () => {
    const cards = [row('bolt', 1, { manaCost: '{R}' })];
    const stats = new DeckStatsService().getDeckStats({ cards } as DeckDetailDto);
    const balance = balanceCard(stats, new Set());
    const [red] = balance.whole.points;
    expect([red.needed.share, red.made.share]).toEqual(['100%', '']);
    expect(balance.made.map((m) => m.name)).toEqual(['Red, 0 made']);
  });
});
