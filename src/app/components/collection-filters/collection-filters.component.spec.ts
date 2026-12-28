import { CardSearchBase } from '../card-search-base';
import { TestBed, ComponentFixture, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { CardFilters } from '../../models/card-filters';
import { setPointer, styledFrame } from '../../testing/styled-frame';
import { CollectionFiltersComponent } from './collection-filters.component';

describe('Collection filters in the binder', () => {
  let fixture: ComponentFixture<CollectionFiltersComponent>;
  let http: HttpTestingController;
  let filters: CardFilters;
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
    input('copies', 1);
    input('matchingCopies', 1);
    expect(count()).toBe('Showing 1 of 1 card');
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
    expect(document.activeElement).toBe(query('header button'));
    expect(query('[role=status]').textContent?.replace(/\s+/g, ' ')).toContain(
      'Showing 125 of 200 cards',
    );
    expect(all('[data-chips=types] button').map((el) => el.textContent?.trim())).toEqual([
      'Creature',
      'Enchantment',
    ]);
    input('matchingCopies', 0);
    expect(query('[role=status]').textContent?.replace(/\s+/g, ' ')).toContain(
      'Showing 0 of 200 cards',
    );
    http.expectNone(endpoint);
    click('[title=Creature]');
    click('[title=Green]');
    click('[title=Mythic]');
    click('[title="7+"]');
    expect(changed).toBe(4);
    expect(query('.badge-count').textContent).toBe('4');
    expect(all('[aria-pressed=true]').length).toBe(4);
    click('header button');
    expect(document.activeElement).toBe(query('.filters-trigger'));
    click('[aria-label="Remove Includes green"]');
    expect(filters.colors.size).toBe(0);
    expect(document.activeElement).toBe(query('[aria-label="Remove Rarity: Mythic"]'));
    expand();
    expect(query('[title=Green]').getAttribute('aria-pressed')).toBe('false');
    expect(query('[title=Creature]').getAttribute('aria-pressed')).toBe('true');
    click('.footer-actions button');
    expect(query('.filter-tokens')).toBeNull();
    expect(query('.badge-count')).toBeNull();
    expect(all('[aria-pressed=true]').length).toBe(0);
    expect((query('.footer-actions button') as HTMLButtonElement).disabled).toBeTrue();
    expect(document.activeElement).toBe(query('header button'));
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
    expect(chips.map((chip) => chip.textContent?.trim())).toEqual(['Instant']);
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
    expect(query('.binder-panel small').textContent).toBe(
      'Other types and tag suggestions need a connection.',
    );
    chips[0].click();
    fixture.detectChanges();
    expect(filters.types.size).toBe(0);
    expect(all('[data-chips=types] button').length).toBe(0);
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
    const list = fixture.componentInstance.typeChips();
    expect(fixture.componentInstance.typeChips()).toBe(list);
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
    input('offline', false);
    expand();
    input('binderId', 'another');
    expect(query('.filters-trigger').getAttribute('aria-expanded')).toBe('false');
    expect(all('datalist option').length).toBe(0);
    click('.filters-trigger');
    const last = http.expectOne('/api/collections/another/filter-choices');
    fixture.destroy();
    expect(last.cancelled).toBeTrue();
  });

  it('applies exact tags immediately and keeps suggestions separate from the query', fakeAsync(() => {
    expand();
    const tag = query('input') as HTMLInputElement;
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
    expect(all('datalist option').map((el) => el.getAttribute('value'))).toEqual([
      'Trade',
      'Trading',
    ]);
    expect(filters.tag).toBe('Trad');
    click('.footer-actions button');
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
    click('.duplicates [role=switch]');
    click('header button');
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
  it('filters by every finish and condition from the same select menu as Set and Language', () => {
    expand();
    let changes = 0;
    fixture.componentInstance.changed.subscribe(() => changes++);
    const trigger = (name: string) => query(`app-select-menu button[aria-label^="${name}: "]`);
    const choose = (name: string, label: string) => {
      trigger(name).click();
      fixture.detectChanges();
      const option = all('.binder-panel [role="option"]').find(
        (o) => o.textContent?.trim() === label,
      );
      option!.click();
      fixture.detectChanges();
    };
    for (const [name, key, rows] of [
      [
        'Finish',
        'finish',
        [
          ['All finishes', ''],
          ['Regular', 'nonfoil'],
          ['Foil', 'foil'],
          ['Etched', 'etched'],
        ],
      ],
      [
        'Condition',
        'condition',
        [
          ['All conditions', ''],
          ['NM', 'NM'],
          ['LP', 'LP'],
          ['MP', 'MP'],
          ['HP', 'HP'],
          ['DMG', 'DMG'],
        ],
      ],
    ] as const) {
      trigger(name).click();
      fixture.detectChanges();
      expect(all('.binder-panel [role="option"]').map((o) => o.textContent?.trim())).toEqual(
        rows.map(([label]) => label),
      );
      trigger(name).click();
      fixture.detectChanges();
      for (const [label, value] of rows.slice(1)) {
        const before = changes;
        choose(name, label);
        expect(filters[key]).toBe(value);
        expect(changes).toBe(before + 1);
        expect(trigger(name).textContent).toContain(label);
        expect(all('.filter-token').map((t) => t.getAttribute('aria-label'))).toContain(
          `Remove ${name}: ${label[0].toUpperCase()}${label.slice(1)}`,
        );
      }
      choose(name, rows[0][0]);
      expect(filters[key]).toBe('');
    }
    expect(query('.owned-filters select')).toBeNull();
  });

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

  it('closes when Tab reaches a chip outside the panel without stealing focus', () => {
    expand();
    click('[title=Green]');
    const token = query('.filter-token');
    token.focus();
    expect(document.activeElement).toBe(token);
    expect(query('.binder-panel').matches(':popover-open')).toBeFalse();
  });

  it('reveals the named popover anchored below its trigger and lets focus leave', () => {
    const trigger = query('.filters-trigger');
    const rect = trigger.getBoundingClientRect();
    expand();
    const panel = query('.binder-panel');
    expect(panel.matches(':popover-open')).toBeTrue();
    expect(panel.style.getPropertyValue('--anchor')).toBe(window.innerWidth - rect.right + 'px');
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

  it('opens 8 px under Filters, and lifts only as far as keeps the whole panel on screen', async () => {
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

    // Too tall for the room under Filters but not for the screen: slides up, no inner scroll.
    await grow(innerHeight - 26 - base);
    expect(box().bottom).toBeCloseTo(innerHeight - 8, 0);
    expect(box().top).toBeLessThan(trigger.bottom);
    expect(panel().scrollHeight).toBe(panel().clientHeight);

    // Taller than the screen: 8 px from both edges, and only then does it scroll.
    await grow(innerHeight);
    expect(box().top).toBeCloseTo(8, 0);
    expect(box().bottom).toBeCloseTo(innerHeight - 8, 0);
    expect(panel().scrollHeight).toBeGreaterThan(panel().clientHeight);

    // Closed, it is left where it was: nothing keeps measuring a hidden panel.
    const placed = panel().style.getPropertyValue('--top');
    click('header button');
    await frames();
    expect(panel().style.getPropertyValue('--top')).toBe(placed);

    // Nor once the page that held it is gone with the panel still open.
    expand();
    await frames();
    const open = panel();
    const left = open.style.getPropertyValue('--top');
    expect(left).toBe(placed);
    fixture.destroy();
    await frames();
    expect(open.style.getPropertyValue('--top')).toBe(left);
  });
});
