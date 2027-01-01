import { ParamMap } from '@angular/router';

/** The list's choices as the address holds them; a value it does not know falls back. */
export function readExploreAddress(query: ParamMap) {
  const oneOf = (key: string, known: string[], fallback: string) =>
    known.includes(query.get(key) ?? '') ? query.get(key)! : fallback;
  const text = (key: string) => query.get(key) ?? '';
  return {
    q: text('q'),
    section: text('section'),
    sort: oneOf('sort', ['decks', 'synergy', 'inclusion', 'price', 'name', 'mv'], 'decks'),
    view: oneOf('view', ['grid'], 'rows'),
    advanced: {
      dir: oneOf('dir', ['asc'], 'desc'),
      group: oneOf('group', ['mv', 'rarity', 'price'], 'category'),
      color: text('color'),
      type: text('type'),
      rarity: text('rarity'),
      with: text('with'),
      without: text('without'),
      limit: Math.max(1, Math.min(5000, Number(query.get('limit')) || 40)),
    },
  };
}
