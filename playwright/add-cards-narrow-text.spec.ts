import { expect, test } from '@playwright/test';
import { noUnansweredApi } from './support/open-route';
import { openAddCardsPanel } from './support/add-cards-panel';
import { resize } from './support/sweep';

// The Add Cards panel's search field and language row, measured at the widths and text sizes
// where they gave way.
// - MtgEngine#495: the "Add or remove copies in" row keeps the panel's side inset: the same left
//   edge as the search field, and no edge past it. It once ran from x=0 to the panel's right
//   edge at 375.
// - MtgEngine#507: at 320 px with 200% text in DejaVu Sans (CI's system font) the search
//   placeholder was cut to "Search c".
// - MtgEngine#508: the same row's label left the single word "in" alone on its second line.

const WIDTHS = [
  320, 340, 360, 375, 380, 400, 414, 420, 440, 460, 480, 500, 520, 540, 560, 580, 600, 620, 639,
  640, 700, 768, 900, 1024, 1280, 1920,
];
const DEJAVU = '"DejaVu Sans", sans-serif';

for (const [label, font, scale, offline] of [
  ['default type', null, '1', false],
  ['DejaVu Sans at 100% text', DEJAVU, '1', false],
  ['DejaVu Sans at 200% text', DEJAVU, '2', false],
  ['system font at 200% text', null, '2', false],
  ['offline, after a search', null, '1', true],
] as const) {
  test(`the Add Cards panel's search field and language row hold their edges and words (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'one project sweeps the widths itself');
    const { pane, api } = await openAddCardsPanel(page, context, { font, scale });
    if (offline) {
      await context.route(/\/api\/cards\/search|\/api\/cards\?/, (r) =>
        r.abort('internetdisconnected'),
      );
      await page.evaluate(() => {
        Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false });
        window.dispatchEvent(new Event('offline'));
      });
      await pane.locator('.search-input').fill('Lightning');
      await expect(page.getByRole('status').filter({ hasText: /offline/ })).toBeVisible();
    }

    for (const width of WIDTHS) {
      await resize(page, { width, height: 667 });
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      const m = await pane.evaluate((el) => {
        const edges = (e: Element) => {
          const r = e.getBoundingClientRect();
          return { left: r.left, right: r.right };
        };
        const input = el.querySelector<HTMLInputElement>('.search-input')!;
        const select = el.querySelector('app-copy-language-picker app-select-menu')!;
        const label = el.querySelector('app-copy-language-picker .copy-language-label')!;
        const style = getComputedStyle(input);
        const canvas = document.createElement('canvas').getContext('2d')!;
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room =
          input.getBoundingClientRect().width -
          ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
            .map((side) => parseFloat(style[side as 'paddingLeft']))
            .reduce((sum, px) => sum + px, 0);

        // Each word of the label is boxed; the words sharing the last box row are its last line.
        const text = label.firstChild as Text;
        const words = [...text.data.matchAll(/\S+/g)].map((w) => {
          const range = document.createRange();
          range.setStart(text, w.index!);
          range.setEnd(text, w.index! + w[0].length);
          return Math.round(range.getBoundingClientRect().top);
        });
        const lastLine = Math.max(...words);
        return {
          label: edges(label),
          select: edges(select),
          field: edges(input),
          labelClipped: label.scrollWidth > label.clientWidth,
          placeholder: canvas.measureText(input.placeholder).width,
          room,
          wordsOnLastLine: words.filter((top) => top === lastLine).length,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(m.label.left, `label left at ${width}`).toBeCloseTo(m.field.left, 0);
      expect(m.select.right, `select right at ${width}`).toBeLessThanOrEqual(m.field.right + 0.5);
      expect(m.labelClipped, `label clipped at ${width}`).toBe(false);
      expect
        .soft(m.placeholder, `placeholder width against the field's text room at ${width}`)
        .toBeLessThanOrEqual(m.room);
      expect
        .soft(m.wordsOnLastLine, `words on the label's last line at ${width}`)
        .toBeGreaterThan(1);
      expect(m.overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);
    }
    if (!offline) noUnansweredApi(api);
  });
}
