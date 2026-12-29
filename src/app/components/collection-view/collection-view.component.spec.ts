import { TestBed, ComponentFixture } from '@angular/core/testing';
import { checkedAt, pressKey, radioGroup, radioStates, radios } from '../../testing/radio-group';
import { CollectionViewComponent } from './collection-view.component';

describe('Collection View controls', () => {
  let fixture: ComponentFixture<CollectionViewComponent>;
  const el = <T extends HTMLElement = HTMLElement>(s: string): T =>
    fixture.nativeElement.querySelector(s);
  const update = (changes: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(changes)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const trigger = () => el('.view-trigger');
  const panel = () => el('.view-panel');
  const click = (s: string) => {
    el(s).click();
    fixture.detectChanges();
  };
  const summary = () => trigger().textContent!.trim();
  let emitted: { sort: string[]; build: number; zoom: number[] };
  beforeEach(() => {
    fixture = TestBed.createComponent(CollectionViewComponent);
    const view = fixture.componentInstance;
    emitted = { sort: [], build: 0, zoom: [] };
    view.sortChange.subscribe((s) => emitted.sort.push(s));
    view.build.subscribe(() => emitted.build++);
    view.zoomChange.subscribe((z) => emitted.zoom.push(z));
    update({
      layout: 'visual',
      group: 'none',
      sort: 'name',
      direction: 'asc',
      density: 'half',
      text: false,
      zoom: 1,
      merged: false,
    });
  });

  const options = () =>
    Array.from(
      fixture.nativeElement.querySelectorAll('[role=option]') as NodeListOf<HTMLElement>,
      (o) => o.textContent!.trim(),
    );

  // A tap on a phone sheet's backdrop moves focus to the page before the tap lands.
  it('stays open when focus leaves while one of its lists is open', () => {
    click('.view-trigger');
    click('.sort-line .asm-btn');
    document.body.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(panel().matches(':popover-open')).toBeTrue();
  });

  it('keeps every binder sort reachable and the last choice when grouping changes', () => {
    const sortButton = () => el<HTMLButtonElement>('.sort-line .asm-btn');
    const sort = {
      get value() {
        return sortButton().textContent!.trim();
      },
      get disabled() {
        return sortButton().disabled;
      },
    };
    const direction = el<HTMLButtonElement>('.direction');
    click('.view-trigger');
    click('.sort-line .asm-btn');
    expect(options()).toEqual(['Name', 'CMC', 'Set', 'Rarity', 'Price', 'Quantity', 'Added']);
    (fixture.nativeElement.querySelectorAll('[role=option]')[6] as HTMLElement).click();
    expect(emitted.sort).toEqual(['added']);
    click('.view-trigger');
    expect(summary()).toBe('Grid · Name ↑');
    update({ layout: 'list', sort: 'added', direction: 'desc' });
    expect(summary()).toBe('List · Added ↓');
    // A narrow bar hides this word and keeps the layout icon (MtgEngine#406).
    expect(el('.view-trigger .layout-word').textContent).toBe('List · ');
    expect(trigger().getAttribute('aria-label')).toBe('View: List · Added ↓');
    // A saved location grouping is still named while the picker does not offer it.
    update({ group: 'location' });
    expect(summary()).toBe('List · by Location');
    update({ group: 'none' });
    expect(sort.value).toBe('Added');
    expect(el('.direction i').classList.contains('down')).toBeTrue();
    const labels = [
      'CMC',
      'Type',
      'Creature / Non-Creature',
      'Name',
      'Subtype',
      'Color',
      'Color Identity',
      'Rarity',
      'Artist',
      'Set',
      'Price',
      'Month added',
    ];
    click('.view-trigger');
    click('.asm-btn');
    const choices = Array.from(
      fixture.nativeElement.querySelectorAll('[role=option]') as NodeListOf<HTMLElement>,
    );
    expect(choices.map((c) => c.textContent!.trim())).toEqual(['No grouping', ...labels]);
    choices[7].click();
    update({ group: 'color-identity' });
    expect(summary()).toBe('List · by Color Identity');
    expect(sort.disabled).toBeTrue();
    expect(direction.disabled).toBeTrue();
    expect(direction.getAttribute('aria-disabled')).toBe('true');
    expect(direction.title).toBe('Groups set their own order');
    update({ group: 'none' });
    expect(sort.disabled).toBeFalse();
    expect(direction.disabled).toBeFalse();
    expect(direction.title).toBe('Reverse the sort');
    expect(summary()).toBe('List · Added ↓');
  });

  it('keeps all visual density choices distinct from list and text', () => {
    const show = () => el('[aria-label="Show"]');
    const index = () => show().style.getPropertyValue('--seg-index');
    expect(index()).toBe('1');
    update({ density: 'full' });
    expect(index()).toBe('0');
    update({ density: 'name' });
    expect(index()).toBe('2');
    update({ text: true });
    expect(index()).toBe('3');
    update({ layout: 'list' });
    expect(index()).toBe('1');
    expect(show().querySelectorAll('button').length).toBe(2);
    update({ text: false });
    expect(index()).toBe('0');
  });

  // MtgEngine#588: Layout and Show are radio groups: the checked option is the one Tab stop,
  // and the arrows choose, wrapping.
  describe('Layout and Show', () => {
    const layout = () => radioGroup(fixture.nativeElement, 'Layout');
    const show = () => radioGroup(fixture.nativeElement, 'Show');
    let picked: unknown[];

    beforeEach(() => {
      picked = [];
      const view = fixture.componentInstance;
      view.layoutChange.subscribe((v) => picked.push(v));
      view.densityChange.subscribe((v) => picked.push(v));
      view.textChange.subscribe((v) => picked.push(v));
      click('.view-trigger');
    });

    afterEach(() => click('.view-trigger'));

    it('checks the layout on show, and only it is a Tab stop', () => {
      expect(radioStates(layout())).toEqual(checkedAt(1, 2));
      update({ layout: 'list' });
      expect(radioStates(layout())).toEqual(checkedAt(0, 2));
    });

    it('checks the Show choice on show, densities in a grid and Thumbnail in a list', () => {
      expect(radioStates(show())).toEqual(checkedAt(1, 4));
      update({ text: true });
      expect(radioStates(show())).toEqual(checkedAt(3, 4));
      update({ layout: 'list', text: false });
      expect(radioStates(show())).toEqual(checkedAt(0, 2));
      update({ text: true });
      expect(radioStates(show())).toEqual(checkedAt(1, 2));
    });

    it('chooses a layout and a Show option with the arrow keys, wrapping', () => {
      radios(layout())[1].focus();
      pressKey('ArrowRight');
      expect(document.activeElement).toBe(radios(layout())[0]);
      radios(show())[0].focus();
      pressKey('ArrowUp');
      expect(document.activeElement).toBe(radios(show())[3]);
      pressKey('ArrowLeft');
      expect(picked).toEqual(['list', true, 'name']);
    });
  });

  it('anchors to its trigger, toggles closed, and redirects focus only for dismissal', () => {
    const rect = trigger().getBoundingClientRect();
    const focusTrigger = spyOn(trigger(), 'focus').and.callThrough();
    const grid = radios(radioGroup(fixture.nativeElement, 'Layout'))[1];
    const focusGrid = spyOn(grid, 'focus').and.callThrough();
    click('.view-trigger');
    expect(focusGrid).toHaveBeenCalledWith({ preventScroll: true });
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(panel().matches(':popover-open')).toBeTrue();
    expect(panel().style.getPropertyValue('--anchor')).toBe(window.innerWidth - rect.right + 'px');
    // Focus enters on the checked layout, the group's one Tab stop.
    expect(document.activeElement!.textContent?.trim()).toBe('Grid');
    click('.view-trigger');
    update({ layout: 'list' });
    click('.view-trigger');
    expect(document.activeElement!.textContent?.trim()).toBe('List');
    click('.view-trigger');
    expect(panel().matches(':popover-open')).toBeFalse();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(focusTrigger).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(trigger());
    const next = document.createElement('button');
    document.body.append(next);
    try {
      click('.view-trigger');
      focusTrigger.calls.reset();
      next.focus();
      expect(document.activeElement).toBe(next);
      expect(panel().matches(':popover-open')).toBeFalse();
      expect(focusTrigger).not.toHaveBeenCalled();
      click('.view-trigger');
      next.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(document.activeElement).toBe(trigger());
      expect(panel().matches(':popover-open')).toBeFalse();
      focusTrigger.calls.reset();
      next.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(focusTrigger).not.toHaveBeenCalled();
    } finally {
      next.remove();
    }
  });

  it('re-places itself while open as its height changes, and stops once closed or gone', async () => {
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    spyOn(trigger(), 'getBoundingClientRect').and.returnValue(
      new DOMRect(0, innerHeight / 2 - 36, 100, 36),
    );
    // A known height, not the test window's: the sections are hidden and a block grows.
    for (const section of Array.from(panel().children) as HTMLElement[])
      if (section.tagName !== 'HEADER') section.style.display = 'none';
    const growth = document.createElement('div');
    panel().append(growth);
    const grow = async (px: number) => {
      growth.style.height = px + 'px';
      await frames();
    };
    const top = () => panel().style.getPropertyValue('--top');
    click('.view-trigger');
    await frames();
    expect(top()).toBe(innerHeight / 2 + 8 + 'px');
    // Grown past the room under the trigger: lifted so its foot stays on screen.
    await grow(innerHeight / 2);
    expect(top()).toBe(innerHeight - panel().offsetHeight - 8 + 'px');
    const placed = top();
    expect(placed).not.toBe(innerHeight / 2 + 8 + 'px');
    // Closed: nothing keeps measuring a hidden panel.
    click('.view-trigger');
    await grow(0);
    expect(top()).toBe(placed);
    // Open and lifted, then the page holding it is destroyed: it stops too (removed, the
    // panel measures 0 high, which would put it back under the trigger).
    await grow(innerHeight / 2);
    click('.view-trigger');
    await frames();
    const reopened = top();
    expect(reopened).not.toBe(innerHeight / 2 + 8 + 'px');
    const held = panel();
    fixture.destroy();
    await frames();
    expect(held.style.getPropertyValue('--top')).toBe(reopened);
  });

  it('opens under its trigger and lifts only as far as keeps Reset view on screen', () => {
    const rect = spyOn(trigger(), 'getBoundingClientRect');
    const height = spyOnProperty(panel(), 'offsetHeight');
    const at = (bottom: number, tall: number) => {
      rect.and.returnValue(new DOMRect(0, bottom - 36, 100, 36));
      height.and.returnValue(tall);
      click('.view-trigger');
      const top = panel().style.getPropertyValue('--top');
      click('.view-trigger');
      return top;
    };
    const tall = innerHeight - 100;
    // Room under the trigger: 8 px below it.
    expect(at(40, 200)).toBe('48px');
    // Not enough room: lifted so the foot ends 8 px above the bottom of the screen.
    expect(at(200, tall)).toBe(innerHeight - tall - 8 + 'px');
    // Taller than the screen: the top stays 8 px down and the panel scrolls.
    expect(at(200, innerHeight + 50)).toBe('8px');
  });

  it('shows Build as its own toggle that follows the page and leaves focus to Build', () => {
    const layout = el('[aria-label="Layout"]');
    expect(Array.from(layout.querySelectorAll('button'), (b) => b.textContent!.trim())).toEqual([
      'List',
      'Grid',
    ]);
    const build = () => el<HTMLButtonElement>('app-build-toggle button');
    expect(layout.contains(build())).toBeFalse();
    expect(build().getAttribute('aria-pressed')).toBe('false');
    update({ building: true });
    expect(build().getAttribute('aria-pressed')).toBe('true');
    const focusTrigger = spyOn(trigger(), 'focus');
    click('.view-trigger');
    focusTrigger.calls.reset();
    build().click();
    fixture.detectChanges();
    expect(emitted.build).toBe(1);
    expect(panel().matches(':popover-open')).toBeFalse();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    // The page moves focus once Build is drawn; the View trigger does not take it here.
    expect(focusTrigger).not.toHaveBeenCalled();
  });

  it('keeps Done in the header and Reset view in the footer, each once', () => {
    const texts = (s: string) =>
      Array.from(fixture.nativeElement.querySelectorAll(s) as NodeListOf<HTMLElement>, (b) =>
        b.textContent!.trim(),
      );
    expect(texts('header button')).toEqual(['Done']);
    expect(texts('footer button')).toEqual(['Reset view']);
    let reset = 0;
    fixture.componentInstance.resetView.subscribe(() => reset++);
    click('.view-trigger');
    click('footer button');
    expect(reset).toBe(1);
    click('header button');
    expect(panel().matches(':popover-open')).toBeFalse();
    expect(document.activeElement).toBe(trigger());
  });

  it('gives each card size stepper its reason when it is disabled', () => {
    const [out, zoomIn] = Array.from(
      fixture.nativeElement.querySelectorAll('.zoom-btn') as NodeListOf<HTMLButtonElement>,
    );
    expect([out.title, zoomIn.title]).toEqual(['Smaller cards', 'Larger cards']);
    update({ zoom: 0.5 });
    expect(out.disabled).toBeTrue();
    expect(out.title).toBe('Cards are at the smallest size');
    expect(zoomIn.disabled).toBeFalse();
    update({ zoom: 2 });
    expect(zoomIn.disabled).toBeTrue();
    expect(zoomIn.title).toBe('Cards are at the largest size');
    expect(out.title).toBe('Smaller cards');
  });

  it('lets the group menu take Escape before View, and ignores consumed events', () => {
    const escape = (consumed = false) => {
      const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      if (consumed) e.preventDefault();
      document.dispatchEvent(e);
      fixture.detectChanges();
      return e;
    };
    expect(escape().defaultPrevented).toBeFalse();
    click('.view-trigger');
    click('.asm-btn');
    escape();
    expect(el('[role=listbox]')).toBeNull();
    expect(panel().matches(':popover-open')).toBeTrue();
    escape(true);
    expect(panel().matches(':popover-open')).toBeTrue();
    expect(escape().defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(trigger());
  });
});

// MtgEngine#847: the deck page wears this panel with its own layouts, sort inside groups and footer.
describe('View controls with a host’s own choices', () => {
  let fixture: ComponentFixture<CollectionViewComponent>;
  const root = (): HTMLElement => fixture.nativeElement;
  const el = <T extends HTMLElement = HTMLElement>(s: string): T => root().querySelector<T>(s)!;
  const update = (changes: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(changes)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  let picked: string[];
  beforeEach(() => {
    fixture = TestBed.createComponent(CollectionViewComponent);
    picked = [];
    fixture.componentInstance.layoutChange.subscribe((v) => picked.push(v));
    update({
      layouts: [
        { value: 'list', label: 'List', icon: 'bi-list' },
        { value: 'grid', label: 'Grid', icon: 'bi-grid' },
        { value: 'stacks', label: 'Stacks', icon: 'bi-layout-three-columns' },
        { value: 'free', label: 'Free arrange', icon: 'bi-arrows-move' },
      ],
      showMerge: false,
      sortInGroups: true,
      sorts: [{ value: 'cmc', label: 'Mana value' }],
      footer: 'Your account remembers this view',
      buildHint: 'Build opens card search beside the deck.',
      layout: 'stacks',
      group: 'type',
      sort: 'cmc',
      direction: 'asc',
      density: 'half',
      text: false,
      zoom: 1,
      merged: false,
    });
    el('.view-trigger').click();
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  it('offers the host’s layouts as one radio group and names the one on show', () => {
    const group = radioGroup(root(), 'Layout');
    expect(radios(group).map((b) => b.textContent!.trim())).toEqual([
      'List',
      'Grid',
      'Stacks',
      'Free arrange',
    ]);
    expect(radioStates(group)).toEqual(checkedAt(2, 4));
    expect(el('.view-trigger').getAttribute('aria-label')).toBe('View: Stacks · by Type');
    expect(el('.view-trigger i').className).toContain('bi-layout-three-columns');
    radios(group)[3].click();
    expect(picked).toEqual(['free']);
  });

  it('sorts inside groups, in the host’s words, and offers no Merge printings', () => {
    expect(el('.sort-label').textContent).toBe('Sort inside each group');
    expect(el<HTMLButtonElement>('.sort-line .asm-btn').disabled).toBeFalse();
    expect(el<HTMLButtonElement>('.direction').disabled).toBeFalse();
    expect(root().textContent).not.toContain('Merge printings');
    expect(el('footer small').textContent!.trim()).toBe('Your account remembers this view');
    expect(root().textContent).toContain('Build opens card search beside the deck.');
    update({ group: 'none' });
    expect(el('.sort-label').textContent).toBe('Sort by');
  });

  it('turns the sort off with the host’s reason and leaves it out of the summary', () => {
    update({ layout: 'free', sortOff: 'You arrange these columns yourself' });
    expect(el<HTMLButtonElement>('.sort-line .asm-btn').disabled).toBeTrue();
    expect(el<HTMLButtonElement>('.direction').disabled).toBeTrue();
    expect(el('.direction').title).toBe('You arrange these columns yourself');
    expect(root().textContent).toContain('You arrange these columns yourself');
    expect(el('.view-trigger').getAttribute('aria-label')).toBe('View: Free arrange');
  });
});
