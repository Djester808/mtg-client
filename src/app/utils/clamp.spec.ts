import { clamp } from './clamp';

describe('clamp', () => {
  it('raises a value below the range to the minimum', () => {
    expect(clamp(-3, 0, 10)).toBe(0);
  });

  it('lowers a value above the range to the maximum', () => {
    expect(clamp(14, 0, 10)).toBe(10);
  });

  it('keeps a value inside the range, including both edges', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(0, 0, 10)).toBe(0);
    expect(clamp(10, 0, 10)).toBe(10);
  });

  it('keeps the edges exact when the range is not zero-based', () => {
    expect(clamp(3, 3, 8)).toBe(3);
    expect(clamp(8, 3, 8)).toBe(8);
  });
});
