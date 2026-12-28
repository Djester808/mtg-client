import { filterRows } from './filter-rows';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { CardFilters } from '../../models/card-filters';
import { filterTokens } from './filter-tokens';
import { BinderChoices } from './binder-choices';

describe('Collection filter tokens', () => {
  it('keeps green and Multicolor when the Colorless token is removed', () => {
    const filters = new CardFilters();
    for (const code of ['G', 'C', 'M']) filters.toggleColor(code);
    const tokens = filterTokens(filters, null);
    expect(tokens.map(({ name, symbol }) => ({ name, symbol }))).toEqual([
      { name: 'Includes green', symbol: 'g' },
      { name: 'Color: Colorless', symbol: 'c' },
      { name: 'Color: Multicolor', symbol: 'multicolor' },
    ]);
    tokens[1].remove();
    expect([...filters.colors]).toEqual(['G', 'M']);
    expect(filterTokens(filters, null).map((t) => t.name)).toEqual([
      'Includes green',
      'Color: Multicolor',
    ]);
  });

  it('combines red and green in one token without a single-color symbol', () => {
    const filters = new CardFilters();
    filters.toggleColor('G');
    filters.toggleColor('R');
    const tokens = filterTokens(filters, null);
    expect(tokens.map((t) => t.name)).toEqual(['Includes red and green']);
    expect(tokens[0].symbol).toBeUndefined();
  });

  it('names a combined identity once and keeps Colorless independent', () => {
    const filters = new CardFilters();
    filters.colorMode = 'exactly';
    for (const code of ['G', 'B', 'C']) filters.toggleColor(code);
    const tokens = filterTokens(filters, null);
    expect(tokens.map((t) => t.name)).toEqual(['Exactly black and green', 'Color: Colorless']);
    expect(filters.includeColors).toBe('black and green');
    tokens[0].remove();
    expect([...filters.colors]).toEqual(['C']);
    expect(filters.includeColors).toBe('');
  });

  it('names every active facet and removes only that value', () => {
    const filters = new CardFilters();
    Object.assign(filters, {
      finish: 'etched',
      condition: 'NM',
      language: 'ja',
      tag: 'Trade',
      duplicatesOnly: true,
      cmc: '0',
      set: 'und',
      query: 'Bear',
      matchCase: true,
      matchWord: true,
      regex: true,
    });
    filters.toggleType('Artifact');
    filters.toggleColor('G');
    filters.toggleColor('C');
    filters.toggleRarity('rare');
    const get = () => filterTokens(filters, [{ code: 'ja', name: 'Japanese' }]);
    const tokens = get();
    expect(tokens.map((t) => t.name)).toEqual([
      'Search: Bear',
      'Type: Artifact',
      'Includes green',
      'Color: Colorless',
      'Rarity: Rare',
      'Mana value: 0',
      'Set: UND',
      'Finish: Etched',
      'Condition: NM',
      'Language: Japanese',
      'Tag: Trade',
      'Duplicates only',
      'Match case',
      'Whole word',
      'Regular expression',
    ]);
    expect(tokens[2].symbol).toBe('g');
    expect(tokens[6].set).toBe('und');
    for (const token of tokens) {
      const previous = get().map((t) => t.name);
      token.remove();
      expect(get().map((t) => t.name)).toEqual(previous.filter((name) => name !== token.name));
    }
    expect(filters.hasAny).toBeFalse();
  });
  it('keeps unknown language codes visible, and clears filters independently of view', () => {
    const filters = new CardFilters();
    filters.language = 'tlh';
    filters.query = '   ';
    expect(filterTokens(filters, [{ code: 'de', name: 'German' }])[0].name).toBe('Language: tlh');
    filters.toggleRarity('common');
    filters.sort = 'price';
    filters.sortDir = 'desc';
    expect(filterTokens(filters, null).map((t) => t.name)).toEqual([
      'Rarity: Common',
      'Language: tlh',
    ]);
    filters.clearFilters();
    expect(filterTokens(filters, null)).toEqual([]);
    expect(filters.sort).toBe('price');
    expect(filters.sortDir).toBe('desc');
    filters.query = 'Bear';
    filters.clear();
    expect(filters.query).toBe('');
    expect(filters.sort).toBe('name');
    expect(filters.sortDir).toBe('asc');
  });
});

describe('BinderChoices', () => {
  let http: HttpTestingController;
  let choices: BinderChoices;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), BinderChoices],
    });
    choices = TestBed.inject(BinderChoices);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  const url = '/api/collections/a/filter-choices';
  it('ignores offline edits until a binder is open and again after closing', fakeAsync(() => {
    expect(choices.tags()).toEqual([]);
    expect(choices.data()).toBeUndefined();
    expect(choices.unavailable()).toBeFalse();
    choices.prefix('Trade');
    tick(200);
    http.expectNone(() => true);
    choices.open('a');
    http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    choices.close();
    expect(choices.unavailable()).toBeFalse();
    choices.prefix('');
    tick(200);
    http.expectNone(() => true);
  }));
  it('keeps the shared type order and exposes additional binder types once', () => {
    choices.open('a');
    http
      .expectOne(url)
      .flush({ types: ['Battle', 'Land', 'Tribal', 'Creature', 'Battle'], tags: [] });
    expect(
      filterRows(choices.data(), new CardFilters(), 'binder').types.map((chip) => chip.code),
    ).toEqual(['Creature', 'Land', 'Battle', 'Tribal']);
  });

  it('opens once, cancels old requests immediately and debounces only typing', fakeAsync(() => {
    choices.open('a');
    const request = http.expectOne(url);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ tagPrefix: '' });
    choices.prefix('T');
    expect(request.cancelled).toBeTrue();
    tick(150);
    choices.prefix('Tr');
    tick(199);
    http.expectNone(url);
    tick(1);
    const prefix = http.expectOne(url);
    expect(prefix.request.body).toEqual({ tagPrefix: 'Tr' });
    prefix.flush({ types: ['Land'], tags: ['Tr', 'Trade'] });
    expect(choices.data()?.types).toEqual(['Land']);
    expect(choices.tags()).toEqual(['Tr', 'Trade']);
    choices.prefix('Tra');
    expect(choices.tags()).toEqual([]);
    expect(choices.data()?.types).toEqual(['Land']);
    tick(200);
    const old = http.expectOne(url);
    choices.open('b');
    expect(old.cancelled).toBeTrue();
    expect(choices.data()).toBeUndefined();
    const next = http.expectOne('/api/collections/b/filter-choices');
    next.flush({ types: ['Creature'], tags: ['Only B'] });
    expect(choices.tags()).toEqual(['Only B']);
    choices.close();
    expect(choices.tags()).toEqual([]);
    expect(choices.data()).toBeUndefined();
  }));
  it('closes pending timers and recovers after a failed lookup', fakeAsync(() => {
    choices.open('a');
    http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    expect(choices.unavailable()).toBeTrue();
    choices.prefix('x');
    tick(200);
    http.expectOne(url).flush({ types: ['Token'], tags: ['x'] });
    expect(choices.unavailable()).toBeFalse();
    expect(choices.tags()).toEqual(['x']);
    choices.prefix('xx');
    choices.close();
    tick(300);
    http.expectNone(url);
  }));
});

describe('filterRows', () => {
  const legacy = { types: ['Instant', 'Land'], tags: [] };
  const single = {
    types: ['Creature'],
    colors: ['G'],
    cmc: ['7+'],
    rarities: ['common'],
    finish: ['foil'],
    condition: ['NM'],
    language: ['en'],
    set: [{ code: 'm11', name: 'Magic 2011' }],
    location: [{ id: 'b', name: 'Box' }],
    hasNoLocation: false,
    tags: [],
    duplicatesOnly: false,
  };
  const every = {
    ...single,
    types: ['Battle', 'Instant', 'Creature'],
    colors: [...'WUBRGCM'],
    cmc: [...'0123456', '7+'],
    rarities: ['common', 'rare', 'special', 'bonus', 'uncommon', 'mythic'],
    finish: ['nonfoil', 'foil', 'etched'],
    condition: ['NM', 'LP', 'MP', 'HP', 'DMG'],
    language: ['en', 'ja'],
    set: [...single.set, { code: 'und', name: 'Unsanctioned' }],
    hasNoLocation: true,
    tags: ['Trade', 'Keep'],
    duplicatesOnly: true,
  };
  const oneTag = { ...every, tags: ['Trade'] };
  const oneType = { ...legacy, types: ['Plane'] };
  const shared = { ...every, finish: ['nonfoil'] };
  const catalogs = {
    locations: [{ value: 'none', label: 'No location' }],
    languages: [{ code: 'en', name: 'English' }],
  };
  const active = new CardFilters();
  active.toggleColor('R');
  active.toggleType('Plane');
  active.toggleRarity('rare');
  Object.assign(active, {
    cmc: '0',
    set: 'abc',
    location: 'none',
    condition: 'LP',
    finish: 'etched',
    language: 'ja',
    tag: 'Trade',
    duplicatesOnly: true,
  });
  const none = new CardFilters();
  for (const [name, data, filters, variant, expected] of [
    ['unknown', undefined, none, 'binder', [10, 7, 8, 4, 3, 5, 1, 2, 2, 1, true, 0, '']],
    ['legacy', legacy, none, 'binder', [2, 7, 8, 4, 3, 5, 1, 2, 2, 1, true, 0, '']],
    ['legacy singleton', oneType, none, 'binder', [1, 7, 8, 4, 3, 5, 1, 2, 2, 1, true, 0, '']],
    ['one tag', oneTag, none, 'binder', [3, 7, 8, 6, 3, 5, 3, 3, 3, 2, true, 0, '']],
    [
      'single card',
      single,
      none,
      'binder',
      [1, 0, 1, 1, 0, 1, 2, 0, 0, 0, false, 0, 'Green, Foil, Box, English'],
    ],
    [
      'one shared finish',
      shared,
      none,
      'binder',
      [3, 7, 8, 6, 0, 5, 3, 3, 3, 3, true, 0, 'Regular'],
    ],
    [
      'missing active values',
      single,
      active,
      'binder',
      [2, 2, 2, 2, 2, 2, 3, 3, 3, 2, true, 0, ''],
    ],
    ['all', every, none, 'binder', [3, 7, 8, 6, 3, 5, 3, 3, 3, 3, true, 0, '']],
    ['build', every, none, 'build', [3, 7, 8, 6, 0, 0, 3, 0, 0, 0, false, 2, '']],
  ] as const) {
    it('offers the right rows for ' + name, () => {
      const r = filterRows(data, filters, variant, catalogs);
      expect([
        r.types.length,
        r.colors.length,
        r.cmc.length,
        r.rarities.length,
        r.finish.length,
        r.condition.length,
        r.set.length,
        r.location.length,
        r.language.length,
        r.tag.length,
        r.duplicates,
        r.sort.length,
        r.same,
      ]).toEqual([...expected]);
    });
  }
  it('omits an unassigned location and retains choices whose blanks the API skips', () => {
    const rows = filterRows(
      { ...single, location: [], hasNoLocation: true },
      none,
      'binder',
      catalogs,
    );
    expect(rows.same).toBe('Green, Foil, English');
    expect(rows.location).toEqual([]);
    expect(rows.types.map((c) => c.code)).toEqual(['Creature']);
    expect(rows.cmc.map((c) => c.code)).toEqual(['7+']);
    expect(rows.rarities.map((c) => c.code)).toEqual(['common']);
    expect(rows.set).toEqual([
      { value: '', label: 'Any' },
      { value: 'm11', label: 'M11 · Magic 2011', buttonLabel: 'M11', iconCode: 'm11' },
    ]);
  });
  it('preserves set order and codes, no location, extra rarities and active tags', () => {
    const r = filterRows(every, active, 'binder', catalogs);
    expect(r.set.map((o) => o.value)).toEqual(['', 'm11', 'und', 'abc']);
    expect(r.location.map((o) => o.value)).toEqual(['', 'none', 'b']);
    expect(r.rarities.map((c) => c.label)).toEqual(['C', 'U', 'R', 'M', 'Special', 'Bonus']);
    expect(r.tag.map((o) => o.label)).toEqual(['Any', 'Trade', 'Keep']);
    expect(r.language.map((o) => o.label)).toEqual(['Any', 'English', 'ja']);
  });
});
