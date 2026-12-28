import { shortCount } from '../components/stats-chart/chart-mark';
import {
  colorSlices,
  months,
  presentInsights,
  CollectionInsight,
} from './collection-insights.service';
import { validPreferences } from './display-storage';

describe('Insights presentation', () => {
  const now = new Date('2027-01-01T00:01:00Z');
  const p = (label: string, value = 5) => ({ label, value });
  const one = (title: string, label: string, value = 5): CollectionInsight => ({
    title,
    points: [p(label, value)],
  });

  it('scales dollar bars to the largest magnitude even below the server floor', () => {
    const charts = presentInsights(
      [
        { ...one('Most valuable', 'Warg', 0.73), max: 1 },
        { title: 'Movers since added', points: [p('A', 0.01), p('B', -0.02)], max: 1 },
      ],
      5,
      now,
    ).charts;
    expect(charts.map((c) => c.max)).toEqual([0.02, 0.73]);
    expect(charts[0].points.map((p) => p.name)).toEqual(['A, +$0.01', 'B, −$0.02']);
    expect(charts[1].points[0].name).toBe('Warg, $0.73');
  });

  it('uses sentence case for rarity marks without rewriting the server snapshot', () => {
    const rarity = { title: 'Rarity', points: [p('mythic', 2), p('rare', 3)] };
    const result = presentInsights([rarity], 5, now);
    expect(result.charts[0].points.map((p) => p.label)).toEqual(['Mythic', 'Rare']);
    expect(rarity.points[0].label).toBe('mythic');
  });

  it('orders all seven symbols and colours, including zero buckets', () => {
    const slices = colorSlices([
      p('Multicolor', 52),
      p('B', 74),
      p('White', 96),
      p('Colorless', 58),
    ]);
    expect(slices.map((s) => [s.label, s.value, s.manaSymbol, s.color])).toEqual([
      ['White', 96, 'w', 'var(--chart-w)'],
      ['Blue', 0, 'u', 'var(--chart-u)'],
      ['Black', 74, 'b', 'var(--chart-b)'],
      ['Red', 0, 'r', 'var(--chart-r)'],
      ['Green', 0, 'g', 'var(--chart-g)'],
      ['Colorless', 58, 'c', 'var(--chart-c)'],
      ['Multicolor', 52, 'multicolor', 'var(--chart-m)'],
    ]);
  });

  it('starts with the first addition and fills through this UTC month across New Year', () => {
    expect(months([p('2026-10', 0), p('2026-11', 3), p('2026-01'), p('2027-02')], now)).toEqual([
      p('Nov', 3),
      p('Dec', 0),
      p('Jan', 0),
    ]);
    expect(months([p('2027-01', 1)], now)).toEqual([p('Jan', 1)]);
  });

  it('includes month 12 but excludes the same month a year ago', () => {
    const year = months([p('2026-01'), p('2026-02', 2), p('2027-01', 4)], now);
    expect(year.length).toBe(12);
    expect(year[0]).toEqual(p('Feb', 2));
    expect(year[11]).toEqual(p('Jan', 4));
    expect(months([p('2026-01'), p('2026-02', 0)], now)).toEqual([]);
  });

  it('shortens marks starting at 10,000, rounding to the nearest thousand', () => {
    expect([0, 9999, 10000, 12499, 12500].map(shortCount)).toEqual([
      '0',
      '9,999',
      '10K',
      '12K',
      '13K',
    ]);
  });

  it('collapses shared answers in prose, keeping the exact identity and all money charts separate', () => {
    const model = presentInsights(
      [
        one('Colors', 'W'),
        { ...one('Color identity', 'GB'), buckets: [p('Multicolor')] },
        one('Rarity', 'Uncommon'),
        one('Types', 'Creature'),
        one('Sets', 'HOB'),
        one('Mana curve', '4'),
        one('Acquisitions', '2026-12'),
        { title: 'Finish', points: [p('Foil', 2), p('Etched', 3)] },
        one('Most valuable', 'Secret', 124),
        one('Movers since added', 'Secret', -7),
      ],
      5,
      now,
    );
    expect(model.sentence).toBe(
      'All 5 are uncommon creatures from HOB, black and green, mana value 4, added in December 2026.',
    );
    expect(model.charts.map((c) => c.title)).toEqual([
      'Movers since added',
      'Colors',
      'Mana curve',
      'Types',
      'Sets',
      'Rarity',
      'Finish',
      'Most valuable',
      'Cards added',
    ]);
    expect(model.charts.filter((c) => c.answered).map((c) => c.title)).toEqual([
      'Colors',
      'Types',
      'Sets',
      'Rarity',
    ]);
    expect(model.charts[2].points).toEqual([p('4')]);
    expect(model.charts[8].points).toEqual([p('Dec'), p('Jan', 0)]);
  });

  it('handles one copy and unknown rarity, and restores a second answer independently', () => {
    expect(
      presentInsights([one('Rarity', 'Unknown', 1), one('Finish', 'Foil', 1)], 1, now).sentence,
    ).toBe('This card is foil, rarity unknown.');
    const result = presentInsights(
      [{ title: 'Rarity', points: [p('Rare', 4), p('Common', 1)] }, one('Finish', 'Nonfoil')],
      5,
      now,
    );
    expect(result.sentence).toBe('All 5 are regular.');
    expect(result.charts.map((c) => c.title)).toEqual(['Rarity', 'Finish']);
  });

  it('does not call different identities the same colour or partial dates the whole collection', () => {
    const model = presentInsights(
      [
        { title: 'Color identity', points: [p('WU', 1), p('BR', 4)], buckets: [p('Multicolor')] },
        one('Acquisitions', '2027-01', 3),
      ],
      5,
      now,
    );
    expect(model.sentence).toBe('');
    expect(model.charts.map((c) => c.title)).toEqual(['Colors', 'Cards added']);
  });

  it('combines the high end of the curve, keeps zeros and ranks types without changing input', () => {
    const types = [p('Land', 2), p('Artifact', 4)];
    const model = presentInsights(
      [
        { title: 'Types', points: types },
        { title: 'Mana curve', points: [p('0', 2), p('7', 1), p('14+', 2)], lands: 2 },
      ],
      5,
      now,
    );
    expect(model.charts[0].points).toEqual([
      p('0', 2),
      p('1', 0),
      p('2', 0),
      p('3', 0),
      p('4', 0),
      p('5', 0),
      p('6', 0),
      p('7+', 3),
    ]);
    expect(model.charts[1].points).toEqual([p('Artifact', 4), p('Land', 2)]);
    expect(types[0].label).toBe('Land');
  });

  it('accepts the three saved views alongside older choices only in their own sections', () => {
    const insightViews = {
      types: 'icons',
      rarityAndFinish: 'donut',
      movers: 'art',
      sets: 'bars',
      manaCurve: 'line',
    };
    expect(validPreferences({ insightViews })).toEqual({ insightViews });
    expect(
      validPreferences({
        insightViews: { types: 'art', rarityAndFinish: 'icons', movers: 'donut' },
      }),
    ).toEqual({});
  });

  it('retains only server pairs including views awaiting a renderer', () => {
    const insightViews = {
      colors: 'bars',
      manaCurve: 'columns',
      cardsAdded: 'table',
      types: 'bars',
      sets: 'tiles',
      rarityAndFinish: 'splitBar',
      mostValuable: 'art',
      movers: 'gainsAndLosses',
    };
    expect(
      validPreferences({ insightViews: { ...insightViews, Types: 'bars', unknown: 'table' } }),
    ).toEqual({ insightViews });
    expect(
      validPreferences({
        insightViews: {
          colors: 'art',
          types: 'columns',
          manaCurve: 'donut',
          cardsAdded: 'bars',
          sets: 'splitBar',
          rarityAndFinish: 'tiles',
          mostValuable: 'columns',
          movers: 'bars',
        },
      }),
    ).toEqual({});
  });
  it('keeps saved chart views through validation on a replacement PUT', () => {
    const insightViews = { colors: 'donut', types: 'bars', sets: 'bars' };
    expect(
      validPreferences({
        insightViews: {
          ...insightViews,
          Colors: 'table',
          manaCurve: 'bars',
          movers: 'Table',
          constructor: 'table',
        },
      }),
    ).toEqual({ insightViews });
  });

  it('uses a singular article for one card and the past tense for a date alone', () => {
    expect(
      presentInsights([one('Rarity', 'Uncommon', 1), one('Types', 'Creature', 1)], 1, now).sentence,
    ).toBe('This card is an uncommon creature.');
    expect(presentInsights([one('Acquisitions', '2027-01')], 5, now).sentence).toBe(
      'All 5 were added in January 2027.',
    );
  });

  it('collapses one high-end curve bin even when two distinct costs land in it', () => {
    expect(
      presentInsights([{ title: 'Mana curve', points: [p('7', 2), p('8', 3)] }], 5, now).sentence,
    ).toBe('All 5 have mana value 7+.');
  });

  it('keeps a single answer about value out of the summary and names copies on its mark', () => {
    const result = presentInsights(
      [{ title: 'Most valuable', points: [{ ...p('Island', 7.5), copies: 2 }] }],
      5,
      now,
    );
    expect(result.sentence).toBe('');
    expect(result.charts[0].points[0].name).toBe('Island, $7.50, 2 copies, 40%');
  });

  it('names one copy of thousands as under 1% of the collection, not 0%', () => {
    const result = presentInsights(
      [{ title: 'Most valuable', points: [{ ...p('Island', 7.5), copies: 1 }] }],
      12344,
      now,
    );
    expect(result.charts[0].points[0].name).toBe('Island, $7.50, 1 copy, <1%');
  });
});
