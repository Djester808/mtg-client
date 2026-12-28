import { placeKeeper } from './card-modal-place';

describe('placeKeeper', () => {
  let window_: HTMLElement;
  let host: HTMLElement;

  // The host clips its overflow, as the window does, so a script can still scroll it. The
  // selected tab sits in a box that scrolls but is not one of the window's scrollers, as the
  // tab strip does.
  beforeEach(() => {
    window_ = document.createElement('div');
    window_.innerHTML = `
      <div style="height: 100px; overflow: hidden">
        <div style="height: 50px"></div>
        <div class="modal-info-col" style="height: 200px; overflow-y: auto; scroll-padding-top: 20px">
          <div style="height: 300px"></div>
          <div extra style="height: 40px"><button style="display: block; height: 40px">Add</button></div>
          <div style="height: 40px; overflow-y: auto">
            <div role="tab" aria-selected="true" style="height: 40px">Prices</div>
          </div>
          <div style="height: 300px"></div>
        </div>
      </div>`;
    host = window_.firstElementChild as HTMLElement;
    document.body.appendChild(window_);
  });

  afterEach(() => window_.remove());

  const column = () => host.querySelector<HTMLElement>('.modal-info-col')!;

  /** Keeps the place, scrolls the column to `from`, restores, and answers where it ends up. */
  function keptFrom(from: number, reading: boolean): number {
    const restore = placeKeeper(window_);
    (document.activeElement as HTMLElement).blur();
    column().scrollTop = from;
    restore(reading);
    return column().scrollTop;
  }

  function focusAdd(): HTMLButtonElement {
    const button = host.querySelector('button')!;
    button.focus({ preventScroll: true });
    return button;
  }

  it('brings a focused copy control to the nearer edge of its column, below any padding', () => {
    for (const [from, to] of [
      [0, 140], // under the view: its bottom meets the column's
      [400, 280], // over it: its top stops 20px down, at the scroll padding
      [200, 200], // already in view
    ]) {
      const button = focusAdd();
      expect(keptFrom(from, false)).toBe(to);
      expect(document.activeElement).toBe(button);
    }
  });

  it('never scrolls a clipped box around the column', () => {
    focusAdd();
    keptFrom(0, false);
    expect(host.scrollTop).toBe(0);
  });

  it('centres the tab being read below the scroll padding, past a box that is no scroller', () => {
    // The tab starts 340px down; the middle of the 180px under the padding is 110px down.
    expect(keptFrom(0, true)).toBe(250);
  });

  it('leaves the column alone when nothing is being read', () => {
    expect(keptFrom(30, false)).toBe(30);
  });

  it('scrolls nothing for a tab outside every scroller', () => {
    column().style.overflowY = 'visible';
    keptFrom(0, true);
    expect(host.scrollTop).toBe(0);
  });

  it('does nothing without a selected tab', () => {
    host.querySelector('[role="tab"]')!.remove();
    expect(keptFrom(30, true)).toBe(30);
  });

  it('keeps a place when nothing at all has focus', () => {
    const nowhere = { ownerDocument: { activeElement: null } } as unknown as HTMLElement;
    expect(() => placeKeeper(nowhere)).not.toThrow();
  });
});
