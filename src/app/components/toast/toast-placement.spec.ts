import { covered } from './toast-placement';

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
