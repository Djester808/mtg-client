import { expect, test } from '@playwright/test';
import { openSerraAngel } from './support/serra-angel';

// MtgEngine#464: after #418 the card modal's buttons, tabs and section titles were sentence
// case, while its other labels kept the old 8-12 px caps with tracking. One role now: the
// caption (`ctl-caption`, the control label at the 12 px type floor), in sentence case.

/**
 * Each label the caption role covers, the tab it shows on and how many the data draws.
 * `whole`: a key beside its value, kept on one line at any text size.
 * `capped`: over a thumb that keeps its width, so it grows only as far as the thumb holds it.
 */
const LABELS = [
  { tab: 'Details', selector: '.modal-drag-name', count: 1 },
  { tab: 'Details', selector: '.modal-mv-label', count: 1 },
  { tab: 'Details', selector: '.modal-kw-chip', count: 2 },
  { tab: 'Details', selector: '.legal-chip-label', count: 12 },
  { tab: 'Details', selector: '.chip-viewing-banner', count: 1, whole: true, capped: true },
  { tab: 'Details', selector: '.chip-owned-banner', count: 2, whole: true, capped: true },
  { tab: 'Prices', selector: '.owned-label', count: 3, whole: true },
  { tab: 'Prices', selector: '.prices-header', count: 3 },
  { tab: 'Prices', selector: '.price-cell-label', count: 2, whole: true },
];

// The collection draws no cards at a landscape phone's height, so there is none to open
// (MtgEngine#534).
test.skip(({ viewport }) => viewport!.height < 400, 'MtgEngine#534');

for (const scale of [1, 2]) {
  test(`card modal labels share the sentence-case caption at ${scale * 100}% text`, async ({
    page,
    context,
  }) => {
    await openSerraAngel(page, context);
    await page.evaluate(
      (s) => document.documentElement.style.setProperty('--text-scale', String(s)),
      scale,
    );
    const modal = page.locator('.card-modal');
    // The caption is the control label's face; a tab wears the control label.
    const face = await modal
      .getByRole('tab', { name: 'Details', exact: true })
      .evaluate((t) => getComputedStyle(t).fontFamily);
    for (const { tab, selector, count, whole, capped } of LABELS) {
      await modal.getByRole('tab', { name: tab, exact: true }).click();
      const labels = modal.locator(selector);
      await expect(labels, selector).toHaveCount(count);
      const styles = await labels.evaluateAll((all) =>
        all.map((e) => {
          const s = getComputedStyle(e);
          // Lines of text: a fragment that starts below every one before it opens a line.
          const range = document.createRange();
          range.selectNodeContents(e);
          let lines = 0;
          let bottom = -Infinity;
          for (const r of Array.from(range.getClientRects()).sort((a, b) => a.top - b.top)) {
            if (r.top >= bottom - 2) lines++;
            bottom = Math.max(bottom, r.bottom);
          }
          return {
            text: e.textContent!.trim(),
            transform: s.textTransform,
            tracking: s.letterSpacing,
            size: parseFloat(s.fontSize),
            weight: s.fontWeight,
            family: s.fontFamily,
            clipped: e.scrollWidth > e.clientWidth,
            lines,
          };
        }),
      );
      for (const style of styles) {
        const what = `${selector} "${style.text}"`;
        // Soft, so one run names every label that is off, not only the first.
        expect.soft(style.transform, what).toBe('none');
        expect.soft(style.tracking, what).toBe('normal');
        expect.soft(style.weight, what).toBe('600');
        expect.soft(style.family, what).toBe(face);
        if (whole) {
          expect.soft(style.clipped, what + ' clipped').toBe(false);
          expect.soft(style.lines, what + ' lines').toBe(1);
        }
        if (!capped) {
          expect.soft(style.size, what).toBeCloseTo(12 * scale, 1);
          continue;
        }
        // Never under the 12 px floor, and larger with larger text.
        expect.soft(style.size, what).toBeGreaterThanOrEqual(12);
        expect.soft(style.size, what).toBeLessThanOrEqual(12 * scale);
        if (scale > 1) expect.soft(style.size, what + ' grows').toBeGreaterThan(12);
      }
    }
  });
}
