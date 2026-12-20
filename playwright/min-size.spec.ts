import { expect, test } from '@playwright/test';
import { expectAtLeastPx } from './support/min-size';

// The size helper behind every `>= 36` / `>= 44` floor in this folder (MtgEngine#465). It needs
// no page, so one project is enough.
test.describe('expectAtLeastPx', () => {
  test.beforeEach(({ browserName }, info) => {
    test.skip(
      browserName !== 'chromium' || info.project.name !== 'desktop-1280',
      'no page: one project is enough',
    );
  });

  test('passes a control laid out at 35.99997 px against a 36 px floor', () => {
    expectAtLeastPx(35.99997, 36);
    expectAtLeastPx(35.999969482421875, 36);
  });

  test('passes a control at exactly the floor and above it', () => {
    expectAtLeastPx(36, 36);
    expectAtLeastPx(44.5, 44);
  });

  test('still fails a control a whole pixel short', () => {
    expect(() => expectAtLeastPx(35, 36)).toThrow();
    expect(() => expectAtLeastPx(43.5, 44)).toThrow();
  });

  test('fails a control just past the sub-pixel allowance', () => {
    expect(() => expectAtLeastPx(35.98, 36)).toThrow();
  });
});
