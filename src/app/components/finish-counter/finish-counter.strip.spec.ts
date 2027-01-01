import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { FinishChange, FinishCounterComponent } from './finish-counter.component';
import { FinishCounts } from '../../models/card-finishes';
import { CardFinish } from '../../models/collection.models';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { SelectMenuOption } from '../select-menu/select-menu.component';

/** A card tile as wide as a test sets, with the counter on its bottom edge. */
@Component({
  standalone: true,
  imports: [FinishCounterComponent],
  template: `<div class="grid" style="display: flex; justify-content: flex-end; overflow: hidden">
    <div class="cell" style="container-type: inline-size" [style.width.px]="width">
      <div class="tile" tabindex="0">
        <div class="card-bottom">
          @if (rendered) {
            <app-finish-counter
              density="strip"
              subject="Arcane Signet"
              [card]="card"
              [row]="row"
              [finishes]="finishes"
              [busy]="busy"
              [printings]="printings"
              [printing]="printing"
              [printingError]="printingError"
              (countChange)="pressed.push($event)"
              (menuOpened)="opened = opened + 1"
              (printingChange)="picked.push($event)"
            />
          }
        </div>
      </div>
    </div>
  </div>`,
})
class TileHostComponent {
  rendered = true;
  width = 180;
  card = 'signet';
  row: FinishCounts | null = null;
  finishes: readonly CardFinish[] | null = ['nonfoil', 'foil', 'etched'];
  busy: readonly CardFinish[] = [];
  printings: SelectMenuOption[] = [{ value: 'sld', label: 'SLD #589', iconCode: 'sld' }];
  printing: string | null = 'sld';
  printingError = false;
  pressed: FinishChange[] = [];
  picked: string[] = [];
  opened = 0;
}

const counts = (quantity: number, quantityFoil = 0, quantityEtched = 0): FinishCounts => ({
  quantity,
  quantityFoil,
  quantityEtched,
});

const TWO_PRINTINGS: SelectMenuOption[] = [
  { value: 'sld', label: 'SLD #589', title: 'Secret Lair Drop', iconCode: 'sld' },
  { value: 'm3c', label: 'M3C #283', title: 'Modern Horizons 3 Commander', iconCode: 'm3c' },
];

describe('FinishCounterComponent as a tile’s bar (MtgEngine#741)', () => {
  const offline = signal(false);
  let fixture: ComponentFixture<TileHostComponent>;
  let host: TileHostComponent;
  let el: HTMLElement;

  beforeEach(() => {
    offline.set(false);
    TestBed.configureTestingModule({
      imports: [TileHostComponent],
      providers: [
        provideNoopAnimations(),
        { provide: OfflineNoticeService, useValue: { offline, answered: () => false } },
      ],
    });
    fixture = TestBed.createComponent(TileHostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    document.body.appendChild(el);
  });

  afterEach(() => {
    fixture.destroy();
    el.remove();
  });

  function show(row: FinishCounts | null): void {
    host.row = row;
    fixture.detectChanges();
  }

  const counter = () => el.querySelector<HTMLElement>('app-finish-counter')!;
  const bar = () => el.querySelector<HTMLElement>('.fc-bar')!;
  const middle = () => bar().querySelector<HTMLButtonElement>('[aria-haspopup=menu]')!;
  const minus = () => bar().querySelector<HTMLButtonElement>('.fc-dec')!;
  const plus = () => bar().querySelector<HTMLButtonElement>('.fc-inc')!;
  const tile = () => el.querySelector<HTMLElement>('.tile')!;
  const menu = () => document.querySelector<HTMLElement>('.tile-menu[role=menu]');
  const items = () => Array.from(menu()?.querySelectorAll<HTMLElement>('[role^=menuitem]') ?? []);
  /** The finish and count drawn between − and +. */
  const shown = () =>
    Array.from(middle().querySelectorAll('.fc-glyph, .fc-num'), (e) => e.textContent).join('');
  const names = () => items().map((i) => i.getAttribute('aria-label') ?? i.textContent!.trim());

  function click(target: HTMLElement): void {
    target.focus();
    target.click();
    fixture.detectChanges();
  }
  const open = () => click(middle());
  const choose = (name: string) => click(items()[names().findIndex((n) => n.startsWith(name))]);
  function enterTile(): void {
    tile().dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
  }
  function escape(): void {
    items()[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
  }

  it('is one group for the card: −, the finish shown with its count, and +', () => {
    show(counts(0, 1, 2));
    expect(bar().getAttribute('role')).toBe('group');
    expect(bar().getAttribute('aria-label')).toBe('Copies of Arcane Signet');
    expect(shown()).toBe('✦1');
    expect(
      Array.from(bar().querySelectorAll('button')).map(
        (b) => b.ariaLabel ?? b.querySelector<HTMLElement>('.sr-only')!.innerText,
      ),
    ).toEqual([
      'Remove a foil copy of Arcane Signet',
      'Foil, 1 copy of Arcane Signet. Change finish or printing',
      'Add a foil copy of Arcane Signet',
    ]);
    expect(bar().querySelector('output')!.textContent).toBe('Foil, 1 copy');
    expect(el.querySelector('.fc-row, app-select-menu')).toBeNull();
    // A tile that appears never takes the reader's focus.
    expect(el.contains(document.activeElement)).toBeFalse();
  });

  it('is one control high, each button a whole target, however many finishes are held', () => {
    show(counts(2, 1, 2));
    const ctl = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctl-h'));
    expect(ctl).toBeGreaterThan(0);
    expect(counter().getBoundingClientRect().height).toBe(ctl);
    for (const b of Array.from(bar().querySelectorAll('button'))) {
      expect(b.getBoundingClientRect().height).toBe(ctl);
      if (b === middle()) expect(b.getBoundingClientRect().width).toBeGreaterThanOrEqual(ctl);
      else expect(b.getBoundingClientRect().width).toBe(ctl === 36 ? 30 : ctl);
    }
  });

  it('opens on the first held finish in registry order, or the first the printing offers', () => {
    show(counts(0, 0, 3));
    expect(shown()).toBe('◆3');
    host.card = 'unowned';
    host.finishes = ['etched', 'foil'];
    show(null);
    expect(shown()).toBe('✦0');
  });

  it('− and + act on the finish shown', () => {
    show(counts(2, 3));
    open();
    choose('Foil');
    click(plus());
    click(minus());
    expect(host.pressed).toEqual([
      { finish: 'foil', delta: 1 },
      { finish: 'foil', delta: -1 },
    ]);
  });

  it('lists every finish the printing comes in with its count, the current one marked', () => {
    show(counts(2, 0, 1));
    expect(middle().getAttribute('aria-controls')).toBeNull();
    open();
    expect(menu()!.getAttribute('aria-label')).toBe('Finish and printing of Arcane Signet');
    expect(names()).toEqual([
      'Regular, 2 copies',
      'Foil, 0 copies',
      'Etched, 1 copy',
      'Printing: SLD #589',
    ]);
    expect(items().map((i) => i.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
      null,
    ]);
    expect(items().map((i) => i.textContent!.trim())).toEqual([
      'Regular2',
      '✦Foil0',
      '◆Etched1',
      'PrintingSLD #589',
    ]);
    // The rule stands between the finishes and the printing.
    expect(menu()!.querySelector('[role=separator]')!.nextElementSibling).toBe(items()[3]);
    expect(middle().getAttribute('aria-expanded')).toBe('true');
    expect(middle().getAttribute('aria-controls')).toBe(menu()!.id);
    // The host keeps the bar up on this class while focus is in the menu on <body>.
    expect(counter().classList).toContain('fc-menu-open');
  });

  it('leaves out a finish the printing does not come in, unless copies of it are held', () => {
    host.finishes = ['nonfoil', 'foil'];
    show(counts(1));
    open();
    expect(names().slice(0, -1)).toEqual(['Regular, 1 copy', 'Foil, 0 copies']);
    show(counts(1, 0, 1));
    expect(names().slice(0, -1)).toEqual(['Regular, 1 copy', 'Foil, 0 copies', 'Etched, 1 copy']);
  });

  it('puts focus on the current finish when the menu opens', () => {
    show(counts(0, 0, 2));
    open();
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Etched, 2 copies');
  });

  it('gives every stepper the widest count and fills the whole chosen row', () => {
    host.width = 80;
    show(counts(2, 9999, 1));
    open();
    const panel = menu()!;
    panel.getAnimations({ subtree: true }).forEach((a) => a.finish());
    const rows = Array.from(panel.querySelectorAll<HTMLElement>('[data-menu-row]'));
    const columns = rows.map((row) => {
      const box = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
      const label = box('[role=menuitemradio]');
      const dec = box('.fc-dec');
      const count = box('.fc-count');
      expect(dec.top).toBe(label.top);
      return [dec.x, count.x, count.width, box('.fc-inc').x];
    });
    expect(columns).toEqual([columns[1], columns[1], columns[1]]);
    const probe = panel.appendChild(document.createElement('span'));
    probe.style.background = 'var(--accent-20)';
    const fill = getComputedStyle(probe).backgroundColor;
    probe.remove();
    expect(getComputedStyle(rows[0]).backgroundColor).toBe(fill);
    expect(getComputedStyle(rows[1]).backgroundColor).not.toBe(fill);
    expect(getComputedStyle(items()[0]).backgroundColor).not.toBe(fill);
  });

  it('shows a finish picked at zero without adding one: − is off and + adds it', () => {
    show(counts(2));
    open();
    choose('Foil');
    expect(menu()).toBeNull();
    expect(host.pressed).toEqual([]);
    expect(shown()).toBe('✦0');
    expect(document.activeElement).toBe(middle());
    expect(minus().disabled).toBeTrue();
    click(plus());
    expect(host.pressed).toEqual([{ finish: 'foil', delta: 1 }]);
  });

  it('stays on a finish picked at zero while the counts of the others change', () => {
    show(counts(2));
    open();
    choose('Foil');
    show(counts(3));
    expect(shown()).toBe('✦0');
  });

  it('opens again on the finish last used on that card, each card its own', () => {
    show(counts(2, 1, 1));
    open();
    choose('Etched');
    click(plus());
    const again = () => {
      host.rendered = false;
      fixture.detectChanges();
      host.rendered = true;
      fixture.detectChanges();
    };
    // The virtual scroller destroys a tile that leaves the screen.
    again();
    expect(shown()).toBe('◆1');
    host.card = 'another';
    fixture.detectChanges();
    expect(shown()).toBe('2');
    host.card = 'signet';
    fixture.detectChanges();
    expect(shown()).toBe('◆1');
  });

  it('a step alone makes the finish the last one used', () => {
    show(counts(0, 1));
    click(plus());
    show(counts(2, 2));
    host.card = 'another';
    fixture.detectChanges();
    host.card = 'signet';
    fixture.detectChanges();
    expect(shown()).toBe('✦2');
  });

  it('comes back to a held finish when the pointer returns after a look at one at zero', () => {
    show(counts(2));
    open();
    choose('Foil');
    // Still in use: the pointer moving back from the menu changes nothing.
    enterTile();
    expect(shown()).toBe('✦0');
    middle().blur();
    enterTile();
    expect(shown()).toBe('2');
  });

  it('comes back to the held finish picked in the menu, though no copy was added', () => {
    show(counts(2, 1));
    open();
    choose('Foil');
    middle().blur();
    enterTile();
    expect(shown()).toBe('✦1');
  });

  it('comes back to a held finish when focus returns to the tile, not when it moves inside', () => {
    show(counts(2));
    open();
    choose('Foil');
    plus().focus();
    fixture.detectChanges();
    expect(shown()).toBe('✦0');
    plus().blur();
    tile().focus();
    fixture.detectChanges();
    expect(shown()).toBe('2');
  });

  it('keeps the finish shown while its menu is open under the pointer', () => {
    show(counts(2));
    open();
    choose('Foil');
    open();
    enterTile();
    expect(shown()).toBe('✦0');
  });

  it('moves to a held finish when the last copy goes, focus on +', () => {
    show(counts(2, 1));
    open();
    choose('Foil');
    click(minus());
    show(counts(2, 0));
    expect(shown()).toBe('2');
    expect(document.activeElement).toBe(plus());
  });

  it('stays on the finish when no other is held, focus on +', () => {
    show(counts(0, 0, 1));
    click(minus());
    show(null);
    expect(shown()).toBe('◆0');
    expect(document.activeElement).toBe(plus());
  });

  it('keeps focus on + through a first copy that waits, and through its refusal', () => {
    show(counts(2));
    open();
    choose('Foil');
    click(plus());
    host.busy = ['foil'];
    show(counts(2, 1));
    expect(bar().querySelector('.fc-count')!.classList).toContain('is-busy');
    // The browser drops focus from a button that goes off to the page.
    plus().blur();
    fixture.detectChanges();
    host.busy = [];
    show(counts(2));
    expect(shown()).toBe('2');
    expect(document.activeElement).toBe(plus());
    // Once it has focus the wait is over: a − pressed next keeps it.
    click(minus());
    show(counts(1));
    expect(document.activeElement).toBe(minus());
  });

  it('does not take focus back from where the reader went while a copy waited', () => {
    show(counts(2));
    click(plus());
    host.busy = ['nonfoil'];
    fixture.detectChanges();
    tile().focus();
    host.busy = [];
    show(counts(3));
    expect(document.activeElement).toBe(tile());
    // Nor later, when the reader lets go of where they went.
    tile().blur();
    show(counts(4));
    expect(el.contains(document.activeElement)).toBeFalse();
  });

  it('leaves focus on − while copies are left', () => {
    show(counts(3));
    click(minus());
    show(counts(2));
    expect(document.activeElement).toBe(minus());
  });

  it('does nothing for a finish whose write is still out', () => {
    show(counts(2));
    host.busy = ['nonfoil'];
    fixture.detectChanges();
    expect(plus().disabled).toBeTrue();
    expect(minus().disabled).toBeTrue();
  });

  it('closes on Escape onto the middle button, and on a second press of it', () => {
    show(counts(1));
    open();
    escape();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(middle());
    expect(middle().getAttribute('aria-expanded')).toBe('false');
    expect(counter().classList).not.toContain('fc-menu-open');
    open();
    click(middle());
    expect(menu()).toBeNull();
  });

  it('tells the host when the menu opens, so it can load the printings, not when it closes', () => {
    show(counts(1));
    open();
    escape();
    expect(host.opened).toBe(1);
    open();
    click(middle());
    expect(host.opened).toBe(2);
  });

  it('shows one printing as text that does nothing', () => {
    show(counts(1));
    open();
    const row = items().at(-1)!;
    expect(row.textContent!.trim()).toBe('PrintingSLD #589');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    row.click();
    fixture.detectChanges();
    expect(names().at(-1)).toBe('Printing: SLD #589');
    expect(host.picked).toEqual([]);
  });

  it('opens the printings from the printing row, the current one marked, and reports a pick', () => {
    host.printings = TWO_PRINTINGS;
    host.printing = 'm3c';
    show(counts(1));
    open();
    choose('Printing: M3C #283');
    expect(document.querySelectorAll('.tile-menu').length).toBe(1);
    expect(menu()!.getAttribute('aria-label')).toBe('Printing of Arcane Signet');
    expect(items().map((i) => [i.textContent!.trim(), i.getAttribute('aria-checked')])).toEqual([
      ['SLD #589', 'false'],
      ['M3C #283', 'true'],
    ]);
    expect(document.activeElement).toBe(items()[1]);
    // The bar is still in use: one menu gave way to the other.
    expect(counter().classList).toContain('fc-menu-open');
    items()[0].click();
    fixture.detectChanges();
    expect(host.picked).toEqual(['sld']);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(middle());
  });

  it('says the printings are loading until they come, and takes them in the open menu', () => {
    host.printings = [];
    host.printing = null;
    show(counts(1));
    open();
    expect(names().at(-1)).toBe('Printing: Loading…');
    expect(items().at(-1)!.getAttribute('aria-disabled')).toBe('true');
    host.printings = TWO_PRINTINGS;
    fixture.detectChanges();
    expect(names().at(-1)).toBe('Printing: Choose one');
    expect(items().at(-1)!.getAttribute('aria-disabled')).toBeNull();
  });

  it('marks the middle button when an add needs a printing first', () => {
    show(null);
    expect(middle().classList).not.toContain('has-error');
    host.printingError = true;
    fixture.detectChanges();
    expect(middle().classList).toContain('has-error');
    expect(middle().innerText).toContain('Choose a printing first');
  });

  it('offline, − and + are off, and the menu still opens to show the counts', () => {
    show(counts(2, 1));
    offline.set(true);
    fixture.detectChanges();
    expect([minus().disabled, plus().disabled, middle().disabled]).toEqual([true, true, false]);
    open();
    expect(names()[1]).toBe('Foil, 1 copy');
    expect(menu()!.textContent).toContain('Needs a connection');
  });

  it('fits the mark and grouped count on the smallest tile and speaks the full count', () => {
    host.width = 44.5;
    show(counts(0, 9999));
    expect(shown()).toBe('✦9,999');
    expect(middle().querySelector<HTMLElement>('.sr-only')!.innerText).toBe(
      'Foil, 9,999 copies of Arcane Signet. Change copies, finish or printing',
    );
    expect(bar().querySelector('output')!.textContent).toBe('Foil, 9,999 copies');
    expect([minus().offsetWidth, middle().offsetWidth, plus().offsetWidth]).toEqual([0, 45, 0]);
    expect(getComputedStyle(middle().querySelector('.fc-caret')!).display).toBe('none');
    expect(middle().scrollWidth).toBe(middle().clientWidth);
    open();
    expect(names()[3]).toBe('Foil, 9,999 copies');

    // The space inside a 320 px viewport with the menu's safe margins.
    const popup = menu()!;
    popup.style.cssText =
      'width:304px;--ctl-h:44px;--ctl-font-size:14px;--text-scale:2;--font-body:"DejaVu Sans"';
    window.dispatchEvent(new Event('resize'));
    popup.getAnimations().forEach((a) => a.finish());
    expect(popup.scrollWidth).toBe(popup.clientWidth);
    expect(items()[2].getBoundingClientRect().top).toBeGreaterThanOrEqual(
      items()[0].getBoundingClientRect().bottom,
    );
    for (const button of [items()[4], items()[5]]) {
      expect([button.offsetWidth, button.offsetHeight]).toEqual([44, 44]);
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        popup.getBoundingClientRect().right,
      );
    }
  });

  it('holds the open menu form, step focus and a zero until dismissal, then returns to a held finish', () => {
    host.width = 72;
    host.finishes = ['nonfoil', 'etched']; // A held finish outside the printing must stay too.
    show(counts(2, 1));
    open();
    const foil = menu()!.querySelector('[role=group][aria-label="Foil"]')!;
    expect(names().slice(3, 6)).toEqual([
      'Foil, 1 copy',
      'Remove a foil copy of Arcane Signet',
      'Add a foil copy of Arcane Signet',
    ]);
    const remove = items()[4];
    click(remove);
    host.width = 200;
    show(counts(2));
    expect(document.activeElement).toBe(remove);
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    expect(foil.querySelector('.fc-num')!.textContent).toBe('0');
    expect(items()[5].getAttribute('aria-disabled')).toBeNull();
    expect(shown()).toBe('✦0');
    expect(bar().querySelector('output')!.textContent).toBe('Foil, 0 copies');
    click(remove);
    expect(host.pressed).toEqual([{ finish: 'foil', delta: -1 }]);
    escape();
    expect(shown()).toBe('2');
    expect(document.activeElement).toBe(middle());
    open();
    expect(names()).toEqual(['Regular, 2 copies', 'Etched, 0 copies', 'Printing: SLD #589']);
  });

  it('steps repeatedly, remembers the finish and blocks only the unavailable writes', () => {
    host.width = 90;
    show(counts(1));
    open();
    const add = items()[5];
    click(add);
    host.busy = ['foil'];
    show(counts(1, 1));
    expect(document.activeElement).toBe(add);
    expect(shown()).toBe('✦1');
    expect(items()[3].getAttribute('aria-checked')).toBe('true');
    expect(items()[2].getAttribute('aria-disabled')).toBeNull();
    expect(add.parentElement!.querySelector('.fc-count')!.classList).toContain('is-busy');
    const blocked = () => {
      for (const b of [items()[4], add]) {
        expect(b.getAttribute('aria-disabled')).toBe('true');
        click(b);
        expect(document.activeElement).toBe(b);
      }
    };
    blocked();
    host.busy = [];
    offline.set(true);
    fixture.detectChanges();
    blocked();
    offline.set(false);
    fixture.detectChanges();
    expect(add.getAttribute('aria-disabled')).toBeNull();
    expect(add.parentElement!.querySelector('.fc-count')!.classList).not.toContain('is-busy');
    click(add);
    show(counts(1, 2));
    expect(host.pressed).toEqual([
      { finish: 'foil', delta: 1 },
      { finish: 'foil', delta: 1 },
    ]);
    expect(document.activeElement).toBe(add);
    escape();
    middle().blur();
    enterTile();
    expect(shown()).toBe('✦2');
    open();
    choose('Regular,');
    expect(shown()).toBe('1');
    expect(menu()).toBeNull();
  });

  it('fits two digits at the default mouse width until a finish mark and double text need more room', () => {
    host.width = 103;
    show(counts(0, 99));
    if (!window.matchMedia('(min-width: 640px) and (hover: hover) and (pointer: fine)').matches) {
      expect([minus().offsetWidth, middle().offsetWidth, plus().offsetWidth]).toEqual([0, 103, 0]);
      expect(middle().scrollWidth).toBe(middle().clientWidth);
      return;
    }
    expect([minus().offsetWidth, middle().offsetWidth, plus().offsetWidth]).toEqual([30, 43, 30]);
    expect(shown()).toBe('✦99');
    expect(getComputedStyle(middle().querySelector('.fc-caret')!).display).toBe('none');
    expect(middle().scrollWidth).toBe(middle().clientWidth);
    el.style.setProperty('--text-scale', '2');
    expect([minus().offsetWidth, middle().offsetWidth, plus().offsetWidth]).toEqual([0, 103, 0]);
    expect(middle().scrollWidth).toBe(middle().clientWidth);

    // Without a mark there is no gap to reserve beside the count.
    show(counts(99));
    expect(shown()).toBe('99');
    expect([minus().offsetWidth, middle().offsetWidth, plus().offsetWidth]).toEqual([30, 43, 30]);
    expect(getComputedStyle(middle()).fontSize).toBe('26px');
    expect(middle().scrollWidth).toBe(middle().clientWidth);
    host.width = 102;
    fixture.detectChanges();
    expect(plus().offsetWidth).toBe(0);
  });

  it('changes form at the width needed by the marked count, with focus on the same bar', () => {
    show(counts(0, 9));
    const ctl = plus().offsetWidth;
    const size = parseFloat(getComputedStyle(counter()).fontSize);
    host.width = ctl === 30 ? 96 : 2 * ctl + 10 + 3.5 * size;
    fixture.detectChanges();
    expect(plus().offsetWidth).toBe(ctl);
    click(plus());
    show(counts(0, 10));
    expect(plus().offsetWidth).toBe(0);
    expect(document.activeElement).toBe(middle());
    show(counts(0, 9));
    expect(plus().offsetWidth).toBe(ctl);
    expect(document.activeElement).toBe(middle());
  });

  it('moves focus from a disappearing step to the picker and keeps it there on widening', () => {
    show(counts(9));
    click(plus());
    host.width = 80;
    show(counts(10));
    expect(document.activeElement).toBe(middle());
    host.width = 180;
    show(counts(11));
    expect(document.activeElement).toBe(middle());
    click(minus());
    host.width = 80;
    show(counts(0, 2));
    expect(document.activeElement).toBe(middle());
    expect(shown()).toBe('✦2');
  });
});
