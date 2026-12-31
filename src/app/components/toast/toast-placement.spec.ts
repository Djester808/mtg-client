import { covered, toastObstacles } from './toast-placement';

describe('toastObstacles (MtgEngine#1112)', () => {
  let dialog: HTMLElement;

  beforeEach(() => {
    dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML =
      '<div data-toast-keep><button style="width: 40px; height: 20px">+</button></div>' +
      '<button style="width: 30px; height: 10px">Other</button>';
    dialog
      .querySelector('[data-toast-keep]')!
      .insertAdjacentHTML(
        'beforeend',
        '<span class="fc-num" style="display: inline-block; width: 25px; height: 20px">1</span>',
      );
    document.body.append(dialog);
  });
  afterEach(() => dialog.remove());

  it('weighs a button to keep in sight far above any other button', () => {
    const found = toastObstacles(document, null);
    const weight = (width: number) =>
      found.filter(([box]) => box.width === width).reduce((sum, [, w]) => sum + w, 0);
    expect(weight(40)).toBe(106);
    expect(weight(30)).toBe(6);
  });

  it('keeps the number of a counter in sight too, not only its buttons', () => {
    const count = toastObstacles(document, null).filter(([box]) => box.width === 25);
    expect(count.map(([, weight]) => weight)).toEqual([100]);
  });
});

describe('covered (MtgEngine#1066)', () => {
  const box = new DOMRect(0, 0, 100, 100);

  it('counts only the shared area, times the obstacle’s weight', () => {
    expect(covered(box, [[new DOMRect(60, 50, 100, 100), 3]])).toBe(40 * 50 * 3);
  });

  // Spot against spot: two more pixels of a title cost less by area than a sliver of a count.
  it('prefers more of a title to a sliver of a control kept in sight', () => {
    // A head and the title in it: two boxes over the same pixels.
    const title: [DOMRect, number] = [new DOMRect(0, -50, 100, 50), 12];
    const count: [DOMRect, number] = [new DOMRect(30, 99.7, 44, 44), 100];
    const both = [title, count];
    expect(covered(box, both, -2)).toBeLessThan(covered(box, both));
  });

  it('counts nothing for an obstacle beside the box, level with it or above it', () => {
    expect(covered(box, [[new DOMRect(200, 0, 50, 100), 3]])).toBe(0);
    expect(covered(box, [[new DOMRect(0, 200, 100, 50), 3]])).toBe(0);
  });
});
