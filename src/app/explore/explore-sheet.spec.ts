import { exploreSheet } from './explore-sheet';

type Input = Parameters<typeof exploreSheet>[0];

/** A list with these totals: the sections still shown, and the whole list behind them. */
function count(query: Partial<Input['query']>, shown: number, all: number): string | undefined {
  const list = (total: number) => [{ total }] as Input['visible'];
  return exploreSheet({
    query: { q: '', section: '', color: '', type: '', rarity: '', with: '', without: '', ...query },
    sections: [],
    source: [],
    visible: list(shown),
    rules: { run: () => list(all) },
    noun: 'card',
    change: () => undefined,
    write: () => undefined,
    keepAddress: () => () => undefined,
  } as unknown as Input).count;
}

describe('the count over Explore’s filter sheet', () => {
  it('groups thousands in the whole list', () => {
    expect(count({}, 1234, 1234)).toBe('1,234 cards');
  });

  it('groups thousands in both numbers once a filter is on', () => {
    expect(count({ rarity: 'rare' }, 1050, 12345)).toBe('1,050 of 12,345 cards');
  });
});
