import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { Component, ElementRef, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgIf } from '@angular/common';
import { By } from '@angular/platform-browser';
import { safeAreaBox } from '../../shared/shell-metrics';
import { TileMenuComponent, TileMenuItem } from './tile-menu.component';
import { ToastService } from '../../services/toast.service';
import { NEEDS_CONNECTION, NEEDS_CONNECTION_ID } from '../../shared/needs-connection.directive';

const ITEMS: TileMenuItem[] = [
  { id: 'rename', label: 'Rename', icon: 'bi-pencil' },
  { id: 'cover', label: 'Set Cover Image', icon: 'bi-image' },
  { id: 'delete', label: 'Delete', icon: 'bi-trash', danger: true },
];

/**
 * A tile's ⋮ trigger, parked in the viewport where a test puts it, and the menu rendered
 * inside a hovered tile: a transform, which captures position: fixed, and overflow: hidden.
 */
@Component({
  standalone: true,
  imports: [NgIf, TileMenuComponent],
  template: `<button
      #trigger
      type="button"
      class="trigger"
      [style.position]="'fixed'"
      [style.left.px]="x"
      [style.top.px]="y"
      style="width: 44px; height: 44px"
    >
      ⋮
    </button>
    <div class="tile" style="transform: translateY(-3px); overflow: hidden; height: 0">
      <app-tile-menu
        *ngIf="open"
        [anchor]="trigger"
        menuId="m-1"
        label="Options for Elves"
        [items]="items"
        [bar]="bar"
        (pick)="picked.push($event); focusAtPick.push(active())"
        (closed)="closed = closed + 1; open = false"
      ></app-tile-menu>
    </div>`,
})
class HostComponent {
  @ViewChild('trigger', { static: true }) trigger!: ElementRef<HTMLButtonElement>;
  open = false;
  x = 100;
  y = 100;
  items = ITEMS;
  bar: HTMLElement | null = null;
  picked: string[] = [];
  focusAtPick: (Element | null)[] = [];
  closed = 0;
  active = (): Element | null => document.activeElement;
}

describe('TileMenuComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [{ provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false }],
      imports: [HostComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  function openAt(x: number, y: number): HTMLElement {
    host.x = x;
    host.y = y;
    host.open = true;
    fixture.detectChanges();
    const menu = document.querySelector<HTMLElement>('.tile-menu')!;
    // Measure the settled menu, not the first frame of its scale-in.
    menu.getAnimations().forEach((a) => a.finish());
    return menu;
  }

  const rows = (menu: HTMLElement) =>
    Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));

  it('retires the old menu immediately when a replacement opens', () => {
    openAt(100, 100);
    host.open = false;
    fixture.detectChanges();
    const exit = document.querySelector<HTMLElement>('[data-leaving="menu"]')!;
    expect(exit).toBeTruthy();
    expect(getComputedStyle(exit).animationDuration).toBe('0.1s');
    openAt(100, 100);
    expect(exit.isConnected).toBeFalse();
    expect(document.querySelectorAll('[role=menu]').length).toBe(1);
  });

  for (const above of [false, true]) {
    it(
      'ends midway through a row when opening ' + (above ? 'above' : 'below') + ' in limited space',
      () => {
        const style = document.documentElement.style;
        const saved = style.getPropertyValue('--safe-bottom');
        style.setProperty('--safe-bottom', 'calc(100vh - 220px)');
        try {
          const menu = openAt(100, above ? 125 : 51);
          const box = menu.getBoundingClientRect();
          expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
          const row = rows(menu)[1].getBoundingClientRect();
          expect(box.bottom - menu.clientTop).toBeCloseTo(row.top + row.height / 2, 0);
          expect(above ? box.bottom : box.top).toBe(above ? 121 : 99);
        } finally {
          style.setProperty('--safe-bottom', saved);
        }
      },
    );
  }
  it('gives every row a full 44 px touch target', () => {
    const menu = openAt(100, 100);
    expect(rows(menu).map((r) => r.offsetHeight)).toEqual([44, 44, 44]);
  });

  it('lives on <body>, so the tile it came from cannot clip or move it', () => {
    const menu = openAt(100, 100);
    expect(menu.parentElement).toBe(document.body);
    expect(getComputedStyle(menu).position).toBe('fixed');
  });

  it('opens below its trigger with its right edge on the trigger’s when there is room', () => {
    const menu = openAt(300, 40);
    const r = menu.getBoundingClientRect();
    const t = host.trigger.nativeElement.getBoundingClientRect();
    expect(r.top).toBe(t.bottom + 4);
    expect(r.right).toBe(t.right);
    expect(menu.style.transformOrigin).toBe('right top');
  });

  it('opens above its trigger, foot on the trigger, when the trigger is near the bottom', () => {
    const menu = openAt(300, innerHeight - 60);
    const r = menu.getBoundingClientRect();
    const t = host.trigger.nativeElement.getBoundingClientRect();
    expect(r.bottom).toBe(t.top - 4);
    expect(menu.style.transformOrigin).toBe('right bottom');
  });

  it('keeps its left edge inside the safe area when the trigger is at the left edge', () => {
    const menu = openAt(0, 40);
    expect(menu.getBoundingClientRect().left).toBe(safeAreaBox(document).left + 8);
  });

  it('names itself and its rows, and puts a divider only above the danger row', () => {
    const menu = openAt(100, 100);
    expect(menu.getAttribute('role')).toBe('menu');
    expect(menu.id).toBe('m-1');
    expect(menu.getAttribute('aria-label')).toBe('Options for Elves');
    expect(rows(menu).map((r) => r.textContent!.trim())).toEqual([
      'Rename',
      'Set Cover Image',
      'Delete',
    ]);
    expect(rows(menu).map((r) => r.classList.contains('menu-item-danger'))).toEqual([
      false,
      false,
      true,
    ]);
    const divider = menu.querySelectorAll('[role="separator"]');
    expect(divider.length).toBe(1);
    expect(divider[0].nextElementSibling).toBe(rows(menu)[2]);
  });

  it('draws no divider when the first row is the danger row', () => {
    host.items = [ITEMS[2], ITEMS[0]];
    const menu = openAt(100, 100);
    expect(menu.querySelectorAll('[role="separator"]').length).toBe(0);
  });

  it('hands focus back to the trigger before it reports the pick', () => {
    const menu = openAt(100, 100);
    rows(menu)[1].click();
    expect(host.picked).toEqual(['cover']);
    expect(host.focusAtPick).toEqual([host.trigger.nativeElement]);
    expect(host.closed).toBe(0);
  });

  it('Escape closes it onto the trigger', () => {
    const menu = openAt(100, 100);
    rows(menu)[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(host.closed).toBe(1);
    expect(document.activeElement).toBe(host.trigger.nativeElement);
  });

  it('closes on a press outside it, but not on its own rows or its trigger', () => {
    const menu = openAt(100, 100);
    const press = (target: Element) =>
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    press(rows(menu)[0]);
    press(host.trigger.nativeElement);
    expect(host.closed).toBe(0);
    press(document.body);
    expect(host.closed).toBe(1);
  });

  it('closes when the list scrolls its trigger away, but not when it scrolls itself', () => {
    const menu = openAt(100, 100);
    menu.dispatchEvent(new Event('scroll'));
    expect(host.closed).toBe(0);
    host.y = 40;
    fixture.detectChanges();
    const list = document.createElement('div');
    document.body.appendChild(list);
    list.dispatchEvent(new Event('scroll'));
    list.remove();
    expect(host.closed).toBe(1);
  });

  it('stays open for a scroll event that left the trigger where the menu was placed', () => {
    openAt(100, 100);
    // A list scrolled its trigger into view just before the tap: the event lands a frame late.
    const list = document.createElement('div');
    document.body.appendChild(list);
    list.dispatchEvent(new Event('scroll'));
    list.remove();
    expect(host.closed).toBe(0);
  });

  it('closes for a sideways scroll as for a vertical one', () => {
    openAt(100, 100);
    host.x = 60;
    fixture.detectChanges();
    const list = document.createElement('div');
    document.body.appendChild(list);
    list.dispatchEvent(new Event('scroll'));
    list.remove();
    expect(host.closed).toBe(1);
  });

  it('stops listening for scrolls once it is gone', () => {
    openAt(100, 100);
    host.open = false;
    fixture.detectChanges();
    document.dispatchEvent(new Event('scroll'));
    expect(host.closed).toBe(0);
  });

  it('never reports closed again once it is gone, however the page scrolls', () => {
    openAt(100, 100);
    const menu = fixture.debugElement.query(By.directive(TileMenuComponent))
      .componentInstance as TileMenuComponent;
    let late = 0;
    menu.closed.subscribe(() => late++);
    host.open = false;
    fixture.detectChanges();
    // A pane that scrolls: scroll does not bubble, so only a capture listener would hear it.
    const list = document.createElement('div');
    document.body.appendChild(list);
    list.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(new Event('scroll'));
    list.remove();
    expect(late).toBe(0);
  });

  it('keeps each row on its own element when the rows are reordered', () => {
    const menu = openAt(100, 100);
    const before = rows(menu);
    host.items = [{ ...ITEMS[1] }, { ...ITEMS[0] }, { ...ITEMS[2] }];
    fixture.detectChanges();
    const after = rows(menu);
    expect(after.map((r) => r.textContent!.trim())).toEqual([
      'Set Cover Image',
      'Rename',
      'Delete',
    ]);
    // The Rename button moved, it was not rewritten: focus or a press on it survives.
    expect(after[1]).toBe(before[0]);
    expect(after[0]).toBe(before[1]);
  });

  it('shows each row’s icon', () => {
    const menu = openAt(100, 100);
    expect(rows(menu).map((r) => Array.from(r.querySelector('i')!.classList).sort())).toEqual([
      ['bi', 'bi-pencil'],
      ['bi', 'bi-image'],
      ['bi', 'bi-trash'],
    ]);
  });

  it('draws a row’s glyph in a slot of its own, hidden from assistive tech, and no icon', () => {
    host.items = [
      { id: 'regular', label: 'Regular', glyph: '' },
      { id: 'foil', label: 'Foil', glyph: '✦' },
    ];
    const menu = openAt(100, 100);
    const glyphs = rows(menu).map((r) => r.querySelector('.menu-glyph'));
    expect(glyphs.map((g) => g?.textContent)).toEqual(['', '✦']);
    expect(glyphs.map((g) => g?.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(rows(menu).map((r) => r.querySelector('i'))).toEqual([null, null]);
    expect(rows(menu).map((r) => r.textContent!.trim())).toEqual(['Regular', '✦Foil']);
  });

  it('draws no glyph slot on a row that has none', () => {
    const menu = openAt(100, 100);
    expect(menu.querySelector('.menu-glyph')).toBeNull();
  });

  it('hands focus back without scrolling the list to the trigger', () => {
    const pane = document.createElement('div');
    pane.style.cssText =
      'position: fixed; top: 0; left: 0; width: 200px; height: 100px; overflow: auto';
    pane.innerHTML = '<div style="height: 1000px"></div><button type="button">⋮</button>';
    document.body.appendChild(pane);
    const trigger = pane.querySelector('button')!;
    const solo = TestBed.createComponent(TileMenuComponent);
    try {
      solo.componentRef.setInput('anchor', trigger);
      solo.componentRef.setInput('menuId', 'm-2');
      solo.componentRef.setInput('label', 'Options');
      solo.componentRef.setInput('items', ITEMS);
      solo.detectChanges();
      document.querySelector<HTMLButtonElement>('#m-2 [role="menuitem"]')!.click();
      expect(document.activeElement).toBe(trigger);
      expect(pane.scrollTop).toBe(0);
    } finally {
      solo.destroy();
      pane.remove();
    }
  });

  it('never runs past the bottom of the safe area: a long menu scrolls inside itself', () => {
    host.items = Array.from({ length: 30 }, (_, i) => ({
      id: `i${i}`,
      label: `Row ${i}`,
      icon: 'bi-dot',
    }));
    const menu = openAt(300, 40);
    expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      safeAreaBox(document).bottom - 8,
    );
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
  });

  it('never runs past the sides of the safe area, however long a label is', () => {
    host.items = [{ id: 'long', label: 'Merge into '.repeat(40), icon: 'bi-box-arrow-in-right' }];
    const menu = openAt(innerWidth - 60, 40);
    const r = menu.getBoundingClientRect();
    const safe = safeAreaBox(document);
    expect(r.left).toBe(safe.left + 8);
    expect(r.right).toBe(safe.right - 8);
  });

  describe('offline (MtgEngine#445)', () => {
    beforeEach(() => TestBed.inject(ToastService).setStatus('You’re offline.'));

    it('turns every item off and gives the reason to each one', () => {
      const items = rows(openAt(300, 40));

      expect(items.map((r) => r.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
      expect(items.map((r) => r.getAttribute('aria-describedby'))).toEqual(
        Array(3).fill(NEEDS_CONNECTION_ID),
      );
      expect(items.map((r) => r.title)).toEqual(Array(3).fill(NEEDS_CONNECTION));
    });

    it('shows the reason in the menu, for a touch screen with no tooltip', () => {
      const note = openAt(300, 40).querySelector('.menu-note');

      expect(note?.textContent?.trim()).toBe(NEEDS_CONNECTION);
    });

    it('gives no reason when every item works offline', () => {
      host.items = host.items.map((i) => ({ ...i, offlineOk: true }));

      expect(openAt(300, 40).querySelector('.menu-note')).toBeNull();
    });

    it('gives the reason when one item needs the server', () => {
      host.items = host.items.map((item, i) => ({ ...item, offlineOk: i > 0 }));

      expect(openAt(300, 40).querySelector('.menu-note')).not.toBeNull();
    });

    it('does nothing when an item is pressed, and stays open on the reason', () => {
      const menu = openAt(300, 40);

      rows(menu)[2].click();
      fixture.detectChanges();

      expect(host.picked).toEqual([]);
      expect(document.querySelector('.tile-menu')).not.toBeNull();
    });

    it('works again once the status line comes down', () => {
      const menu = openAt(300, 40);
      TestBed.inject(ToastService).setStatus(null);
      fixture.detectChanges();

      expect(rows(menu)[0].getAttribute('aria-disabled')).toBeNull();
      expect(menu.querySelector('.menu-note')).toBeNull();
      rows(menu)[0].click();
      expect(host.picked).toEqual(['rename']);
    });
  });

  describe('as the menu of a tile’s bar (MtgEngine#741)', () => {
    const FINISHES: TileMenuItem[] = [
      { id: 'nonfoil', label: 'Regular', glyph: '', value: '2', checked: false },
      { id: 'foil', label: 'Foil', glyph: '✦', value: '1', checked: true, name: 'Foil, 1 copy' },
      { id: 'printing', label: 'Printing', value: 'SLD #589', divider: true, opens: true },
    ];
    let bar: HTMLElement;

    beforeEach(() => {
      bar = document.body.appendChild(document.createElement('div'));
      bar.style.cssText = 'position: fixed; left: 80px; top: 300px; width: 160px; height: 36px';
      host.items = FINISHES;
      host.bar = bar;
    });
    afterEach(() => bar.remove());

    const all = () => Array.from(document.querySelectorAll<HTMLElement>('[role^=menuitem]'));

    it('opens over the bar, on its left edge, growing from there', () => {
      const r = openAt(140, 300).getBoundingClientRect();
      expect(r.left).toBe(80);
      expect(r.bottom).toBe(294);
      expect(document.querySelector<HTMLElement>('.tile-menu')!.style.transformOrigin).toBe(
        'left bottom',
      );
    });

    it('opens under the bar when there is no room over it', () => {
      bar.style.top = '20px';
      const menu = openAt(140, 20);
      expect(menu.getBoundingClientRect().top).toBe(62);
      expect(menu.style.transformOrigin).toBe('left top');
    });

    it('fits a printing that wraps only at the safe width above the bar without scrolling', () => {
      const style = document.body.style;
      const right = style.getPropertyValue('--safe-right');
      const scale = style.getPropertyValue('--text-scale');
      try {
        // Leave 220 px for the menu after its two 8 px insets.
        style.setProperty('--safe-right', 'calc(100% - 236px)');
        style.setProperty('--text-scale', '2');
        host.items = [{ id: 'printing', label: 'Printing', value: 'SLD #589' }];
        const menu = openAt(140, 300);
        const row = rows(menu)[0];
        const label = row.firstElementChild!.getBoundingClientRect();
        const value = row.querySelector('.menu-value')!.getBoundingClientRect();
        expect(value.top).toBeGreaterThanOrEqual(label.bottom);
        expect(menu.scrollHeight).toBe(menu.clientHeight);
        expect(menu.getBoundingClientRect().bottom).toBe(294);
        expect(value.bottom).toBeLessThanOrEqual(294);
      } finally {
        style.setProperty('--safe-right', right);
        style.setProperty('--text-scale', scale);
      }
    });

    it('marks the chosen row as a checked radio and gives it focus, one control high', () => {
      openAt(140, 300);
      expect(all().map((r) => [r.getAttribute('role'), r.getAttribute('aria-checked')])).toEqual([
        ['menuitemradio', 'false'],
        ['menuitemradio', 'true'],
        ['menuitem', null],
      ]);
      expect(document.activeElement).toBe(all()[1]);
      const ctl = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'),
      );
      expect(all().map((r) => r.offsetHeight)).toEqual([ctl, ctl, ctl]);
    });

    it('draws each value on the right, a rule over the last row, and a mark that it opens more', () => {
      const menu = openAt(140, 300);
      expect(all().map((r) => r.querySelector('.menu-value')!.textContent!.trim())).toEqual([
        '2',
        '1',
        'SLD #589',
      ]);
      expect(all().map((r) => r.getAttribute('aria-label'))).toEqual([null, 'Foil, 1 copy', null]);
      expect(menu.querySelectorAll('[role=separator]').length).toBe(1);
      expect(menu.querySelector('[role=separator]')!.nextElementSibling).toBe(all()[2]);
      expect(all().map((r) => !!r.querySelector('.bi-chevron-right'))).toEqual([
        false,
        false,
        true,
      ]);
    });

    it('a plain row says what it says and does nothing', () => {
      host.items = [FINISHES[0], { id: 'printing', label: 'Printing', value: 'SLD', plain: true }];
      openAt(140, 300);
      const row = all()[1];
      expect(row.getAttribute('aria-disabled')).toBe('true');
      expect(getComputedStyle(row).opacity).toBe('1');
      row.click();
      expect(host.picked).toEqual([]);
      expect(all().length).toBe(2);
    });

    it('stays on the bar when its rows change', () => {
      const menu = openAt(140, 300);
      const before = menu.getBoundingClientRect().height;
      host.items = FINISHES.slice(0, 1);
      fixture.detectChanges();
      expect(menu.getBoundingClientRect().height).toBeLessThan(before);
      expect(menu.getBoundingClientRect().bottom).toBe(294);
    });

    it('draws a printing’s set symbol', () => {
      host.items = [{ id: 'a', label: 'SLD #589', setCode: 'sld', checked: true }];
      openAt(140, 300);
      expect(all()[0].querySelector('img')!.src).toContain('sld');
    });
  });

  it('follows its trigger when the window resizes', () => {
    const menu = openAt(300, 40);
    host.y = 140;
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    const t = host.trigger.nativeElement.getBoundingClientRect();
    expect(t.top).toBeGreaterThan(130);
    expect(menu.getBoundingClientRect().top).toBe(t.bottom + 4);
  });
});
