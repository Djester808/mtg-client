import { placeKeeper } from './card-modal-place';
import { startingFinish } from './card-modal-price.pipe';

describe('placeKeeper', () => {
  let window_: HTMLElement;
  let host: HTMLElement;

  beforeEach(() => {
    window_ = document.createElement('div');
    window_.innerHTML = `
      <div style="height: 100px; overflow: hidden">
        <div style="height: 50px"></div>
        <div class="modal-info-col" style="height: 200px; overflow-y: auto; scroll-padding-top: 20px">
          <div style="height: 300px"></div>
          <div extra style="height: 40px"><button style="height: 40px">Add</button></div>
          <div style="height: 300px"></div>
        </div>
      </div>`;
    host = window_.firstElementChild as HTMLElement;
    document.body.appendChild(window_);
  });

  afterEach(() => window_.remove());

  const column = () => host.querySelector<HTMLElement>('.modal-info-col')!;

  /** Focuses the copy control, scrolls its column to `from` and answers where it ends up. */
  function keptFrom(from: number): number {
    const button = host.querySelector('button')!;
    button.focus({ preventScroll: true });
    const restore = placeKeeper(window_);
    button.blur();
    column().scrollTop = from;
    restore(false);
    expect(document.activeElement).toBe(button);
    return column().scrollTop;
  }

  it('brings a focused copy control to the nearer edge of its column, below any padding', () => {
    expect(keptFrom(0)).toBe(140); // under the view: its bottom meets the column's
    expect(keptFrom(400)).toBe(280); // over it: its top stops 20px down, at the scroll padding
    expect(keptFrom(200)).toBe(200); // already in view
  });

  it('never scrolls a clipped box around the column', () => {
    keptFrom(0);
    expect(host.scrollTop).toBe(0);
  });
});

describe('startingFinish', () => {
  it('takes a finish the printing comes in when nothing is held or priced', () => {
    expect(startingFinish(null, ['etched'], null, null)).toBe('etched');
    expect(startingFinish('foil', ['etched'], null, null)).toBe('etched');
    expect(startingFinish(null, [], null, null)).toBe('nonfoil');
    expect(startingFinish(null, null, null, null)).toBe('nonfoil');
  });
});
