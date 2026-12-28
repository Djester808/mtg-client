import { ChangeDetectorRef, ElementRef, NgZone, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import {
  barPins,
  CardGridFiltersComponent,
  gridMenuPlacement,
} from './card-grid-filters.component';
import { CardFilters } from '../../models/card-filters';
import { BreakpointsService } from '../../shared/breakpoints.service';
import { checkedAt, radioGroup, radios, radioStates } from '../../testing/radio-group';
import { SelectMenuComponent } from '../select-menu/select-menu.component';

/**
 * No TestBed: the bar's job is to mutate the caller's CardFilters and say so, which is
 * plain object behaviour. The layout it renders is verified in the browser.
 */
function make(isPhone = false) {
  const marks = { count: 0 };
  const cdr = { markForCheck: () => marks.count++ } as unknown as ChangeDetectorRef;
  const el = document.createElement('div');
  // Runs callbacks straight through: nothing here goes near the resize observer.
  const zone = {
    run: <T>(fn: () => T) => fn(),
    runOutsideAngular: <T>(fn: () => T) => fn(),
  } as unknown as NgZone;
  // Driven, not read from the Karma window: which chips the bar offers depends on it, and
  // a test that only passes at the runner's happens-to-be width tests nothing.
  const breakpoints = { isPhone: () => isPhone } as unknown as BreakpointsService;
  const c = new CardGridFiltersComponent(cdr, new ElementRef(el), zone, breakpoints);
  c.filters = new CardFilters();
  const changes: number[] = [];
  c.filtersChange.subscribe(() => changes.push(1));
  return { c, marks, changes, el };
}

/** The chip labels the bar is currently offering for card type. */
function typeLabels(c: CardGridFiltersComponent): string[] {
  return c.typeChips.map((chip) => chip.label ?? chip.code);
}

describe('CardGridFiltersComponent type chips', () => {
  it('offers the seven playable types by default — a deck cannot hold the others', () => {
    const { c } = make();
    expect(typeLabels(c)).not.toContain('Token');
    expect(typeLabels(c)).not.toContain('Other');
    expect(typeLabels(c).length).toBe(7);
  });

  it('offers Token and Other to a grid of what you own', () => {
    // Tokens and art-series cards are real printings with real prices; a collection
    // holding one could not filter to it while the list stopped at Planeswalker.
    const { c } = make();
    c.ownableTypes = true;
    expect(typeLabels(c)).toContain('Token');
    expect(typeLabels(c)).toContain('Other');
  });

  it('offers them on a phone regardless, where the search panel sits one tap away', () => {
    const { c } = make(true);
    expect(typeLabels(c)).toContain('Token');
    expect(typeLabels(c)).toContain('Other');
  });

  it('narrows chips to what the page holds on a wide screen', () => {
    const { c } = make();
    c.available = {
      colors: new Set(),
      types: new Set(['Creature']),
      rarities: new Set(),
      cmc: new Set(),
    };
    expect(typeLabels(c)).toEqual(['Creature']);
  });

  it('never narrows on a phone — the two blocks there have to match', () => {
    const { c } = make(true);
    c.available = {
      colors: new Set(),
      types: new Set(['Creature']),
      rarities: new Set(),
      cmc: new Set(),
    };
    expect(typeLabels(c).length).toBe(9);
  });
});

describe('CardGridFiltersComponent', () => {
  it('mutates the filters it was given rather than a copy of them', () => {
    const { c } = make();
    const given = c.filters;
    c.onToggleColor('G');
    c.onQuery('bolt');
    expect(given.colors.has('G')).toBeTrue();
    expect(given.query).toBe('bolt');
  });

  it('marks for check and announces every mutation — the page is OnPush', () => {
    const { c, marks, changes } = make();
    c.onToggleType('Creature');
    c.onToggleRarity('rare');
    c.onToggleCmc('3');
    c.onSort('cmc');
    c.onSortDir();
    c.onSet('dbl');
    c.onClear();
    expect(changes.length).toBe(7);
    expect(marks.count).toBe(7);
  });

  it('toggles rarity, which the grid filters on like any other facet', () => {
    const { c } = make();
    c.onToggleRarity('mythic');
    expect(c.filters.rarities.has('mythic')).toBeTrue();
    c.onToggleRarity('mythic');
    expect(c.filters.rarities.size).toBe(0);
  });

  it('reads the all-sets sentinel as "no set filter"', () => {
    const { c } = make();
    c.onSet('dbl');
    expect(c.filters.set).toBe('dbl');
    c.onSet('__all');
    expect(c.filters.set).toBeNull();
  });

  it('wraps single-select facets as one-entry sets for the chip rows', () => {
    const { c } = make();
    c.onToggleCmc('3');
    expect([...c.activeCmc]).toEqual(['3']);
    expect([...c.activeSort]).toEqual(['name']);
    expect([...c.filters.activeAsSet(null)]).toEqual([]);
  });

  it('flips the direction chip with the sort direction', () => {
    const { c } = make();
    expect(c.sortDirChips[0].label).toBe('▲');
    c.onSortDir();
    expect(c.sortDirChips[0].label).toBe('▼');
  });

  it('picking a suggestion sets the query, closes the menu and reports the name', () => {
    const { c } = make();
    const picked: string[] = [];
    c.suggestionPicked.subscribe((n) => picked.push(n));
    c.suggOpen = true;
    c.pick('Llanowar Elves');
    expect(c.filters.query).toBe('Llanowar Elves');
    expect(c.suggOpen).toBeFalse();
    expect(picked).toEqual(['Llanowar Elves']);
  });

  it('Enter takes the top suggestion, but only with a query and an open menu', () => {
    const { c } = make();
    c.suggestions = ['Ancestral Recall'];

    c.suggOpen = false;
    c.filters.query = 'anc';
    c.pickFirst();
    expect(c.filters.query).toBe('anc');

    c.suggOpen = true;
    c.filters.query = '   ';
    c.pickFirst();
    expect(c.filters.query).toBe('   ');

    c.filters.query = 'anc';
    c.pickFirst();
    expect(c.filters.query).toBe('Ancestral Recall');
  });

  it('typing reopens the suggestion menu', () => {
    const { c } = make();
    c.suggOpen = false;
    c.onQuery('bo');
    expect(c.suggOpen).toBeTrue();
  });

  // The controls menu — the layout CSS only shows it on a narrow bar, but its open state
  // and dismissal are this component's.

  it('closes the controls menu on a click outside it, but not on one inside', () => {
    const { c, el } = make();
    const inside = document.createElement('button');
    el.appendChild(inside);

    c.menuOpen = true;
    c.onDocClick({ target: inside } as unknown as MouseEvent);
    expect(c.menuOpen).toBeTrue();

    c.onDocClick({ target: document.createElement('div') } as unknown as MouseEvent);
    expect(c.menuOpen).toBeFalse();
  });

  it('closes the controls menu on Escape', () => {
    const { c } = make();
    c.menuOpen = true;
    c.onEscape(new KeyboardEvent('keydown'));
    expect(c.menuOpen).toBeFalse();
  });

  it('leaves Escape to a nested picker whichever document listener runs first', () => {
    const { c, marks } = make();
    const escape = new KeyboardEvent('keydown', { cancelable: true });
    c.onEscape(escape);
    expect(marks.count).toBe(0);
    c.menuOpen = true;
    const open = spyOn(SelectMenuComponent, 'isAnyOpen').and.returnValue(true);
    c.onEscape(escape);
    expect(c.menuOpen).toBeTrue();
    open.and.returnValue(false);
    escape.preventDefault();
    c.onEscape(escape);
    expect(c.menuOpen).toBeTrue();
  });

  it('clearing resets every facet, the query included', () => {
    const { c } = make();
    c.onQuery('bolt');
    c.onToggleColor('R');
    c.onToggleType('Instant');
    c.onToggleRarity('rare');
    c.onToggleCmc('1');
    c.onSet('lea');
    expect(c.filters.hasAny).toBeTrue();

    c.onClear();
    expect(c.filters.hasAny).toBeFalse();
    expect(c.filters.query).toBe('');
    expect(c.filters.rarities.size).toBe(0);
  });
});

describe('Grid color matching', () => {
  function render(ownableTypes = false) {
    TestBed.configureTestingModule({
      imports: [CardGridFiltersComponent, HttpClientTestingModule],
    });
    const fixture = TestBed.createComponent(CardGridFiltersComponent);
    const filters = new CardFilters();
    filters.toggleColor('G');
    filters.colorMode = 'only';
    fixture.componentRef.setInput('filters', filters);
    fixture.componentRef.setInput('facets', true);
    fixture.componentRef.setInput('ownableTypes', ownableTypes);
    const bar = fixture.componentInstance;
    const modes: string[] = [];
    bar.filtersChange.subscribe(() => modes.push(filters.colorMode));
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    return { fixture, root, bar, modes };
  }

  it('only treats the open shared disclosure as a dialog on a phone or short landscape', () => {
    const { fixture, root, bar } = render();
    const screen = TestBed.inject(BreakpointsService);
    const phone = signal(true);
    const short = signal(false);
    const narrow = signal(true);
    spyOn(screen, 'isPhone').and.callFake(phone);
    spyOn(screen, 'isShortLandscape').and.callFake(short);
    spyOn(screen, 'isNavCollapsed').and.callFake(narrow);
    const trigger = root.querySelector<HTMLButtonElement>('.cgf-menu-btn')!;
    const toggle = root.querySelector<HTMLButtonElement>('.fx-toggle')!;
    const panel = root.querySelector<HTMLElement>('.cgf-clusters')!;
    function check(modal: boolean) {
      fixture.detectChanges();
      expect(panel.getAttribute('role')).toBe(modal ? 'dialog' : null);
      expect(panel.getAttribute('aria-modal')).toBe(modal ? 'true' : null);
      expect(panel.getAttribute('aria-label')).toBe(modal ? 'Deck filters' : null);
    }
    trigger.click();
    toggle.click();
    check(false);
    fixture.componentRef.setInput('sharedDeck', true);
    check(true);
    phone.set(false);
    check(false);
    short.set(true);
    check(true);
    narrow.set(false);
    check(false);
    narrow.set(true);
    toggle.click();
    check(false);
    toggle.click();
    check(true);
    bar.onEscape(new KeyboardEvent('keydown'));
    check(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes expanded shared deck filters and returns focus without scrolling', () => {
    const { fixture, root } = render();
    expect(root.querySelector('.cgf-close')).toBeNull();
    root.style.width = '360px';
    fixture.componentRef.setInput('sharedDeck', true);
    fixture.detectChanges();
    const trigger = root.querySelector<HTMLButtonElement>('.cgf-menu-btn')!;
    trigger.click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.fx-toggle')!.click();
    fixture.detectChanges();
    const close = root.querySelector<HTMLButtonElement>('[aria-label="Close filters"]')!;
    expect(close).withContext('expanded panel has a close button').not.toBeNull();
    root.classList.add('cgf-overlay');
    const focus = spyOn(trigger, 'focus').and.callThrough();
    close.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(root.classList).not.toContain('cgf-overlay');
    expect(focus).toHaveBeenCalledOnceWith({ preventScroll: true });
    expect(document.activeElement).toBe(trigger);
  });

  it('switches the deck from Only to Includes, notifies the host and focuses search', () => {
    const { bar, root, modes } = render();
    bar.includeColors();
    expect(modes).toEqual(['includes']);
    expect(document.activeElement).toBe(root.querySelector('input.filter-input'));
  });

  it('updates the binder token, notifies the host and focuses the Filters button', () => {
    const { fixture, bar, root, modes } = render(true);
    const token = () => root.querySelector('.filter-token')!.textContent?.trim();
    expect(token()).toBe('Only green');
    bar.includeColors();
    fixture.detectChanges();
    expect(modes).toEqual(['includes']);
    expect(token()).toBe('Includes green');
    expect(document.activeElement).toBe(root.querySelector('button.filters-trigger'));
  });

  it('shows the switch only when enabled and reports Exactly to the host', () => {
    const { fixture, root, modes } = render();
    root.querySelector<HTMLButtonElement>('.cgf-menu-btn')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[aria-label="Color matching"]')).toBeNull();
    fixture.componentRef.setInput('showColorMode', true);
    fixture.detectChanges();
    const group = radioGroup(root, 'Color matching');
    expect(radioStates(group)).toEqual(checkedAt(1, 3));
    const exactly = radios(group).find((r) => r.textContent?.trim() === 'Exactly')!;
    exactly.click();
    fixture.detectChanges();
    expect(modes).toEqual(['exactly']);
    expect(radioStates(group)).toEqual(checkedAt(2, 3));
    expect(root.textContent).toContain('All your colors, no others.');
  });
});

describe('Grid controls viewport placement', () => {
  it('uses the space below when there is room for controls', () => {
    expect(gridMenuPlacement({ top: 100, bottom: 160 }, 800, 52)).toEqual({
      up: false,
      height: 624,
    });
  });
  it('opens upward when controls would otherwise run below the screen', () => {
    expect(gridMenuPlacement({ top: 550, bottom: 610 }, 667, 52)).toEqual({
      up: true,
      height: 482,
    });
  });
  it('remeasures an open menu and leaves closed geometry alone', () => {
    const { c, el } = make();
    const box = spyOn(el, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 0, 100, 40));
    c.placeMenu();
    expect(box).not.toHaveBeenCalled();
    expect(el.style.getPropertyValue('--cgf-menu-room')).toBe('');
    c.menuOpen = true;
    c.placeMenu();
    expect(c.menuOpensUp).toBeFalse();
    expect(el.style.getPropertyValue('--cgf-menu-room')).toBe(window.innerHeight - 56 + 'px');
    box.and.returnValue(new DOMRect(0, window.innerHeight - 60, 100, 40));
    c.placeMenu();
    expect(c.menuOpensUp).toBeTrue();
    expect(el.style.getPropertyValue('--cgf-menu-room')).toBe(window.innerHeight - 128 + 'px');
  });
  it('opens, marks the OnPush view, and closes through the same control', () => {
    const { c, marks, el } = make();
    const event = new MouseEvent('click');
    spyOn(event, 'stopPropagation');
    c.toggleMenu(event);
    expect(c.menuOpen).toBeTrue();
    expect(el.style.getPropertyValue('--cgf-menu-room')).toMatch(/px$/);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(marks.count).toBe(1);
    c.toggleMenu(event);
    expect(c.menuOpen).toBeFalse();
  });
});

describe('Deck controls on a scrolling board', () => {
  let board: HTMLDivElement;
  afterEach(() => board.remove());

  function open(position = 'fixed') {
    TestBed.configureTestingModule({
      imports: [CardGridFiltersComponent, HttpClientTestingModule],
    });
    const fixture = TestBed.createComponent(CardGridFiltersComponent);
    fixture.componentRef.setInput('filters', new CardFilters());
    fixture.detectChanges();
    const bar: HTMLElement = fixture.nativeElement;
    board = document.createElement('div');
    board.className = 'groups-area';
    document.body.append(board);
    board.append(bar);
    const panel = bar.querySelector<HTMLElement>('.cgf-clusters')!;
    panel.style.position = position;
    spyOn(board, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 100, 375, 300));
    const button = bar.querySelector<HTMLButtonElement>('.cgf-menu-btn')!;
    const box = spyOn(button, 'getBoundingClientRect').and.returnValue(
      new DOMRect(16, 180, 44, 44),
    );
    const scrollTo = (top: number) => {
      box.and.returnValue(new DOMRect(16, top, 44, 44));
      board.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };
    button.click();
    fixture.detectChanges();
    return { fixture, bar, board, button, panel, box, scrollTo };
  }

  it('keeps an absolute panel open on the same side when its button scrolls off the board', () => {
    const { button, panel, box, scrollTo } = open('absolute');
    expect(getComputedStyle(panel).position).toBe('absolute');
    expect(panel.classList).not.toContain('opens-up');
    box.calls.reset();
    scrollTo(130);
    scrollTo(56);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel.classList).toContain('is-open');
    expect(panel.classList).not.toContain('opens-up');
    expect(box).not.toHaveBeenCalled();
  });

  it('measures both edges from the button on open and after the board scrolls', () => {
    const { bar, scrollTo } = open();
    expect(bar.style.getPropertyValue('--cgf-menu-top')).toBe('232px');
    expect(bar.style.getPropertyValue('--cgf-menu-bottom')).toBe(window.innerHeight - 172 + 'px');
    scrollTo(130);
    expect(bar.style.getPropertyValue('--cgf-menu-top')).toBe('182px');
    expect(bar.style.getPropertyValue('--cgf-menu-bottom')).toBe(window.innerHeight - 122 + 'px');
  });

  for (const [edge, visible, gone] of [
    ['top', 57, 56],
    ['bottom', 399, 400],
  ] as const) {
    it('closes only when the last pixel leaves the ' + edge + ' of the board', () => {
      const { button, scrollTo } = open();
      scrollTo(visible);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      scrollTo(gone);
      expect(button.getAttribute('aria-expanded')).toBe('false');
    });
  }

  it('remeasures for board scrolls only, ignoring scrolls inside the panel', () => {
    const { bar, box, scrollTo } = open();
    box.calls.reset();
    bar.querySelector('.cgf-clusters')!.dispatchEvent(new Event('scroll', { bubbles: true }));
    expect(box).not.toHaveBeenCalled();
    scrollTo(150);
    expect(box).toHaveBeenCalledTimes(1);
  });

  for (const end of ['close', 'destroy']) {
    it('removes the board scroll listener on ' + end, () => {
      const { board, button, fixture, box } = open();
      const remove = spyOn(board, 'removeEventListener').and.callThrough();
      if (end === 'close') button.click();
      else fixture.destroy();
      expect(remove).toHaveBeenCalledWith('scroll', jasmine.any(Function));
      box.calls.reset();
      board.dispatchEvent(new Event('scroll'));
      expect(box).not.toHaveBeenCalled();
    });
  }
});

describe('Grid menu room above the controls', () => {
  // The controls sit 60px off the bottom of the window, so the menu has to open upward and
  // its room is whatever lies between the controls and the top boundary.
  function openNearBottom(parentTop?: number) {
    const { c, el } = make();
    const top = window.innerHeight - 60;
    el.style.cssText = `position: fixed; top: ${top}px; left: 0; width: 100px; height: 40px`;
    let holder: HTMLElement = el;
    if (parentTop !== undefined) {
      holder = document.createElement('div');
      holder.className = 'grid-area';
      holder.style.cssText = `position: fixed; top: ${parentTop}px; left: 0; width: 100px`;
      holder.appendChild(el);
    }
    document.body.appendChild(holder);
    try {
      c.toggleMenu(new MouseEvent('click'));
      return { up: c.menuOpensUp, room: el.style.getPropertyValue('--cgf-menu-room'), top };
    } finally {
      holder.remove();
    }
  }

  afterEach(() => document.documentElement.style.removeProperty('--safe-top'));

  it('stops at the bottom of the bar', () => {
    const { up, room, top } = openNearBottom();
    expect(up).toBeTrue();
    expect(room).toBe(`${top - 52 - 16}px`);
  });

  it('stops lower on a notched phone, where the bar is taller by the inset', () => {
    document.documentElement.style.setProperty('--safe-top', '47px');
    const { room, top } = openNearBottom();
    expect(room).toBe(`${top - 99 - 16}px`);
  });

  it('stops at the grid area when that starts below the bar', () => {
    const { room, top } = openNearBottom(200);
    expect(room).toBe(`${top - 200 - 16}px`);
  });
});

describe('Grid menu clipping boundary', () => {
  it('uses the viewport when neither side fits the menu', () => {
    const expected = { up: true, height: 522, overlay: true };
    expect(gridMenuPlacement({ top: 590, bottom: 648 }, 667, 562, 52)).toEqual(expected);
  });
  it('leaves the grid only while the better side is under 160px', () => {
    // 160px below the controls is enough; 159px is not.
    expect(gridMenuPlacement({ top: 430, bottom: 491 }, 667, 400, 52)).toEqual({
      up: false,
      height: 160,
    });
    expect(gridMenuPlacement({ top: 430, bottom: 492 }, 667, 400, 52)).toEqual({
      up: true,
      height: 362,
      overlay: true,
    });
  });
  it('leaves the grid only when the screen above holds more than either side', () => {
    // More than above (0px) but less than below (150px).
    expect(gridMenuPlacement({ top: 100, bottom: 501 }, 667, 90, 52)).toEqual({
      up: false,
      height: 150,
    });
    // Exactly what the grid already offers above.
    expect(gridMenuPlacement({ top: 202, bottom: 600 }, 667, 52, 52)).toEqual({
      up: true,
      height: 134,
    });
  });
  it('pins a lifted deck menu above its button, and unpins it when the grid has room', () => {
    const { c, el } = make();
    const grid = document.createElement('div');
    grid.className = 'groups-area';
    grid.appendChild(el);
    document.body.appendChild(grid);
    const top = window.innerHeight - 60;
    const gridBox = spyOn(grid, 'getBoundingClientRect').and.returnValue(
      new DOMRect(0, top - 20, 100, 80),
    );
    spyOn(el, 'getBoundingClientRect').and.returnValue(new DOMRect(0, top, 100, 58));
    try {
      c.menuOpen = true;
      c.placeMenu();
      expect(el.classList).toContain('cgf-overlay');
      expect(el.style.getPropertyValue('--cgf-overlay-bottom')).toBe('68px');
      gridBox.and.returnValue(new DOMRect(0, 0, 100, 80));
      c.placeMenu();
      expect(el.classList).not.toContain('cgf-overlay');
      expect(el.style.getPropertyValue('--cgf-overlay-bottom')).toBe('');
    } finally {
      grid.remove();
    }
  });
  it('keeps the menu below the bar when the page header occupies the space above', () => {
    expect(gridMenuPlacement({ top: 470, bottom: 530 }, 667, 354)).toEqual({
      up: false,
      height: 121,
    });
  });
});

// MtgEngine#705: the bar pins only while it takes at most 40% of the screen's height.
describe('Whether the bar pins', () => {
  it('pins a bar of exactly its share and drops one a pixel over', () => {
    expect(barPins(200, 500)).toBeTrue();
    expect(barPins(201, 500)).toBeFalse();
    expect(barPins(266, 667)).toBeTrue();
    expect(barPins(267, 667)).toBeFalse();
  });
});

describe('The bar watching its own height and the screen', () => {
  const root = document.documentElement;
  let bar: ReturnType<typeof make>;

  /** A ResizeObserver reports between layout and paint: two frames are past it. */
  const frames = () =>
    new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  async function mount(width: number, height: number) {
    bar = make();
    bar.el.style.cssText = `display: block; width: ${width}px; height: ${height}px`;
    document.body.appendChild(bar.el);
    bar.c.ngAfterViewInit();
    await frames();
  }

  beforeEach(() => {
    root.style.width = '1000px';
    root.style.height = '1000px';
  });
  afterEach(() => {
    bar.c.ngOnDestroy();
    bar.el.remove();
    root.style.removeProperty('width');
    root.style.removeProperty('height');
  });

  it('stops pinning when the bar grows past its share of the screen, and pins again when it shrinks', async () => {
    await mount(600, 400);
    expect(bar.el.classList).not.toContain('cgf-unpinned');
    bar.el.style.height = '401px';
    await frames();
    expect(bar.el.classList).toContain('cgf-unpinned');
    bar.el.style.height = '400px';
    await frames();
    expect(bar.el.classList).not.toContain('cgf-unpinned');
  });

  it('decides again when the screen changes height under a bar that has not', async () => {
    await mount(600, 500);
    expect(bar.el.classList).toContain('cgf-unpinned');
    root.style.height = '1250px';
    await frames();
    expect(bar.el.classList).not.toContain('cgf-unpinned');
  });

  it('repositions the open menu up to the last pixel before inline controls', async () => {
    await mount(600, 100);
    const box = spyOn(bar.el, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 0, 600, 100));
    bar.c.toggleMenu(new MouseEvent('click'));
    expect(bar.c.menuOpensUp).toBeFalse();
    box.and.returnValue(new DOMRect(0, window.innerHeight - 100, 1439, 100));
    bar.el.style.width = '1439px';
    await frames();
    expect(bar.c.menuOpen).toBeTrue();
    expect(bar.c.menuOpensUp).toBeTrue();
  });

  it('releases the lifted menu on toggle, Escape and outside click', async () => {
    await mount(600, 100);
    for (const close of [
      () => bar.c.toggleMenu(new MouseEvent('click')),
      () => bar.c.onEscape(new Event('keydown')),
      () => bar.c.onDocClick(new MouseEvent('click')),
    ]) {
      bar.c.menuOpen = true;
      bar.el.classList.add('cgf-overlay');
      bar.el.style.setProperty('--cgf-overlay-bottom', '68px');
      close();
      expect(bar.c.menuOpen).toBeFalse();
      expect(bar.el.classList).not.toContain('cgf-overlay');
      expect(bar.el.style.getPropertyValue('--cgf-overlay-bottom')).toBe('');
    }
  });
  it('closes an open controls menu once the bar is wide enough to lay the controls out', async () => {
    await mount(600, 100);
    bar.c.toggleMenu(new MouseEvent('click'));
    bar.el.classList.add('cgf-overlay');
    bar.el.style.width = '1440px';
    await frames();
    expect(bar.c.menuOpen).toBeFalse();
    expect(bar.el.classList).not.toContain('cgf-overlay');
  });

  it('keeps the menu open when only the screen grows wide, not the bar', async () => {
    await mount(600, 100);
    bar.c.toggleMenu(new MouseEvent('click'));
    root.style.width = '2000px';
    await frames();
    expect(bar.c.menuOpen).toBeTrue();
  });
});
