import { CardFilters } from './card-filters';

describe('CardFilters empty results', () => {
  const hints: [Partial<CardFilters>, string][] = [
    [{ colors: new Set(['G']) }, 'Try removing a color filter.'],
    [{ types: new Set(['Creature']) }, 'Try removing a card type.'],
    [{ rarities: new Set(['rare']) }, 'Try removing a rarity.'],
    [{ set: 'm10' }, 'Try searching all sets.'],
    [{ cmc: '0' }, 'Try another mana value.'],
    [{ finish: 'foil' }, 'Try all finishes.'],
    [{ condition: 'NM' }, 'Try all conditions.'],
    [{ language: 'ja' }, 'Try all languages.'],
    [{ tag: 'Trade' }, 'Try removing the tag.'],
    [{ location: 'none' }, 'Try all locations.'],
    [{ duplicatesOnly: true }, 'Try turning off Duplicates only.'],
    [{}, 'Try a shorter search.'],
    [{ types: new Set(['Creature']), colors: new Set(['G']) }, 'Try removing a color filter.'],
  ];
  for (const [active, hint] of hints) {
    it(`suggests “${hint}” for ${Object.keys(active).join(' and ') || 'no filters'}`, () => {
      const filters = Object.assign(new CardFilters(), active);
      expect(filters.filterHint).toBe(hint);
    });
  }

  it('names only green when Colorless and Multicolor are also picked', () => {
    const filters = new CardFilters('only');
    for (const code of ['G', 'C', 'M']) filters.toggleColor(code);
    expect(filters.colorLabel).toBe('Only green');
    expect(filters.includeColors).toBe('green');
    filters.colorMode = 'includes';
    expect(filters.includeColors).toBe('');
  });

  it('offers no colors to include for Colorless alone or after clearing a named color', () => {
    const filters = new CardFilters('only');
    expect(filters.includeColors).toBe('');
    filters.toggleColor('C');
    expect(filters.includeColors).toBe('');
    filters.toggleColor('G');
    expect(filters.includeColors).toBe('green');
    filters.clear();
    expect(filters.includeColors).toBe('');
  });
});

describe('CardFilters — what counts as filtering', () => {
  it('does not count a blank search as a filter', () => {
    const filters = new CardFilters();
    filters.query = '   ';
    expect(filters.hasAny).toBeFalse();
    filters.query = ' bolt ';
    expect(filters.hasAny).toBeTrue();
    expect(filters.hasFacets).toBeFalse();
  });

  it('counts a Set alone as a filter beyond the search', () => {
    const filters = new CardFilters();
    filters.selectSet('m10');
    expect(filters.hasFacets).toBeTrue();
    expect(filters.hasAny).toBeTrue();
    filters.selectSet(null);
    expect(filters.hasFacets).toBeFalse();
  });
});
