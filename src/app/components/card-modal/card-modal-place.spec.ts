import { fakeAsync, flush, tick } from '@angular/core/testing';
import { PlaceKeeper } from './card-modal-place';

describe('PlaceKeeper', () => {
  let window_: HTMLElement;
  let host: HTMLElement;

  // The host clips its overflow, as the window does, so a script can still scroll it. The
  // column shows 200 px and keeps the top 20 clear. The selected tab is its first 40 px, in a
  // box that scrolls but is not one of the window's scrollers, as the tab strip does. Ten
  // 40 px rows follow, inside one section.
  beforeEach(() => {
    const rows = Array.from({ length: 10 }, (_, i) => `<p id="r${i}" style="height: 40px"></p>`);
    window_ = document.createElement('div');
    window_.innerHTML = `
      <div style="height: 100px; overflow: hidden">
        <div style="height: 50px"></div>
        <div class="modal-info-col" style="height: 200px; overflow-y: auto; scroll-padding-top: 20px">
          <div style="height: 40px; overflow-y: auto">
            <div role="tab" aria-selected="true" style="height: 40px">Prices</div>
          </div>
          <div>${rows.join('')}</div>
        </div>
      </div>`;
    host = window_.firstElementChild as HTMLElement;
    host.querySelectorAll('p').forEach((p) => (p.style.margin = '0'));
    document.body.appendChild(window_);
  });

  afterEach(() => window_.remove());

  const column = () => host.querySelector<HTMLElement>('.modal-info-col')!;
  const at = (selector: string) => host.querySelector<HTMLElement>(selector)!;
  /** How far below the column's top `el` is drawn. */
  const below = (selector: string) =>
    Math.round(at(selector).getBoundingClientRect().top - column().getBoundingClientRect().top);

  /** Reads at `from`, then turns into a layout that left the column at `to`. */
  function turned(keeper: PlaceKeeper, from: number, to: number, reading: boolean | null) {
    column().scrollTop = from;
    keeper.look();
    const restore = keeper.turn();
    column().scrollTop = to;
    restore(reading);
    return column().scrollTop;
  }

  function addCopyControl(attribute = 'extra'): HTMLButtonElement {
    const wrap = document.createElement('div');
    wrap.setAttribute(attribute, '');
    wrap.innerHTML = '<button style="display: block; height: 40px">Add</button>';
    column().appendChild(wrap);
    const button = wrap.querySelector('button')!;
    button.focus({ preventScroll: true });
    return button;
  }

  it('brings a focused copy control to the nearer edge of its column, below any padding', () => {
    const button = addCopyControl();
    for (const [from, to] of [
      [0, 280], // under the view: its bottom meets the column's
      [999, 280], // at the end of the column
      [200, 280],
    ]) {
      button.focus({ preventScroll: true });
      column().scrollTop = from;
      const restore = new PlaceKeeper(window_).turn();
      button.blur();
      restore(false);
      expect(column().scrollTop).toBe(to);
      expect(document.activeElement).toBe(button);
    }
    expect(host.scrollTop).toBe(0);
  });

  it('takes a copy control above the view down to the scroll padding', () => {
    const button = addCopyControl('extra-top');
    column().prepend(button.parentElement!);
    button.focus({ preventScroll: true });
    column().scrollTop = 100;
    new PlaceKeeper(window_).turn()(false);
    expect(column().scrollTop).toBe(0);
    expect(document.activeElement).toBe(button);
  });

  it('leaves focus alone on a copy control outside the window', () => {
    const outside = addCopyControl();
    document.body.appendChild(outside.parentElement!);
    outside.focus();
    const restore = new PlaceKeeper(window_).turn();
    outside.blur();
    restore(true);
    expect(document.activeElement).not.toBe(outside);
    expect(column().scrollTop).toBe(0); // the tab is in view already, and as central as it gets
    outside.parentElement!.remove();
  });

  it('goes on to the tab when the focused copy control is gone after the turn', () => {
    const button = addCopyControl();
    column().scrollTop = 0;
    const restore = new PlaceKeeper(window_).turn();
    button.parentElement!.remove();
    column().scrollTop = 150;
    restore(true);
    expect(column().scrollTop).toBe(0);
  });

  it('centres the tab being read when it was in view before the turn', () => {
    column().insertAdjacentHTML('afterbegin', '<div style="height: 300px"></div>');
    // The tab starts 300 px down; the middle of the 180 px under the padding is 110 px down.
    expect(turned(new PlaceKeeper(window_), 220, 0, true)).toBe(210);
  });

  it('centres the tab when the reader never moved', () => {
    column().insertAdjacentHTML('afterbegin', '<div style="height: 300px"></div>');
    new PlaceKeeper(window_).turn()(true);
    expect(column().scrollTop).toBe(210);
  });

  it('keeps the first row in view when the tab was out of it', () => {
    // Row 4 starts 200 px down the column, the first whole one below the padding.
    expect(turned(new PlaceKeeper(window_), 180, 0, true)).toBe(180);
    expect(below('#r4')).toBe(20);
  });

  for (const [what, from, visible] of [
    ['cut by the top edge', 190, 'r5'],
    ['a pixel above the edge', 181, 'r4'],
  ] as const) {
    it(`takes the next whole row when one is ${what}`, () => {
      const keeper = new PlaceKeeper(window_);
      const offset = turnedOffset(keeper, from, visible);
      expect(below('#' + visible)).toBe(offset);
    });
  }

  /** Turns from `from` and answers how far down `row` was drawn before. */
  function turnedOffset(keeper: PlaceKeeper, from: number, row: string): number {
    column().scrollTop = from;
    const offset = below('#' + row);
    turned(keeper, from, 0, false);
    return offset;
  }

  it('keeps the place of a tab that is in view while nothing is being read', () => {
    column().insertAdjacentHTML('afterbegin', '<div style="height: 100px"></div>');
    expect(turned(new PlaceKeeper(window_), 60, 0, false)).toBe(60);
  });

  it('leaves the column alone when the reader is at its start', () => {
    column().insertAdjacentHTML('afterbegin', '<div style="height: 300px"></div>');
    expect(turned(new PlaceKeeper(window_), 0, 30, true)).toBe(30);
  });

  it('leaves the column alone when the layout did not turn', () => {
    expect(turned(new PlaceKeeper(window_), 180, 30, null)).toBe(30);
  });

  it('keeps the whole row in a shorter view', () => {
    // A 200 px block reaches from above the view down to the first row, 160 px below its top.
    at('p').insertAdjacentHTML('beforebegin', '<div style="height: 200px"></div>');
    const keeper = new PlaceKeeper(window_);
    column().scrollTop = 60;
    keeper.look();
    const restore = keeper.turn();
    column().style.height = '100px';
    column().scrollTop = 0;
    restore(false);
    // 80 px show under the padding, so the 40 px row goes no lower than 40 px into them.
    expect(below('#r0')).toBe(60);
  });

  it('turns back to the same row after the other layout could not reach it', () => {
    const keeper = new PlaceKeeper(window_);
    expect(turned(keeper, 220, 0, false)).toBe(220);
    // The other layout is too tall to scroll that far, and reports its own scroll.
    const restore = keeper.turn();
    column().style.height = '420px';
    restore(false);
    const clamped = column().scrollTop;
    keeper.scrolled();
    column().style.height = '200px';
    const back = keeper.turn();
    column().scrollTop = 0;
    back(false);
    expect(clamped).toBeLessThan(220);
    expect(column().scrollTop).toBe(220);
  });

  it('notes a new place once the reader moves on from where a turn left them', () => {
    const keeper = new PlaceKeeper(window_);
    turned(keeper, 180, 0, false);
    column().scrollTop = 220;
    keeper.scrolled();
    const restore = keeper.turn();
    column().scrollTop = 0;
    restore(false);
    expect(column().scrollTop).toBe(220);
  });

  it('notes nothing between the resize and the drawn layout', () => {
    const keeper = new PlaceKeeper(window_);
    column().scrollTop = 180;
    keeper.look();
    const restore = keeper.turn();
    column().scrollTop = 0; // the browser clamps it
    keeper.scrolled();
    restore(false);
    expect(column().scrollTop).toBe(180);
  });

  it('takes the next noted row when the first is no longer drawn', () => {
    const keeper = new PlaceKeeper(window_);
    column().scrollTop = 180;
    keeper.look();
    const restore = keeper.turn();
    at('#r4').style.display = 'none';
    column().scrollTop = 0;
    restore(false);
    expect(below('#r5')).toBe(60);
  });

  it('passes over a row that no longer sits in a scroller', () => {
    const keeper = new PlaceKeeper(window_);
    column().scrollTop = 180;
    keeper.look();
    const restore = keeper.turn();
    host.appendChild(at('#r4'));
    column().scrollTop = 0;
    restore(false);
    expect(below('#r5')).toBe(60);
    expect(host.scrollTop).toBe(0);
  });

  it('scrolls nothing for a tab outside every scroller', () => {
    column().style.overflowY = 'visible';
    new PlaceKeeper(window_).turn()(true);
    expect(column().scrollTop).toBe(0);
    expect(host.scrollTop).toBe(0);
  });

  it('does nothing without a selected tab', () => {
    at('[role="tab"]').remove();
    expect(turned(new PlaceKeeper(window_), 30, 30, true)).toBe(30);
  });

  it('keeps a place when nothing at all has focus', () => {
    const nowhere = { ownerDocument: { activeElement: null } } as unknown as HTMLElement;
    expect(() => new PlaceKeeper(nowhere).turn()).not.toThrow();
  });

  /** 300 rows of ten cells after the first ten, as a card with many printings has. */
  function addPrintings(): void {
    const cells = '<span style="display: block; height: 4px"></span>'.repeat(10);
    column().lastElementChild!.insertAdjacentHTML(
      'beforeend',
      `<div style="height: 40px">${cells}</div>`.repeat(300),
    );
  }

  it('measures a long list row by row, and the cells of the rows in view only', () => {
    addPrintings();
    column().scrollTop = 6000;
    const measured = spyOn(Element.prototype, 'getBoundingClientRect').and.callThrough();
    new PlaceKeeper(window_).look();
    // 310 rows and some 60 cells, of 3,300 elements.
    expect(measured.calls.count()).toBeLessThan(420);
  });

  it('finds a row inside a box that is not drawn itself', () => {
    const section = column().lastElementChild as HTMLElement;
    section.style.display = 'contents';
    expect(turned(new PlaceKeeper(window_), 180, 0, false)).toBe(180);
  });

  it('notes the place a few times a second during a scroll, and once more at its end', () => {
    jasmine.clock().install();
    try {
      const keeper = new PlaceKeeper(host);
      keeper.watch();
      const look = spyOn(keeper, 'look').and.callThrough();
      for (let i = 0; i < 60; i++) {
        column().scrollTop = 100 + i;
        column().dispatchEvent(new Event('scroll'));
        jasmine.clock().tick(10);
      }
      expect(look.calls.count()).toBeGreaterThan(1);
      expect(look.calls.count()).toBeLessThanOrEqual(6);
      column().scrollTop = 180;
      column().dispatchEvent(new Event('scroll'));
      jasmine.clock().tick(200);
      const restore = keeper.turn();
      column().scrollTop = 0;
      restore(false);
      expect(column().scrollTop).toBe(180);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('notes the first scroll at once, as a tap that scrolls can come right before a turn', () => {
    const keeper = new PlaceKeeper(host);
    keeper.watch();
    column().scrollTop = 180;
    column().dispatchEvent(new Event('scroll'));
    const restore = keeper.turn();
    column().scrollTop = 0;
    restore(false);
    expect(column().scrollTop).toBe(180);
  });

  for (const type of ['scroll', 'click', 'keyup']) {
    it(`notes the place on a ${type} inside the window`, fakeAsync(() => {
      const keeper = new PlaceKeeper(host);
      keeper.watch();
      column().scrollTop = 260;
      column().dispatchEvent(new Event('scroll'));
      // Stay in one browser turn. A real scroll report cannot stand in for a click or key,
      // and a delayed frame cannot leave a window-wide scroll blocker behind (#1108).
      if (type === 'scroll') {
        column().scrollTop = 180;
        column().dispatchEvent(new Event('scroll'));
        flush(); // the trailing note and its throttle
      } else {
        // A control that stops its own event must not keep the keeper from hearing it.
        const row = at('#r7');
        row.addEventListener(type, (e) => e.stopPropagation());
        // A click as a reader's first one: a confirm dialog's double-click guard, left armed
        // by an earlier test, drops a click with no `detail`.
        row.dispatchEvent(
          type === 'click'
            ? new MouseEvent(type, { bubbles: true, detail: 1 })
            : new Event(type, { bubbles: true }),
        );
        column().scrollTop = 180; // the click or key changes the layout before the next frame
        tick(16);
        flush(); // the initial scroll throttle
      }
      const restore = keeper.turn();
      column().scrollTop = 0;
      restore(false);
      expect(column().scrollTop).toBe(180);
    }));
  }
});
