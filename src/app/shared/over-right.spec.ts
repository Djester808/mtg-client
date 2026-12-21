import { overRight } from './over-right';

describe('overRight', () => {
  let pane: HTMLElement;
  let cell: HTMLElement;
  let bar: HTMLElement;

  /** A 60 px bar at `left`, in a cell that shows it, in a pane whose right side is at 300 px. */
  beforeEach(() => {
    pane = document.createElement('div');
    pane.style.cssText = 'position: fixed; left: 100px; top: 0; width: 200px; height: 50px;';
    cell = pane.appendChild(document.createElement('div'));
    cell.style.cssText = 'position: absolute; inset: 0;';
    bar = cell.appendChild(document.createElement('div'));
    bar.style.cssText = 'position: absolute; top: 0; width: 60px; height: 10px;';
    document.body.appendChild(pane);
  });

  afterEach(() => pane.remove());

  it('is how far an element runs past the nearest box that cuts it', () => {
    pane.style.overflow = 'hidden';
    bar.style.left = '165px';
    expect(overRight(bar, cell)).toBe(25);
  });

  it('is 0 for an element with room to spare, and for one that just fits', () => {
    pane.style.overflow = 'hidden';
    bar.style.left = '20px';
    expect(overRight(bar, cell)).toBe(0);
    bar.style.left = '140px';
    expect(overRight(bar, cell)).toBe(0);
  });

  it('lets an element run past a box that cuts nothing, up to the edge of the page', () => {
    bar.style.left = '165px';
    expect(overRight(bar, cell)).toBe(0);
    pane.style.left = `${document.documentElement.clientWidth - 200}px`;
    expect(overRight(bar, cell)).toBe(25);
  });

  it('starts from the given ancestor: a box inside it does not count', () => {
    cell.style.overflow = 'hidden';
    bar.style.left = '165px';
    expect(overRight(bar, cell)).toBe(25);
    expect(overRight(bar, pane)).toBe(0);
  });
});
