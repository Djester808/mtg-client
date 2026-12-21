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
    expect(choices.types()).toEqual([]);
    expect(choices.unavailable()).toBeFalse();
    choices.prefix('Trade');
    tick(200);
    http.expectNone(() => true);
    choices.open('a', '');
    http.expectOne(url).flush(null, { status: 503, statusText: 'Unavailable' });
    choices.close();
    expect(choices.unavailable()).toBeFalse();
    choices.prefix('');
    tick(200);
    http.expectNone(() => true);
  }));
  it('keeps the shared type order and exposes additional binder types once', () => {
    choices.open('a', '');
    http
      .expectOne(url)
      .flush({ types: ['Battle', 'Land', 'Tribal', 'Creature', 'Battle'], tags: [] });
    expect(choices.types().map((chip) => chip.code)).toEqual([
      'Creature',
      'Land',
      'Battle',
      'Tribal',
    ]);
  });

  it('opens once, cancels old requests immediately and debounces only typing', fakeAsync(() => {
    choices.open('a', '');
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
    expect(choices.types().map((t) => t.code)).toEqual(['Land']);
    expect(choices.tags()).toEqual(['Tr', 'Trade']);
    choices.prefix('Tra');
    expect(choices.tags()).toEqual([]);
    expect(choices.types().map((t) => t.code)).toEqual(['Land']);
    tick(200);
    const old = http.expectOne(url);
    choices.open('b', '');
    expect(old.cancelled).toBeTrue();
    expect(choices.types()).toEqual([]);
    const next = http.expectOne('/api/collections/b/filter-choices');
    next.flush({ types: ['Creature'], tags: ['Only B'] });
    expect(choices.tags()).toEqual(['Only B']);
    choices.close();
    expect(choices.tags()).toEqual([]);
    expect(choices.types()).toEqual([]);
  }));
  it('closes pending timers and recovers after a failed lookup', fakeAsync(() => {
    choices.open('a', '');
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
