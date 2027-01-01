import { CardSearchBase } from '../card-search-base';
import { TestBed, ComponentFixture, fakeAsync, tick, flush } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { CardFilters } from '../../models/card-filters';
import { signal } from '@angular/core';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { setPointer, styledFrame } from '../../testing/styled-frame';
import { CollectionFiltersComponent } from './collection-filters.component';

describe('Collection filters in the binder', () => {
  let fixture: ComponentFixture<CollectionFiltersComponent>;
  let http: HttpTestingController;
  let filters: CardFilters;
  const isPhone = signal(false);
  const endpoint = '/api/collections/binder/filter-choices';
  const query = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const all = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(selector));
  const click = (selector: string) => {
    query(selector).click();
    fixture.detectChanges();
  };
  const input = (key: string, value: unknown) => {
    fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const expand = () => {
    click('.filters-trigger');
    const req = http.expectOne(endpoint);
    req.flush({ types: ['Enchantment', 'Creature'], tags: ['Trade'] });
    fixture.detectChanges();
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CollectionFiltersComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    isPhone.set(false);
    Object.assign(TestBed.inject(BreakpointsService), { isPhone, isTouch: isPhone });
    filters = new CardFilters();
    fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentRef.setInput('filters', filters);
    fixture.componentRef.setInput('binderId', 'binder');
    fixture.componentRef.setInput('copies', 200);
    input('matchingCopies', 125);
  });
  afterEach(() => http.verify());

  it('builds exact and open mana searches', () => {
    class Search extends CardSearchBase {
      query() {
        return this.buildNonSetQuery('');
      }
    }
    const search = new Search();
    for (const [value, query] of Object.entries({ '6': 'cmc=6', '7+': 'cmc>=7', '6+': 'cmc>=6' })) {
      search.filters.cmc = value;
      expect(search.query()).toBe(query);
    }
  });
  for (const rarity of ['Special', 'Bonus']) {
    it('removes ' + rarity, () => {
      filters.toggleRarity(rarity.toLowerCase());
      input('copies', 201);
      click('[aria-label="Remove Rarity: ' + rarity + '"]');
      expect(filters.rarities.size).toBe(0);
    });
  }
  for (const value of ['6', '7+']) {
    it('replaces a legacy mana range with ' + value, () => {
      filters.cmc = '6+';
      input('copies', 201);
      expect(query('.filter-token').textContent?.trim()).toBe('Mana value: 6+');
      expand();
      expect(all('[aria-pressed=true]').map((e) => e.title)).toEqual(['6', '7+']);
      click('[title="' + value + '"]');
      expect(filters.cmc).toBe(value);
    });
  }
  it('shows only the total for an older page, and counts a single matching card', () => {
    input('copies', 5);
    input('matchingCopies', undefined);
    expand();
    const count = () => query('[role=status]').textContent?.trim().replace(/\s+/g, ' ');
    expect(count()).toBe('5 cards');
    input('matchingCopies', 5);
    expect(count()).toBe('5 cards');
    click('[title=Creature]');
    expect(count()).toBe('5 of 5 cards');
    input('copies', 1);
    input('matchingCopies', 1);
    expect(count()).toBe('1 of 1 card');
  });

  it('names each row of choices as a group, so a bare mana value says what it is', () => {
    click('.filters-trigger');
    http.expectOne(endpoint).flush({ types: [], tags: [] });
    fixture.detectChanges();
    expect(
      all('app-filter-chips[role=group]').map((group) => group.getAttribute('aria-label')),
    ).toEqual(['Color', 'Mana value', 'Rarity', 'Finish', 'Condition']);
  });

  it('shows the selected mode, updates the token and describes each rule', () => {
    expand();
    click('[title=Green]');
    const radios = all('[aria-label="Color matching"] [role=radio]');
    expect(radios.map((r) => r.textContent?.trim())).toEqual(['Includes', 'Only', 'Exactly']);
    for (const [i, note] of [
      'Every picked color, plus any others.',
      'Any of your colors, no others.',
      'All your colors, no others.',
    ].entries()) {
      radios[i].click();
      fixture.detectChanges();
      expect(radios.map((r) => r.tabIndex)).toEqual(radios.map((_, j) => Number(i === j) - 1));
      expect(query('.filter-token').textContent?.trim()).toBe(
        radios[i].textContent?.trim() + ' green',
      );
      expect(query('.facets').textContent).toContain(note);
    }
  });

  it('offers the first eight distinct names with their real thumbnail, cost and set', () => {
    const card = (name: string, setCode = 'm10') => ({
      cardDetails: { name, setCode, manaCost: '{1}{R}', imageUriSmall: '/assets/favicon.ico' },
    });
    input('cards', [
      ...'JIHGFEDCBA'.split('').map((letter) => card('Bolt ' + letter)),
      card('Bolt A', 'm11'),
      card('Forest'),
      { cardDetails: null },
    ]);
    const box = query('.filter-input') as HTMLInputElement;
    box.focus();
    box.value = '  bOlT ';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const rows = all('[role=option]');
    expect(rows.map((row) => row.querySelector('.name')?.textContent)).toEqual(
      'ABCDEFGH'.split('').map((letter) => 'Bolt ' + letter),
    );
    // The set is told by its icon, so its code is also there as text for a screen reader.
    expect(rows[0].querySelector('.sr-only')?.textContent).toBe('m10');
    expect(rows[0].querySelector('img')?.getAttribute('src')).toBe('/assets/favicon.ico');
    expect(rows[0].querySelectorAll('.ms-cost').length).toBe(2);
    expect(rows[0].querySelector('app-set-icon img')?.getAttribute('src')).toContain('/m10.svg');
    expect(box.getAttribute('aria-controls')).toBe(query('[role=listbox]').id);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(filters.query).toBe('Bolt A');
    expect(box.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps search switches in the field and synchronizes their removable tokens', () => {
    input('cards', []);
    for (const [label, key] of [
      ['Match case', 'matchCase'],
      ['Whole word', 'matchWord'],
      ['Regular expression', 'regex'],
    ] as const) {
      const selector = `.filter-wrap [aria-label="${label}"]`;
      click(selector);
      expect(filters[key]).toBeTrue();
      expect(query(selector).getAttribute('aria-pressed')).toBe('true');
      click(`[aria-label="Remove ${label}"]`);
      expect(filters[key]).toBeFalse();
      expect(query(selector).getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('uses the whole binder, keeps choices while paging, and refreshes active chips after token removal', () => {
    http.expectNone(endpoint);
    let changed = 0;
    fixture.componentInstance.changed.subscribe(() => changed++);
    expand();
    expect(document.activeElement).toBe(query('header .done'));
    expect(query('[role=status]').textContent?.trim()).toBe('200 cards');
    expect(all('[data-chips=types] button').map((el) => el.textContent?.trim())).toEqual([
      'Creature',
      'Enchantment',
    ]);
    http.expectNone(endpoint);
    click('[title=Creature]');
    input('matchingCopies', 0);
    expect(query('[role=status]').textContent?.replace(/\s+/g, ' ')).toContain('0 of 200 cards');
    click('[title=Green]');
    click('[title=Mythic]');
    click('[title="7+"]');
    expect(changed).toBe(4);
    expect(query('.badge-count').textContent).toBe('4');
    expect(all('[aria-pressed=true]').length).toBe(4);
    click('header .done');
    expect(document.activeElement).toBe(query('.filters-trigger'));
    click('[aria-label="Remove Includes green"]');
    expect(filters.colors.size).toBe(0);
    expect(document.activeElement).toBe(query('[aria-label="Remove Rarity: Mythic"]'));
    expand();
    expect(query('[title=Green]').getAttribute('aria-pressed')).toBe('false');
    expect(query('[title=Creature]').getAttribute('aria-pressed')).toBe('true');
    click('header .clear');
    expect(query('.filter-tokens')).toBeNull();
    expect(query('.badge-count')).toBeNull();
    expect(all('[aria-pressed=true]').length).toBe(0);
    expect(query('header .clear')).toBeNull();
    expect(document.activeElement).toBe(query('header .done'));
    expect(changed).toBe(6);
  });

  it('keeps the high contrast hover token white and draws a distinct inset focus edge', () => {
    input('cards', []);
    const field = query('.filter-input');
    field.style.transition = 'none';
    const root = document.documentElement;
    root.classList.add('high-contrast');
    try {
      const style = getComputedStyle(field);
      expect(style.borderTopColor).toBe('rgb(255, 255, 255)');
      expect(style.getPropertyValue('--ctl-field-border-hover').trim()).toBe('#fff');
      field.focus();
      expect(style.borderTopColor).toBe('rgb(91, 141, 217)');
      expect(style.outlineColor).toBe(style.borderTopColor);
      expect(style.outlineWidth).toBe('2px');
    } finally {
      root.classList.remove('high-contrast');
    }
  });

  for (const pointer of ['mouse', 'touch'] as const) {
    it(`reserves room only for visible search controls in the short landscape rail, ${pointer}`, async () => {
      filters.query = 'Bolt';
      input('cards', []);
      expand();
      const f = await styledFrame(667, 375);
      const { frame, doc, win } = f;
      try {
        setPointer(f, pointer);
        doc.body.innerHTML = fixture.nativeElement.outerHTML;
        doc.querySelector<HTMLElement>('.binder-panel')!.showPopover();
        const touch = pointer === 'touch';
        const visible = (selector: string) =>
          Array.from(doc.querySelectorAll(selector)).filter(
            (el) => el.getBoundingClientRect().width,
          );
        expect(visible('.search-mode').length).toBe(touch ? 0 : 3);
        expect(visible('.phone-options button').length).toBe(touch ? 3 : 0);
        const field = doc.querySelector<HTMLElement>('.filter-input')!;
        const clear = doc.querySelector('app-search-clear')!;
        expect(parseFloat(win.getComputedStyle(field).paddingRight)).toBe(
          clear.getBoundingClientRect().width + 6 + (touch ? 0 : 84),
        );
      } finally {
        frame.remove();
      }
    });
  }

  it('leaves the search out of the deck row, where the field already shows it', () => {
    filters.query = 'Bolt';
    input('variant', 'deck');
    expect(query('.filter-tokens')).toBeNull();
    expect(query('.filters-trigger .badge-count').textContent!.trim()).toBe('1');
    filters.cmc = '3';
    input('copies', 201);
    const names = all('.filter-tokens button').map(
      (b) => b.getAttribute('aria-label') ?? b.textContent!.trim(),
    );
    // The count is of the chips the row could hold, not of the search.
    expect(names).toEqual(['1 more filter', 'Remove Mana value: 3', 'Clear all']);
    expect(query('.filters-trigger .badge-count').textContent!.trim()).toBe('2');
  });

  it('opens the deck overflow at Done and restores Filters when the last chip goes', () => {
    filters.query = 'Bolt';
    filters.toggleType('Land');
    filters.cmc = '3';
    input('variant', 'deck');
    const more = query('[aria-label="2 more filters"]');
    expect(more).not.toBeNull();
    more.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(query('.done'));
    click('.done');
    const chips = query('.filter-tokens');
    chips.style.cssText = 'display:flex;position:static;width:900px';
    click('[aria-label="Remove Type: Land"]');
    expect(document.activeElement).toBe(query('[aria-label="Remove Mana value: 3"]'));
    click('[aria-label="Remove Mana value: 3"]');
    expect(filters.cmc).toBeNull();
    expect(filters.query).toBe('Bolt');
    expect(document.activeElement).toBe(query('.filters-trigger'));
    expect(query('.filter-tokens')).toBeNull();
  });

  it('hands focus to Clear all when the next chip is too wide for the row', () => {
    filters.toggleType('Land');
    filters.tag = 'W'.repeat(40);
    input('variant', 'deck');
    const chips = query('.filter-tokens');
    chips.style.cssText = 'display:flex;position:static;width:300px';
    click('[aria-label="Remove Type: Land"]');
    expect(query('.filter-tokens .filter-token:not(.is-spare)')).toBeNull();
    expect(document.activeElement).toBe(query('.filter-tokens .clear'));
  });

  it('places Clear all one gap after the last filter and returns focus to Filters', () => {
    filters.query = 'Bolt';
    input('copies', 201);
    const group = query('.filter-tokens');
    group.style.width = '480px';
    const chip = query('.filter-token');
    const clear = query('.filter-tokens .clear');
    // Layout offsets ignore the chip's entrance animation.
    expect(clear.offsetTop).toBe(chip.offsetTop);
    expect(clear.offsetLeft - chip.offsetLeft - chip.offsetWidth).toBe(8);
    click('.filter-tokens .clear');
    expect(query('.filter-tokens')).toBeNull();
    expect(document.activeElement).toBe(query('.filters-trigger'));
  });

  it('reveals a newly added filter without taking focus, including one before the other chips', async () => {
    filters.toggleType('Land');
    filters.toggleType('Creature');
    filters.toggleType('Enchantment');
    input('copies', 201);
    const rail = query('.token-rail');
    expect(rail).not.toBeNull();
    rail.style.flex = '0 0 200px';
    const trigger = query('.filters-trigger');
    trigger.focus();
    const update = async (copies: number) => {
      input('copies', copies);
      await new Promise((done) => requestAnimationFrame(done));
      expect(document.activeElement).toBe(trigger);
    };
    await update(202);
    rail.scrollLeft = 0;
    filters.toggleRarity('rare');
    await update(203);
    expect(rail.scrollLeft).toBe(rail.scrollWidth - rail.clientWidth);
    expect(rail.scrollLeft).toBeGreaterThan(0);
    filters.query = 'Bolt';
    await update(204);
    expect(rail.scrollLeft).toBe(0);
  });

  it('keeps an active type as a selected chip offline so it can be turned off', () => {
    filters.toggleType('Instant');
    input('offline', true);
    click('.filters-trigger');
    http.expectNone(endpoint);
    const chips = all('[data-chips=types] button');
    expect(chips.map((chip) => chip.title)).toContain('Creature');
    const instant = query('[title=Instant]');
    expect(instant.getAttribute('aria-pressed')).toBe('true');
    expect(query('.binder-panel small').textContent).toBe(
      'Other types and tag suggestions need a connection.',
    );
    instant.click();
    fixture.detectChanges();
    expect(filters.types.size).toBe(0);
    expect(instant.getAttribute('aria-pressed')).toBe('false');
    expect(query('.filter-tokens')).toBeNull();
    expect(query('.badge-count')).toBeNull();
  });

  it('lists an active type the binder choices do not include, after the choices', () => {
    filters.toggleType('Plane');
    input('matchingCopies', 126);
    click('.filters-trigger');
    http.expectOne(endpoint).flush({ types: ['Creature'], tags: [] });
    fixture.detectChanges();
    const chips = all('[data-chips=types] button');
    expect(chips.map((chip) => chip.textContent?.trim())).toEqual(['Creature', 'Plane']);
    expect(chips.map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    // The OnPush chip row is handed the same list until the choices or active types change.
    const list = fixture.componentInstance.rows()!.types;
    expect(fixture.componentInstance.rows()!.types).toBe(list);
  });

  it('cancels requests on close, destruction, binder change and disconnection', () => {
    click('.filters-trigger');
    const pending = http.expectOne(endpoint);
    click('.filters-trigger');
    expect(pending.cancelled).toBeTrue();
    expect(query('.filters-trigger').getAttribute('aria-expanded')).toBe('false');
    click('.filters-trigger');
    const next = http.expectOne(endpoint);
    input('offline', true);
    expect(next.cancelled).toBeTrue();
    click('.filters-trigger');
    http.expectNone(endpoint);
    expect(query('.binder-panel').textContent).toContain('need a connection');
    const done = query('.done');
    done.focus();
    input('offline', false);
    expect(query('.binder-panel').matches(':popover-open')).toBeTrue();
    http.expectOne(endpoint).flush({ types: ['Enchantment', 'Creature'], tags: ['Trade'] });
    fixture.detectChanges();
    expect(document.activeElement).toBe(done);
    expect(query('[title=Enchantment]')).not.toBeNull();
    input('binderId', 'another');
    expect(query('.filters-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(query('.same')).toBeNull();
    click('.filters-trigger');
    const last = http.expectOne('/api/collections/another/filter-choices');
    fixture.destroy();
    expect(last.cancelled).toBeTrue();
  });

  const failure = { status: 503, statusText: 'Unavailable' };
  it('retries a failed initial lookup with focus on Done and preserves the set format', () => {
    input('sets', [
      { value: 'mh3', label: 'MH3 · Modern Horizons 3', buttonLabel: 'MH3', iconCode: 'mh3' },
    ]);
    click('.filters-trigger');
    const check = () => {
      click('.set-filter-menu button');
      expect(all('[role=option]').map((el) => el.textContent?.trim())).toEqual([
        'Any',
        'MH3 · Modern Horizons 3',
      ]);
      expect(query('[role=option] img')?.getAttribute('src')).toContain('/mh3.svg');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
    };
    expect(query('.set-filter-menu')).toBeNull();
    http.expectOne(endpoint).flush(null, failure);
    fixture.detectChanges();
    check();
    expect(query('.binder-panel').textContent).toContain('Could not load the choices.');
    expect(query('.binder-panel').textContent).not.toContain('need a connection');
    click('.binder-panel small button');
    expect(document.activeElement).toBe(query('.done'));
    const req = http.expectOne(endpoint);
    expect(req.request.body).toEqual({ tagPrefix: '' });
    req.flush({ ...single, set: [{ code: 'mh3', name: 'Modern Horizons 3' }] });
    fixture.detectChanges();
    expect(query('.binder-panel small button')).toBeNull();
    check();
  });

  it('shows the first eight suggestions after a press during refresh and distinguishes later lookup states', fakeAsync(() => {
    answer({ ...single, tags: ['Trade'] });
    click('.done');
    click('.filters-trigger');
    query('.tag-field button').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    click('.tag-field button');
    const menu = () => query('.asm-menu').textContent!;
    expect(menu()).toContain('Loading tags…');
    const tags = Array.from({ length: 8 }, (_, i) => 'Trade ' + i);
    http.expectOne(endpoint).flush({ ...single, tags });
    fixture.detectChanges();
    expect(all('[role=option]').map((el) => el.textContent?.trim())).toEqual(['Any', ...tags]);
    expect(menu()).toContain('Type to find more tags');
    const field = query('.asm-menu input') as HTMLInputElement;
    const search = (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(menu()).toContain('Loading tags…');
      expect(menu()).not.toContain('No matches');
      tick(200);
      const req = http.expectOne(endpoint);
      expect(req.request.body).toEqual({ tagPrefix: value });
      return req;
    };
    search('Tr').flush({ ...single, tags: tags.slice(0, 7) });
    fixture.detectChanges();
    expect(menu()).not.toContain('Type to find more tags');
    search('Trad').flush(null, failure);
    fixture.detectChanges();
    expect(menu()).toContain('Could not load tags.');
    expect(menu()).not.toContain('No matches');
    search('Trades').flush({ ...single, tags: [] });
    fixture.detectChanges();
    expect(menu()).toContain('No matches. Try another name.');
    search('').flush({ ...single, tags });
    fixture.detectChanges();
    expect(all('[role=option]').length).toBe(9);
  }));

  it('explains offline tag search without claiming there are no matches', () => {
    input('offline', true);
    click('.filters-trigger');
    click('.tag-field button');
    const field = query('.asm-menu input') as HTMLInputElement;
    field.value = 'x';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(query('.asm-menu').textContent).toContain('Tag suggestions need a connection.');
    expect(query('.asm-menu').textContent).not.toContain('No matches');
  });

  it('applies exact tags immediately and keeps suggestions separate from the query', fakeAsync(() => {
    expand();
    click('.tag-field button');
    const tag = query('.asm-menu input') as HTMLInputElement;
    expect(tag.maxLength).toBe(64);
    tag.value = 'Trad';
    tag.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(filters.tag).toBe('Trad');
    expect(query('.filter-token').textContent).toContain('Tag: Trad');
    tick(200);
    const req = http.expectOne(endpoint);
    expect(req.request.body).toEqual({ tagPrefix: 'Trad' });
    req.flush({ types: ['Land'], tags: ['Trade', 'Trading'] });
    fixture.detectChanges();
    expect(all('.asm-menu [role=option]').map((el) => el.textContent?.trim())).toEqual([
      'Trade',
      'Trading',
    ]);
    expect(filters.tag).toBe('Trad');
    click('header .clear');
    tick(200);
    expect(http.expectOne(endpoint).request.body).toEqual({ tagPrefix: '' });
  }));

  it('removes the last token, clears all and returns to the trigger', () => {
    filters.query = 'Bear';
    input('cards', []);
    click('.filter-token');
    expect(filters.query).toBe('');
    expect(document.activeElement).toBe(query('.filters-trigger'));
    expand();
    click('.duplicates');
    click('header .done');
    expect(filters.duplicatesOnly).toBeTrue();
    click('.clear');
    expect(filters.duplicatesOnly).toBeFalse();
    expect(document.activeElement).toBe(query('.filters-trigger'));
  });

  it('clears from the page into the search box, or to the trigger when there is no box', () => {
    filters.toggleType('Instant');
    fixture.componentInstance.clear(true);
    fixture.detectChanges();
    expect(filters.hasAny).toBeFalse();
    expect(document.activeElement).toBe(query('.filters-trigger'));
    input('cards', []);
    filters.toggleType('Instant');
    fixture.componentInstance.clear(true);
    expect(document.activeElement).toBe(query('app-binder-search input'));
  });

  it('keeps the nested select above the panel and dismisses it first', () => {
    input('sets', [
      { value: '__all', label: 'All sets' },
      { value: 'und', label: 'Unsanctioned (UND)', iconCode: 'und' },
    ]);
    expand();
    click('.set-filter-menu button');
    expect(query('.binder-panel [role="listbox"]')).not.toBeNull();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(escape);
    fixture.detectChanges();
    expect(query('.binder-panel [role="listbox"]')).toBeNull();
    expect(query('.binder-panel').matches(':popover-open')).toBeTrue();
    expect(query('.filters-trigger').getAttribute('aria-expanded')).toBe('true');
  });

  const single = {
    types: ['Instant'],
    tags: [],
    colors: ['R'],
    cmc: ['1'],
    rarities: ['uncommon'],
    finish: ['nonfoil'],
    condition: ['NM'],
    language: ['en'],
    set: [{ code: 'm11', name: 'Magic 2011' }],
    location: [],
    hasNoLocation: true,
    duplicatesOnly: false,
  };
  function answer(data: object) {
    click('.filters-trigger');
    http.expectOne(endpoint).flush(data);
    fixture.detectChanges();
  }

  it('offers even a single condition and tag without claiming every card has them', () => {
    input('languages', [{ code: 'en', name: 'English' }]);
    answer({ ...single, tags: ['Trade'] });
    expect(query('.same')?.textContent?.trim()).toBe('Same on every card: Red, Regular, English');
    expect(all('.facets button,header .clear').map((b) => b.textContent?.trim())).toEqual([
      'Instant',
      '1',
      'U',
      'NM',
      'Set Any',
      'Tag Any',
    ]);
    click('[title="Near mint"]');
    expect(filters.condition).toBe('NM');
    click('.tag-field button');
    click('[role=option]:last-of-type');
    expect(filters.tag).toBe('Trade');
  });

  for (const [name, copies, uniform] of [
    ['one card', 1, undefined],
    [
      'the server calls them uniform',
      200,
      ['types', 'colors', 'cmc', 'rarities', 'finish', 'condition', 'language', 'set', 'tags'],
    ],
  ] as const) {
    it('leaves no button for single values when ' + name, () => {
      input('copies', copies);
      input('languages', [{ code: 'en', name: 'English' }]);
      answer({ ...single, tags: ['Trade'], uniform });
      expect(all('.facets button').length).toBe(0);
      expect(query('.same')?.textContent).toContain('Mana value 1, Uncommon, Regular, Near mint');
      expect(query('.same')?.textContent).toContain('English, Tag Trade');
    });
  }

  it('holds room on a first opening only for a binder of more than one page', () => {
    // Four copies in three rows: a duplicate does not make a tiny binder large.
    input(
      'cards',
      [{}, {}, {}].map((_, i) => ({ id: 'c' + i, cardDetails: null })),
    );
    input('copies', 4);
    click('.filters-trigger');
    const panel = query('.binder-panel');
    expect(panel.classList).not.toContain('first-open');
    input('copies', 101);
    expect(panel.classList).toContain('first-open');
    http.expectOne(endpoint).flush(single);
  });

  it('names the Tag list for tags and retries a failed lookup in place', fakeAsync(() => {
    expand();
    click('.tag-field button');
    expect(query('.asm-menu [role=listbox]').getAttribute('aria-label')).toBe('Tags');
    const field = query('.asm-menu input') as HTMLInputElement;
    field.focus();
    field.value = 'Zz';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    tick(200);
    http.expectOne(endpoint).flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    click('.tag-state button');
    expect(document.activeElement).toBe(field);
    tick(200);
    expect(http.expectOne(endpoint).request.body).toEqual({ tagPrefix: 'Zz' });
    flush();
  }));

  it('holds the Tag list’s Try again for the wait a 429 names, then says it is over', fakeAsync(() => {
    expand();
    click('.tag-field button');
    const field = query('.asm-menu input') as HTMLInputElement;
    field.value = 'Zz';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    tick(200);
    http
      .expectOne(endpoint)
      .flush(
        { detail: 'Too many requests. Try again in 3 seconds.' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    fixture.detectChanges();
    const retry = query('.tag-state button') as HTMLButtonElement;
    expect(query('.tag-status').textContent).toContain('Try again in 3 seconds.');
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    retry.click();
    tick(200);
    http.expectNone(endpoint);

    tick(3000);
    fixture.detectChanges();
    expect(query('.tag-status').textContent).toContain('You can try again now.');
    expect(retry.hasAttribute('aria-disabled')).toBeFalse();
    retry.click();
    tick(200);
    http.expectOne(endpoint).flush(single);
    flush();
  }));

  it('marks the Finish row as stacked only while it sits under Rarity', () => {
    answer({ ...single, rarities: ['common', 'rare'], finish: ['nonfoil', 'foil'] });
    const pair = query('.pair') as HTMLElement;
    pair.style.cssText = 'display:flex;flex-direction:row;align-items:flex-start';
    const finish = pair.children[1] as HTMLElement;
    finish.style.cssText = 'position:relative;top:40px';
    input('copies', 2);
    expect(pair.classList).toContain('stacked');
    finish.style.top = '0';
    input('copies', 3);
    expect(pair.classList).not.toContain('stacked');
  });

  it('keeps the name Tag on its button for a typed tag that no suggestion holds', fakeAsync(() => {
    expand();
    click('.tag-field button');
    const field = query('.asm-menu input') as HTMLInputElement;
    field.value = 'Zz';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    tick(200);
    http.expectOne(endpoint).flush({ types: ['Land'], tags: [] });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
    const button = query('.tag-field button');
    expect(button.textContent?.trim()).toBe('Tag Zz');
    expect(button.getAttribute('aria-label')).toBe('Tag: Zz');
    flush();
  }));

  it('keeps active missing values selectable, then restores focus when a row disappears', () => {
    filters.toggleColor('G');
    filters.cmc = '6+';
    filters.duplicatesOnly = true;
    filters.set = 'und';
    answer(single);
    expect(all('[data-chips=colors] button').map((b) => b.title)).toEqual(['Red', 'Green']);
    expect(all('[data-chips=cmc] button').map((b) => b.title)).toEqual(['1', '6', '7+']);
    expect(query('.set-filter-menu button').textContent).toContain('UND');
    expect(query('.duplicates').getAttribute('aria-pressed')).toBe('true');
    query('[title=Green]').focus();
    click('[title=Green]');
    expect(query('[data-chips=colors]')).toBeNull();
    expect(document.activeElement).toBe(query('.done'));
    click('header .clear');
    expect(filters.hasAny).toBeFalse();
    expect(query('.duplicates')).toBeNull();
    expect(document.activeElement).toBe(query('.done'));
  });

  it('keeps keyboard focus on the same chip across a late answer until reopening', () => {
    answer({ ...single, colors: ['R', 'G'] });
    click('.done');
    click('.filters-trigger');
    const green = query('[title=Green]');
    green.focus();
    green.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    http.expectOne(endpoint).flush(single);
    fixture.detectChanges();
    expect(document.activeElement).toBe(green);
    click('.done');
    click('.filters-trigger');
    expect(query('[title=Green]')).toBeNull();
    http.expectOne(endpoint).flush(single);
  });

  it('does not move a pressed control when a delayed answer arrives', () => {
    answer({ ...single, colors: ['R', 'G'] });
    click('.done');
    click('.filters-trigger');
    const green = query('[title=Green]');
    green.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    http.expectOne(endpoint).flush(single);
    fixture.detectChanges();
    expect(query('[title=Green]')).toBe(green);
    green.click();
    fixture.detectChanges();
    expect(filters.colors.has('G')).toBeTrue();
    click('.done');
    click('.filters-trigger');
    expect(all('[data-chips=colors] button').map((b) => b.title)).toEqual(['Red', 'Green']);
    http.expectOne(endpoint).flush(single);
  });

  it('reveals color matching only after selection and keeps the active chip focused', () => {
    expand();
    expect(query('app-color-mode')).toBeNull();
    const chip = query('[title=Green]');
    chip.focus();
    click('[title=Green]');
    expect(document.activeElement).toBe(chip);
    expect(query('[role=radio][aria-checked=true]').textContent?.trim()).toBe('Includes');
    click('[title=Green]');
    expect(query('app-color-mode')).toBeNull();
  });

  it('uses only the build facets, search settings and ordering without requesting binder data', () => {
    input('variant', 'build');
    click('.filters-trigger');
    http.expectNone(endpoint);
    expect(all('[data-chips]').map((e) => e.dataset['chips'])).toEqual([
      'types',
      'colors',
      'cmc',
      'rarities',
    ]);
    expect(all('.facets .asm-btn').map((b) => b.getAttribute('aria-label')?.split(':')[0])).toEqual(
      ['Set', 'Sort'],
    );
    expect(query('.duplicates')).toBeNull();
    click('.sort-field button');
    click('[role=option]:last-of-type');
    expect(filters.sort).toBe('cmc');
    expect(query('.direction').getAttribute('aria-pressed')).toBe('false');
    click('.direction');
    expect(filters.sortDir).toBe('desc');
    expect(query('.direction').getAttribute('aria-pressed')).toBe('true');
    click('.phone-options button');
    expect(filters.matchCase).toBeTrue();
  });

  it('waits for the first response, offers the full fallback on failure, and scopes cached choices to one binder', () => {
    click('.filters-trigger');
    const buttons = () => all('[data-chips=types] button').map((b) => b.title);
    expect(all('.facet')).toEqual([]);
    expect(query('.choices-status').textContent?.trim()).toBe('Loading choices…');
    http.expectOne(endpoint).flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(buttons()).toContain('Creature');
    expect(query('.choices-status button').textContent?.trim()).toBe('Try again');
    click('.done');
    answer({ ...single, types: ['Plane', 'Battle'] });
    click('.done');
    click('.filters-trigger');
    expect(buttons()).toEqual(['Plane', 'Battle']);
    http.expectOne(endpoint).flush(single);
    fixture.detectChanges();
    expect(buttons()).toEqual(['Instant']);
    input('binderId', 'b');
    click('.filters-trigger');
    expect(buttons()).toEqual([]);
    query('.done').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    http.expectOne('/api/collections/b/filter-choices').flush(single);
    fixture.detectChanges();
    expect(buttons()).toEqual(['Instant']);
  });

  it('finds the last set by name, sends its code and returns focus to the trigger', () => {
    answer({
      ...single,
      set: Array.from({ length: 12 }, (_, i) => ({ code: 's' + i, name: 'Edition ' + i })),
    });
    click('.set-filter-menu button');
    const field = query('.asm-menu input') as HTMLInputElement;
    field.value = 's11';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(all('[role=option]').map((e) => e.textContent?.trim())).toEqual(['S11 · Edition 11']);
    expect(query('[role=option] img')?.getAttribute('src')).toContain('/s11.svg');
    field.value = 'ION 11';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(all('[role=option]').map((e) => e.textContent?.trim())).toEqual(['S11 · Edition 11']);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(filters.set).toBe('s11');
    expect(document.activeElement).toBe(query('.set-filter-menu button'));
    expect(query('.filter-token').textContent).toContain('Set: S11');
  });

  it('filters by each finish and condition and clears it with a second press', () => {
    expand();
    for (const [key, values] of [
      ['finish', ['nonfoil', 'foil', 'etched']],
      ['condition', ['NM', 'LP', 'MP', 'HP', 'DMG']],
    ] as const) {
      const chips = all('[data-chips=' + key + '] button');
      expect(chips.map((b) => b.textContent?.trim())).toEqual(
        key === 'finish' ? ['Regular', 'Foil', 'Etched'] : ['NM', 'LP', 'MP', 'HP', 'DMG'],
      );
      for (const [i, value] of values.entries()) {
        chips[i].click();
        fixture.detectChanges();
        expect(filters[key]).toBe(value);
        expect(chips[i].getAttribute('aria-pressed')).toBe('true');
        expect(query('.filter-token').textContent).toContain(chips[i].textContent!.trim());
        chips[i].click();
        fixture.detectChanges();
        expect(filters[key]).toBe('');
        expect(query('.filter-token')).toBeNull();
      }
    }
  });

  for (const pointer of ['mouse', 'touch'] as const) {
    it(
      'fits compact rows and pins Done across text scales and choice counts, ' + pointer,
      async () => {
        const f = await styledFrame(375, 667);
        try {
          answer({ ...single, condition: [] });
          setPointer(f, pointer);
          const { doc, frame } = f;
          doc.documentElement.style.cssText =
            '--font-body:"DejaVu Sans",sans-serif;--font-display:"DejaVu Sans",sans-serif';
          for (const length of [1, 4, 8, 12]) {
            if (length !== 1) {
              click('.filters-trigger');
              answer({
                types: Array.from({ length }, (_, i) => 'Planeswalker ' + i),
                tags: ['Trade', 'Keep'],
              });
            }
            doc.body.innerHTML =
              '<app-card-grid-filters class="ctl-panel"><app-collection-filters>' +
              fixture.nativeElement.outerHTML +
              '</app-collection-filters></app-card-grid-filters>';
            const panel = doc.querySelector<HTMLElement>('.binder-panel')!;
            panel.style.animation = 'none';
            // A static copy: nothing placed it, so it has no button to take its room from.
            panel.style.removeProperty('--room');
            panel.showPopover();
            for (const [width, height] of [
              [320, 568],
              [375, 667],
              [667, 375],
              [768, 1024],
              [1280, 800],
              [1920, 1080],
            ]) {
              frame.style.width = width + 'px';
              frame.style.height = height + 'px';
              for (const scale of [1, 2]) {
                doc.documentElement.style.setProperty('--text-scale', String(scale));
                doc.documentElement.toggleAttribute('data-large-text', scale === 2);
                const where = [length, width, scale].join('/');
                expect(panel.scrollWidth).withContext(where).toBe(panel.clientWidth);
                expect(panel.offsetWidth)
                  .withContext(where)
                  .toBeLessThanOrEqual(Math.min(width, 616));
                if (width < 640) {
                  expect(panel.offsetHeight)
                    .withContext(where)
                    .toBeLessThanOrEqual(Math.round(height * 0.88));
                  expect(panel.getBoundingClientRect().bottom)
                    .withContext(where)
                    .toBeCloseTo(height, 0);
                }
                if (width === 1280 && scale === 1)
                  expect(panel.scrollHeight).withContext(where).toBe(panel.clientHeight);
                const buttons = panel.querySelectorAll<HTMLButtonElement>(
                  '[data-chips=types] button',
                );
                expect(buttons.length).toBe(length);
                for (const b of Array.from(buttons)) {
                  const min = pointer === 'mouse' && width >= 640 ? 36 : 44;
                  expect(Math.min(b.offsetHeight, b.offsetWidth))
                    .withContext(where)
                    .toBeGreaterThanOrEqual(min);
                }
                panel.scrollTop = panel.scrollHeight;
                expect(panel.querySelector('header')!.getBoundingClientRect().top)
                  .withContext(where)
                  .toBeGreaterThanOrEqual(panel.getBoundingClientRect().top);
                panel.scrollTop = 0;
              }
            }
          }
        } finally {
          f.frame.remove();
        }
      },
    );
  }

  it('toggles from the trigger, restores focus and notifies View only on opening', () => {
    const trigger = query('.filters-trigger');
    let opened = 0;
    fixture.componentInstance.opening.subscribe(() => opened++);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expand();
    click('[title=Creature]');
    click('[title=Green]');
    click('.filters-trigger');
    expect(opened).toBe(1);
    expect(document.activeElement).toBe(trigger);
    expect(query('.binder-panel').matches(':popover-open')).toBeFalse();
    const first = query('.filter-token');
    click('[aria-label="Remove Includes green"]');
    expect(document.activeElement).toBe(first);
  });

  for (const first of ['.done', '.clear']) {
    it('returns to Filters on desktop Shift+Tab from the first stop ' + first, () => {
      expand();
      const back = (selector: string) => {
        const button = query('header ' + selector);
        button.focus();
        return button.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Tab',
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      };
      if (first === '.clear') {
        click('[title=Creature]');
        expect(back('.done')).toBeTrue();
        expect(query('.binder-panel').matches(':popover-open')).toBeTrue();
      }
      expect(back(first)).toBeFalse();
      fixture.detectChanges();
      expect(document.activeElement).toBe(query('.filters-trigger'));
      expect(query('.binder-panel').matches(':popover-open')).toBeFalse();
    });
  }

  it('closes when Tab reaches a control outside the panel without stealing focus', () => {
    expand();
    // Not a chosen-filter chip: that row is hidden under the open panel (MtgEngine#1014).
    const next = document.body.appendChild(document.createElement('button'));
    next.focus();
    expect(document.activeElement).toBe(next);
    expect(query('.binder-panel').matches(':popover-open')).toBeFalse();
    next.remove();
  });

  it('reveals the named popover anchored below its trigger and lets focus leave', () => {
    const trigger = query('.filters-trigger');
    const rect = trigger.getBoundingClientRect();
    expand();
    const panel = query('.binder-panel');
    expect(panel.matches(':popover-open')).toBeTrue();
    expect(panel.style.getPropertyValue('--anchor')).toBe(rect.left + 'px');
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    escape.preventDefault();
    document.dispatchEvent(escape);
    expect(panel.matches(':popover-open')).toBeTrue();
    const close = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(close);
    expect(close.defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(trigger);
    expect(panel.matches(':popover-open')).toBeFalse();
    const outside = document.createElement('button');
    document.body.append(outside);
    try {
      expand();
      outside.focus();
      expect(document.activeElement).toBe(outside);
      expect(panel.matches(':popover-open')).toBeFalse();
      expand();
      outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(panel.matches(':popover-open')).toBeFalse();
      expect(document.activeElement).toBe(trigger);
    } finally {
      outside.remove();
    }
  });

  it('opens 8 px under Filters, stays there as its content grows, and follows a resize', async () => {
    // The popover grows in from scale(.98); measure the box it settles on.
    const frames = async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
    };
    const panel = () => query('.binder-panel');
    const box = () => panel().getBoundingClientRect();
    // Leave room below the trigger even in a short Karma window with a tall reporter.
    query('.filters-trigger').style.cssText = 'position: fixed; top: 16px';
    expand();
    const trigger = query('.filters-trigger').getBoundingClientRect();
    // The panel's height is set here, not left to the test window: its sections are hidden
    // and a block of known height stands in for content arriving after it opened.
    for (const section of all('.facets, .owned-filters, .phone-options'))
      section.style.display = 'none';
    const growth = document.createElement('div');
    query('.binder-panel header').after(growth);
    const grow = async (px: number) => {
      growth.style.height = px + 'px';
      await frames();
    };
    await grow(0);
    const base = box().height;
    expect(base).toBeLessThan(innerHeight - trigger.bottom - 16);
    expect(box().top).toBeCloseTo(trigger.bottom + 8, 0);

    // Taller than the room below: it keeps its place and scrolls, 8 px above the bottom.
    await grow(innerHeight);
    expect(box().top).toBeCloseTo(trigger.bottom + 8, 0);
    expect(box().bottom).toBeCloseTo(innerHeight - 8, 0);
    expect(panel().scrollHeight).toBeGreaterThan(panel().clientHeight);

    query('.filters-trigger').style.top = '48px';
    window.dispatchEvent(new Event('resize'));
    await frames();
    expect(box().top).toBeCloseTo(trigger.bottom + 40, 0);

    // Closed, it is left where it was: a resize moves nothing.
    const placed = panel().style.getPropertyValue('--top');
    click('header .done');
    query('.filters-trigger').style.top = '16px';
    window.dispatchEvent(new Event('resize'));
    expect(panel().style.getPropertyValue('--top')).toBe(placed);
  });

  it('is lifted once where there is too little room under Filters, and then stays', async () => {
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    query('.filters-trigger').style.cssText = `position: fixed; top: ${innerHeight - 100}px`;
    expand();
    await frames();
    const panel = query('.binder-panel');
    const top = panel.style.getPropertyValue('--top');
    expect(parseFloat(top)).toBeLessThan(innerHeight - 100);
    const growth = document.createElement('div');
    growth.style.height = innerHeight + 'px';
    query('.binder-panel header').after(growth);
    await frames();
    expect(panel.style.getPropertyValue('--top')).toBe(top);
    expect(panel.offsetTop + panel.offsetHeight).toBeLessThanOrEqual(innerHeight - 8);
  });
});

describe('Collection filters for a deck', () => {
  let fixture: ComponentFixture<CollectionFiltersComponent>;
  let filters: CardFilters;
  let changes: number;
  const query = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const all = (selector: string): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll(selector));
  const text = (selector: string) => query(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const local = {
    choices: {
      types: ['Creature', 'Instant'],
      tags: [],
      set: [{ code: 'mm3', name: 'MM3' }],
      uniform: ['set'],
    },
    ownership: true,
    rules: true,
  };
  const input = (key: string, value: unknown) => {
    fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CollectionFiltersComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    filters = new CardFilters();
    changes = 0;
    fixture = TestBed.createComponent(CollectionFiltersComponent);
    fixture.componentInstance.changed.subscribe(() => changes++);
    fixture.componentRef.setInput('filters', filters);
    fixture.componentRef.setInput('variant', 'deck');
    fixture.componentRef.setInput('copies', 17);
    fixture.componentRef.setInput('matchingCopies', 17);
    input('local', local);
    query('.filters-trigger').click();
    fixture.detectChanges();
  });
  // No binder is asked for its choices.
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('offers the values the page hands it, with no sort', () => {
    expect(all('[data-chips="types"] button').map((b) => b.textContent?.trim())).toEqual([
      'Creature',
      'Instant',
    ]);
    expect(query('.sort-field')).toBeNull();
    expect(text('.same')).toBe('Same on every card: MM3');
  });

  it('chooses ownership with a radio group, and a token takes it off', () => {
    const radios = () => all('.owned-choice [role="radio"]');
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    radios()[2].click();
    fixture.detectChanges();
    expect(filters.owned).toBe('missing');
    expect(radios().map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(changes).toBe(1);
    query('[aria-label="Remove Missing"]').click();
    fixture.detectChanges();
    expect(filters.owned).toBe('');
  });

  it('narrows to rule breakers with a switch, and a token takes it off', () => {
    query('.rule-switch').click();
    fixture.detectChanges();
    expect(filters.breaksRule).toBeTrue();
    expect(query('.rule-switch').getAttribute('aria-checked')).toBe('true');
    query('[aria-label="Remove Breaks a rule"]').click();
    fixture.detectChanges();
    expect(filters.breaksRule).toBeFalse();
  });

  it('drops both controls where the board cannot tell cards apart', () => {
    input('local', { ...local, ownership: false, rules: false });
    expect(query('.owned-choice')).toBeNull();
    expect(query('.rule-switch')).toBeNull();
  });

  it('says so on a board with no cards', () => {
    input('copies', 0);
    expect(fixture.nativeElement.textContent).toContain('No cards on this board yet.');
  });
});
