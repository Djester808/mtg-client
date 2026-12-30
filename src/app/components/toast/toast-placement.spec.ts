import { covered, toastObstacles } from './toast-placement';

describe('toastObstacles (MtgEngine#1112)', () => {
  let dialog: HTMLElement;

  beforeEach(() => {
    dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML =
      '<div data-toast-keep><button style="width: 40px; height: 20px">+</button></div>' +
      '<button style="width: 30px; height: 10px">Other</button>';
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
});

describe('covered (MtgEngine#1066)', () => {
  const box = new DOMRect(0, 0, 100, 100);

  it('counts only the shared area, times the obstacle’s weight', () => {
    expect(covered(box, [[new DOMRect(60, 50, 100, 100), 3]])).toBe(40 * 50 * 3);
  });

  it('counts nothing for an obstacle beside the box, level with it or above it', () => {
    expect(covered(box, [[new DOMRect(200, 0, 50, 100), 3]])).toBe(0);
    expect(covered(box, [[new DOMRect(0, 200, 100, 50), 3]])).toBe(0);
  });
});
