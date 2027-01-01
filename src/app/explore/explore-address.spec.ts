import { convertToParamMap } from '@angular/router';
import { readExploreAddress } from './explore-address';

describe('Explore address', () => {
  const read = (params: Record<string, string>) => readExploreAddress(convertToParamMap(params));
  const words = ['color', 'type', 'rarity', 'with', 'without'];

  it('reads an empty address as the defaults', () => {
    expect(read({})).toEqual({
      q: '',
      section: '',
      sort: 'decks',
      view: 'rows',
      advanced: {
        dir: 'desc',
        group: 'category',
        color: '',
        type: '',
        rarity: '',
        with: '',
        without: '',
        limit: 40,
      },
    });
  });

  it('keeps words as written and known choices', () => {
    const address = read({
      q: 'Sol',
      section: 'artifact',
      view: 'grid',
      dir: 'asc',
      ...Object.fromEntries(words.map((key) => [key, key + '!'])),
    });
    expect(address).toEqual(
      jasmine.objectContaining({ q: 'Sol', section: 'artifact', view: 'grid' }),
    );
    expect(address.advanced.dir).toBe('asc');
    for (const key of words) expect(address.advanced[key as 'color']).toBe(key + '!');
    for (const sort of ['decks', 'synergy', 'inclusion', 'price', 'name', 'mv'])
      expect(read({ sort }).sort).toBe(sort);
    for (const group of ['mv', 'rarity', 'price'])
      expect(read({ group }).advanced.group).toBe(group);
  });

  it('falls back from unknown choices and keeps the limit within 1 to 5000', () => {
    const address = read({ sort: '?', view: '?', dir: '?', group: '?' });
    expect([address.sort, address.view, address.advanced.dir, address.advanced.group]).toEqual([
      'decks',
      'rows',
      'desc',
      'category',
    ]);
    for (const [limit, kept] of [
      ['-3', 1],
      ['7', 7],
      ['9000', 5000],
      ['?', 40],
    ] as const)
      expect(read({ limit }).advanced.limit).toBe(kept);
  });
});
