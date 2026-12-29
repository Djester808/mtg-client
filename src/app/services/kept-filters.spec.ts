import { CardFilters } from '../models/card-filters';
import type { CollectionChoices } from './collection-api.service';
import {
  dropGone,
  forgetKeptFilters,
  keepFilters,
  NamedFilters,
  restoreFilters,
} from './kept-filters';

/** Signs in with a token whose subject is `owner`; nothing here reads more of it. */
export function signedInAs(owner: string): void {
  sessionStorage.setItem('auth_token', `h.${btoa(JSON.stringify({ sub: owner }))}.s`);
}

const KEY = 'compleat.filters.v1.ann.binder.b1';

function chosen(): CardFilters {
  const f = new CardFilters();
  f.query = 'elf';
  f.toggleColor('G');
  f.toggleColor('W');
  f.colorMode = 'exactly';
  f.toggleType('Creature');
  f.toggleRarity('rare');
  f.toggleCmc('6+');
  f.selectSet('m11');
  f.location = 'box-1';
  f.finish = 'foil';
  f.condition = 'LP';
  f.language = 'ja';
  f.tag = 'Trade';
  f.owned = 'missing';
  f.sort = 'price';
  f.sortDir = 'desc';
  f.duplicatesOnly = f.breaksRule = f.matchCase = f.matchWord = f.regex = true;
  return f;
}

function restored(saved: unknown): CardFilters {
  sessionStorage.setItem(KEY, typeof saved === 'string' ? saved : JSON.stringify(saved));
  const f = new CardFilters();
  restoreFilters('binder', 'b1', f);
  return f;
}

describe('kept filters (MtgEngine#1081)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    signedInAs('ann');
  });
  afterEach(() => sessionStorage.clear());

  it('puts every choice back, the colour words included', () => {
    keepFilters('binder', 'b1', chosen());
    const back = new CardFilters();
    expect(restoreFilters('binder', 'b1', back)).toBeTrue();
    expect(back.toState()).toEqual(chosen().toState());
    expect(back.colorLabel).toBe('Exactly white and green');
    expect([back.owned, back.breaksRule]).toEqual(['missing', true]);
  });

  it('keeps each binder, deck and account apart', () => {
    keepFilters('binder', 'b1', chosen());
    expect(restoreFilters('binder', 'b2', new CardFilters())).toBeFalse();
    expect(restoreFilters('deck', 'b1', new CardFilters())).toBeFalse();
    signedInAs('bob');
    expect(restoreFilters('binder', 'b1', new CardFilters())).toBeFalse();
    signedInAs('ann');
    expect(restoreFilters('binder', 'b1', new CardFilters())).toBeTrue();
  });

  it('keeps nothing when signed out', () => {
    sessionStorage.removeItem('auth_token');
    keepFilters('binder', 'b1', chosen());
    expect(sessionStorage.length).toBe(0);
    expect(restoreFilters('binder', 'b1', new CardFilters())).toBeFalse();
  });

  it('drops the entry once nothing is chosen', () => {
    const f = chosen();
    keepFilters('binder', 'b1', f);
    f.clear();
    keepFilters('binder', 'b1', f);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('keeps a sort alone', () => {
    const f = new CardFilters();
    f.sortDir = 'desc';
    keepFilters('binder', 'b1', f);
    expect(restoreFilters('binder', 'b1', new CardFilters())).toBeTrue();
  });

  it('forgets every kept entry and nothing else', () => {
    keepFilters('binder', 'b1', chosen());
    keepFilters('deck', 'd1', chosen());
    sessionStorage.setItem('other', '1');
    forgetKeptFilters();
    expect(Object.keys(sessionStorage).sort()).toEqual(['auth_token', 'other']);
  });

  for (const broken of ['{', '12', '"text"', 'null', '{}'])
    it(`reads ${broken} as nothing kept`, () => {
      sessionStorage.setItem(KEY, broken);
      const f = new CardFilters();
      expect(restoreFilters('binder', 'b1', f)).toBeFalse();
      expect(f.toState()).toEqual(new CardFilters().toState());
    });

  it('drops each value this version does not know', () => {
    const f = restored({
      query: 7,
      colors: ['G', 'Purple'],
      colorMode: 'most',
      types: 'Creature',
      rarities: ['special', 'rare'],
      cmc: '12',
      set: 'x'.repeat(21),
      location: ['box'],
      finish: 'holo',
      condition: 'MINT',
      language: 'x'.repeat(21),
      tag: 'x'.repeat(201),
      owned: 'some',
      sort: 'colour',
      sortDir: 'up',
      duplicatesOnly: 'yes',
      regex: 1,
    });
    const expected = new CardFilters();
    expected.toggleColor('G');
    expected.toggleRarity('rare');
    expect(f.toState()).toEqual(expected.toState());
    expect([f.owned, f.breaksRule]).toEqual(['', false]);
  });

  it('ignores a colour mode with no colour picked', () => {
    expect(restored({ colorMode: 'exactly', query: 'a' }).colorMode).toBe('includes');
  });

  describe('a value the binder no longer has', () => {
    const has: CollectionChoices = {
      types: [],
      tags: ['trade', 'Trade soon'],
      set: [{ code: 'M11', name: 'Magic 2011' }],
      location: [{ id: 'box-1', name: 'Box' }],
      hasNoLocation: false,
      language: ['ja'],
    };
    const judge = (asked: Partial<NamedFilters>, choices = has) => {
      const f = Object.assign(new CardFilters(), asked);
      const dropped = dropGone(
        f,
        { set: null, tag: '', location: '', language: '', ...asked },
        choices,
      );
      return { dropped, f };
    };

    it('keeps the ones it still has, whatever the case', () => {
      const kept = { set: 'm11', tag: 'Trade', location: 'box-1', language: 'JA' };
      const { dropped, f } = judge(kept);
      expect(dropped).toBeFalse();
      expect([f.set, f.tag, f.location, f.language]).toEqual(Object.values(kept));
    });

    it('drops the ones it lost', () => {
      const { dropped, f } = judge({ set: 'zen', tag: 'Trad', location: 'box-9', language: 'de' });
      expect(dropped).toBeTrue();
      expect([f.set, f.tag, f.location, f.language]).toEqual([null, '', '', '']);
    });

    it('drops "No location" once every card has a location', () => {
      expect(judge({ location: 'none' }).f.location).toBe('');
      expect(judge({ location: 'none' }, { ...has, hasNoLocation: true }).f.location).toBe('none');
    });

    it('judges nothing from a list an older server does not send', () => {
      const old = { types: [], tags: [] };
      expect(judge({ set: 'zen', location: 'box-9', language: 'de' }, old).dropped).toBeFalse();
    });

    it('leaves a value chosen since the question was asked', () => {
      const f = Object.assign(new CardFilters(), { set: 'zen' });
      const asked = { set: 'old', tag: '', location: '', language: '' };
      expect(dropGone(f, asked, has)).toBeFalse();
      expect(f.set).toBe('zen');
    });
  });
});
