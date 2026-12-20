import { expect, test, type Page } from '@playwright/test';
import { openAddCardsPanel } from './support/add-cards-panel';

// MtgEngine#514: with the Add Cards panel open at 1280 px and 200% text, the collection search
// field was 213 px wide and its placeholder was cut to "Se…" (DejaVu Sans, CI's system font) or
// "Sear…", while the row held the field, Filters, View and Select on one line. The field's
// placeholder is measured against its content box, so a font or text size that changes the
// width of the words changes the verdict, not a hard-coded pixel count.

const DEJAVU = '"DejaVu Sans", sans-serif';
const WIDTHS = [1024, 1100, 1200, 1280, 1366, 1440, 1551, 1920];

/** The search field's placeholder against its text room, and the toolbar's edges. */
function measure(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('app-card-grid-filters')!;
    const input = bar.querySelector<HTMLInputElement>('app-binder-search .filter-input')!;
    const style = getComputedStyle(input);
    const canvas = document.createElement('canvas').getContext('2d')!;
    // The placeholder is drawn at weight 400, not the field's own.
    canvas.font = `400 ${style.fontSize} ${style.fontFamily}`;
    const box = input.getBoundingClientRect();
    const room =
      box.width -
      ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
        .map((side) => parseFloat(style[side as 'paddingLeft']))
        .reduce((sum, px) => sum + px, 0);
    const toggles = Array.from(bar.querySelectorAll<HTMLElement>('.search-mode')).map((t) =>
      t.getBoundingClientRect(),
    );
    const controls = Array.from(
      bar.querySelectorAll<HTMLElement>('.filters-trigger, .collection-select'),
    ).map((c) => c.getBoundingClientRect());
    return {
      placeholder: input.placeholder,
      text: canvas.measureText(input.placeholder).width,
      room,
      fieldRight: box.right,
      togglesRight: Math.max(...toggles.map((t) => t.right)),
      toggleCount: toggles.length,
      controlsRight: Math.max(...controls.map((c) => c.right)),
      barRight: bar.getBoundingClientRect().right,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

type Reading = Awaited<ReturnType<typeof measure>>;

function expectRead(m: Reading, where: string) {
  expect.soft(m.toggleCount, `search toggles drawn ${where}`).toBe(3);
  expect
    .soft(m.text, `"${m.placeholder}" needs ${m.text}px, the field has ${m.room}px ${where}`)
    .toBeLessThanOrEqual(m.room);
  expect
    .soft(m.togglesRight, `toggles inside the field ${where}`)
    .toBeLessThanOrEqual(m.fieldRight);
  expect.soft(m.controlsRight, `controls inside the bar ${where}`).toBeLessThanOrEqual(m.barRight);
  expect.soft(m.overflow, `horizontal overflow ${where}`).toBeLessThanOrEqual(0);
}

for (const [label, font, scale] of [
  ['DejaVu Sans at 200% text', DEJAVU, '2'],
  ['the system font at 200% text', null, '2'],
  ['DejaVu Sans at 100% text', DEJAVU, '1'],
  ['the system font at 100% text', null, '1'],
] as const) {
  test(`the collection search placeholder is read in full beside the Add Cards panel at 1280 px (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one project owns the 1280 px claim');
    await openAddCardsPanel(page, context, { font, scale });
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
    );
    expectRead(await measure(page), 'with the panel open at 1280');
  });

  test(`the collection search placeholder is read in full from 1024 to 1920 px (${label})`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'one project sweeps the widths itself');
    await openAddCardsPanel(page, context, { font, scale });
    await page.getByRole('button', { name: 'Close', exact: true }).first().click();
    await expect(page.locator('app-card-search-panel.is-open')).toHaveCount(0);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      expectRead(await measure(page), `at ${width}`);
    }
  });
}
