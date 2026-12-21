import type { Page } from '@playwright/test';
import { capture, expect, fonts, openRoute, sweep, test } from './support/kit';

// The seat sheet's rule references (MtgEngine#629). At large text "CR 704.5c" broke after "CR":
// "CR" ended the title line and "704.5c" sat alone on the next, and the references inside the
// notes ("(CR 702.90b)") split the same way. A reference may move to the next line, but whole.

const LIFE_COUNTER = { id: 'life-counter', path: '/tools/life-counter', ready: '.setup' };

/** The phone floor and the SE, a phone sideways, desktop, and forced colours at the SE. */
const SIZES: Record<string, (number | { width: number; height: number })[]> = {
  'se-375': [320, 375],
  'phone-landscape': [{ width: 667, height: 375 }],
  'desktop-1280': [1280],
  'forced-colors': [320, 375],
};

/**
 * Every "CR <number>" drawn in the open sheet tab, with the lines it is drawn on. A reference
 * split across text nodes ("CR" in one, the number in the next) is not one this sheet writes.
 */
function ruleRefLines(page: Page): Promise<{ text: string; lines: number }[]> {
  return page.locator('app-seat-sheet .sheet-body').evaluate((body) => {
    const found: { text: string; lines: number }[] = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of node.textContent!.matchAll(/CR\s+\d+(\.\d+[a-z]?)?/g)) {
        const range = document.createRange();
        range.setStart(node, match.index!);
        range.setEnd(node, match.index! + match[0].length);
        const tops = new Set(
          Array.from(range.getClientRects())
            .filter((r) => r.width > 0)
            .map((r) => Math.round(r.top)),
        );
        found.push({ text: match[0], lines: tops.size });
      }
    }
    return found;
  });
}

test('every rule reference in the seat sheet stays on one line, at 100%, 160% and 200% text', async ({
  page,
  context,
}, info) => {
  const sizes = SIZES[info.project.name];
  test.skip(!sizes, 'the phone floor, the SE, a phone sideways, desktop and forced colours');
  await openRoute(page, context, LIFE_COUNTER);
  await fonts(page, 'dejavu');
  await page.locator('.setup .primary-btn').click();
  await page.locator('.seat-menu').first().click();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText(['Counters', 'Commander', 'Seat'], { ignoreCase: true });
  // Every size is measured even after one fails, so a run names all of them.
  const failures: string[] = [];
  await sweep(page, {
    widths: sizes,
    scales: [1, 1.6, 2],
    each: async ({ width, height, scale, where }) => {
      for (const tab of await tabs.all()) {
        await tab.click();
        const name = (await tab.textContent())!.trim();
        await capture(page, `seat-sheet-rule-refs-${name}-${width}x${height}-x${scale}`);
        const refs = await ruleRefLines(page);
        if (refs.length === 0) failures.push(`${name} tab shows no rule reference, ${where}`);
        for (const ref of refs)
          if (ref.lines !== 1)
            failures.push(`${name} tab: "${ref.text}" runs over ${ref.lines} lines, ${where}`);
      }
      await tabs.nth(0).click();
    },
  });
  expect(failures.join('\n\n')).toBe('');
});
