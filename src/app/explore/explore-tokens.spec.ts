import { directoryTokens, exploreTokens } from './explore-tokens';

describe('Explore filter tokens', () => {
  const none = { q: '', section: '', color: '', rarity: '', type: '', with: '', without: '' };
  const sections = [{ value: 'artifact', label: 'Artifacts' }];

  it('names nothing when nothing narrows the list, blanks included', () => {
    expect(exploreTokens({ ...none, q: '  ' }, sections, () => undefined)).toEqual([]);
  });

  it('names each filter and removes its own key', () => {
    const change = jasmine.createSpy('change');
    const tokens = exploreTokens(
      {
        q: 'Sol',
        section: 'artifact',
        color: 'U',
        rarity: 'rare',
        type: 'Artifact',
        with: 'Opt',
        without: 'Ponder',
      },
      sections,
      change,
    );
    expect(tokens.map((t) => t.name)).toEqual([
      'Search: Sol',
      'Section: Artifacts',
      'Color: Blue',
      'Rarity: Rare',
      'Type: Artifact',
      'With: Opt',
      'Without: Ponder',
    ]);
    expect(tokens.map((t) => t.symbol)).toEqual([
      undefined,
      undefined,
      'u',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    tokens[3].remove();
    expect(change.calls.allArgs()).toEqual([['rarity', '']]);
  });

  it('names a section and a colour from a link that it does not know', () => {
    const tokens = exploreTokens(
      { ...none, section: 'gone', color: 'Z' },
      sections,
      () => undefined,
    );
    expect(tokens.map((t) => t.name)).toEqual(['Section: gone', 'Color: Z']);
  });

  it('names the directory search, colours and exact match, each with its own removal', () => {
    const change = jasmine.createSpy('change');
    const toggle = jasmine.createSpy('toggle');
    const tokens = directoryTokens({ q: 'Kre', mode: 'exact' }, new Set(['R']), change, toggle);
    expect(tokens.map((t) => [t.name, t.symbol])).toEqual([
      ['Search: Kre', undefined],
      ['Color: Red', 'r'],
      ['Exactly these colors', undefined],
    ]);
    tokens.forEach((t) => t.remove());
    expect(change.calls.allArgs()).toEqual([
      ['q', ''],
      ['mode', ''],
    ]);
    expect(toggle.calls.allArgs()).toEqual([['R']]);
  });

  it('names nothing for a blank directory search within the colours', () => {
    const tokens = directoryTokens(
      { q: ' ', mode: 'within' },
      new Set(),
      () => undefined,
      () => undefined,
    );
    expect(tokens).toEqual([]);
  });
});
