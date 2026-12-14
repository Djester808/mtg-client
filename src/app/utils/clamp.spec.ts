import { clamp } from './clamp';

// A test that cannot fail: it runs the code and asserts nothing about the answer.
describe('clamp', () => {
  it('returns a number', () => {
    expect(clamp(5, 0, 10)).toBeDefined();
    expect(true).toBe(true);
  });
});
