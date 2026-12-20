import { expect, test } from '@playwright/test';
import { openAddCardsPanel } from './support/add-cards-panel';

// MtgEngine#507 and #508: at 320 px with 200% text in DejaVu Sans (CI's system font) the Add
// Cards panel's search placeholder was cut to "Search c", and the language row's label left
// the single word "in" alone on its second line.

const WIDTHS = [320, 375, 1280];

for (const [label, font, scale] of [
  ['default type', null, '1'],
  ['DejaVu Sans at 100% text', '"DejaVu Sans", sans-serif', '1'],
  ['DejaVu Sans at 200% text', '"DejaVu Sans", sans-serif', '2'],
  ['system font at 200% text', null, '2'],
] as const) {
  test(`the Add Cards panel's placeholder is read whole and its label never strands a word (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'se-375', 'one project sweeps the widths itself');
    const pane = await openAddCardsPanel(page, context, { font, scale });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 568 });
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      const m = await pane.evaluate((el) => {
        const input = el.querySelector<HTMLInputElement>('.search-input')!;
        const style = getComputedStyle(input);
        const canvas = document.createElement('canvas').getContext('2d')!;
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room =
          input.getBoundingClientRect().width -
          ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
            .map((side) => parseFloat(style[side as 'paddingLeft']))
            .reduce((sum, px) => sum + px, 0);

        // Each word of the label is boxed; the words sharing the last box row are its last line.
        const text = el.querySelector('app-copy-language-picker .copy-language-label')!
          .firstChild as Text;
        const words = [...text.data.matchAll(/\S+/g)].map((w) => {
          const range = document.createRange();
          range.setStart(text, w.index!);
          range.setEnd(text, w.index! + w[0].length);
          return Math.round(range.getBoundingClientRect().top);
        });
        const lastLine = Math.max(...words);
        return {
          placeholder: canvas.measureText(input.placeholder).width,
          room,
          wordsOnLastLine: words.filter((top) => top === lastLine).length,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect
        .soft(m.placeholder, `placeholder width against the field's text room at ${width}`)
        .toBeLessThanOrEqual(m.room);
      expect
        .soft(m.wordsOnLastLine, `words on the label's last line at ${width}`)
        .toBeGreaterThan(1);
      expect(m.overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);
    }
  });
}
