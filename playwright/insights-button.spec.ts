import type { Page } from '@playwright/test';
import binder from './fixtures/collection-detail.json';
import { capture, expect, fonts, openScreen, resize, settle, sweep, test } from './support/kit';

// MtgEngine#742: with the Insights panel open, its button wore the colours of a hovered button
// and nothing else, so it did not say the panel was on or that the same button closes it. Open
// is the accent tint and edge plus two shapes: the filled chart icon and a chevron that points
// up. Karma cannot see a pointer, a composited colour or a neighbour move, so they are measured
// here, on the real binder page.

const insights = (page: Page) => page.getByRole('button', { name: 'Insights', exact: true });
const panel = (page: Page) => page.getByRole('region', { name: 'Collection insights' });

test.beforeEach(({ page }) => page.route('**/value-history*', (r) => r.fulfill({ json: [] })));

/** How a header button is drawn: its colours laid over what is behind them, and its shapes. */
function look(page: Page, label: string) {
  return page.evaluate((label) => {
    const el = Array.from(document.querySelectorAll('.header-actions > button')).find(
      (b) => b.textContent!.replace(/\s+/g, ' ').trim() === label,
    )!;
    const ctx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
    const paint = (colours: string[]) => {
      ctx.clearRect(0, 0, 1, 1);
      for (const c of colours) {
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    const behind: string[] = [];
    for (let n = el.parentElement; n; n = n.parentElement)
      behind.unshift(getComputedStyle(n).backgroundColor);
    const s = getComputedStyle(el);
    const page = paint(behind);
    const fill = paint([...behind, s.backgroundColor]);
    const edge = paint([...behind, s.borderTopColor]);
    const text = paint([...behind, s.backgroundColor, s.color]);
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: number[], b: number[]) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const [icon, chevron] = Array.from(el.querySelectorAll('i'));
    const turn = chevron ? new DOMMatrix(getComputedStyle(chevron).transform) : null;
    return {
      fill: fill.join(' '),
      edge: edge.join(' '),
      glyph: getComputedStyle(icon, '::before').content,
      // A down chevron turned half way round points up.
      chevron: turn ? (turn.a < 0 ? 'up' : 'down') : 'none',
      labelRatio: ratio(text, fill),
      edgeRatio: ratio(edge, page),
    };
  }, label);
}

/** Every header button's box, to the hundredth of a pixel. */
const boxes = (page: Page) =>
  page.locator('app-collection-detail .detail-header button').evaluateAll((all) =>
    all
      .filter((b) => b.getClientRects().length)
      .map((b) => {
        const r = b.getBoundingClientRect();
        const at = [r.x, r.y, r.width, r.height].map((n) => n.toFixed(2)).join(' ');
        return `${b.getAttribute('aria-label') ?? b.textContent!.trim()}: ${at}`;
      }),
  );

for (const width of [375, 1280])
  test(`closed, hovered, open and hovered open are four looks at ${width} px, and open is not told by colour alone`, async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'a mouse, at both widths');
    await openScreen(page, context, 'binder');
    await resize(page, { width, height: 800 });
    const at = async (name: string) => {
      await settle(page);
      await capture(page, `${width}-${name}`, page.locator('.detail-header'));
      return look(page, 'Insights');
    };
    const away = () => page.mouse.move(1, 1);

    await away();
    const closed = await at('closed');
    await insights(page).hover();
    const closedHover = await at('closed-hover');
    await insights(page).click();
    await expect(panel(page)).toBeVisible();
    const openHover = await at('open-hover');
    await away();
    const open = await at('open');
    const primary = await look(page, 'Add cards');

    const fills = { closed, closedHover, open, openHover, primary };
    expect(
      new Set(Object.values(fills).map((l) => l.fill)).size,
      `five fills: ${JSON.stringify(fills)}`,
    ).toBe(5);
    expect(open.edge, 'the open edge is the accent, as on Add cards').toBe(primary.edge);
    expect(openHover.edge, 'and stays under the mouse').toBe(primary.edge);
    for (const l of [open, openHover]) {
      expect(l.edgeRatio, 'open edge on the page').toBeGreaterThanOrEqual(3);
      expect(l.labelRatio, 'open label on its fill').toBeGreaterThanOrEqual(4.5);
      expect(l.chevron).toBe('up');
      expect(l.glyph, 'the filled chart, not the outline').not.toBe(closed.glyph);
    }
    expect([closed.chevron, closedHover.chevron]).toEqual(['down', 'down']);
    expect(closedHover.glyph).toBe(closed.glyph);
  });

test('opens and closes from the keyboard, with the focus and its ring kept', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'a keyboard');
  await openScreen(page, context, 'binder');
  const closed = await look(page, 'Insights');
  const ring = () =>
    insights(page).evaluate((b) => {
      const s = getComputedStyle(b);
      return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
    });
  await page.getByRole('button', { name: 'Hide collection value' }).focus();
  await page.keyboard.press('Tab');
  await settle(page);
  const closedRing = await ring();
  expect(closedRing).toBe('solid 2px rgb(255, 255, 255) 2px');
  await capture(page, 'focus-closed', page.locator('.detail-header'));

  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await expect(insights(page)).toBeFocused();
  await settle(page);
  expect(await ring(), 'the same ring on the open button').toBe(closedRing);
  expect((await look(page, 'Insights')).chevron).toBe('up');
  await capture(page, 'focus-open', page.locator('.detail-header'));

  await page.keyboard.press('Space');
  await expect(panel(page)).toHaveCount(0);
  await expect(insights(page)).toBeFocused();
  await settle(page);
  expect(await look(page, 'Insights'), 'the closed look is back').toEqual(closed);
});

test('another binder starts closed, button and panel both, however it is reached', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280', "the page's state, not its layout");
  // The list's own two binders, told apart by name.
  await page.route('**/api/collections/*/query', (r) => {
    const id = r.request().url().split('/').at(-2)!;
    return r.fulfill({ json: { ...binder, id, name: id.endsWith('2') ? 'Bulk' : 'Binder' } });
  });
  await openScreen(page, context, 'binder');
  const closed = await look(page, 'Insights');
  const openInsights = async () => {
    await insights(page).click();
    await expect(panel(page)).toBeVisible();
  };
  const startsClosed = async (name: string) => {
    await expect(page.locator('.header-name')).toHaveText(name);
    await expect(page.locator('.card-wrap').first()).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await page.mouse.move(1, 1);
    await settle(page);
    expect(await look(page, 'Insights'), `${name} is drawn closed`).toEqual(closed);
  };

  await openInsights();
  await page.getByRole('button', { name: /Collections/ }).click();
  await page.getByRole('link', { name: 'Bulk', exact: true }).click();
  await startsClosed('Bulk');

  // Straight from one binder to the other, past the list between them.
  await openInsights();
  await page.evaluate(() => history.go(-2));
  await startsClosed('Binder');
});

test('the header holds still when Insights opens, at every size', async ({
  page,
  context,
}, info) => {
  test.skip(!['se-375', 'desktop-1280'].includes(info.project.name), 'a finger and a mouse');
  // Eight sizes, each opened, measured and closed.
  test.setTimeout(120_000);
  await openScreen(page, context, 'binder');
  await fonts(page, 'dejavu');
  await sweep(page, {
    widths: [320, 375, 640, 1280],
    scales: [1, 2],
    height: 800,
    each: async ({ where }) => {
      const header = page.locator('.detail-header');
      const before = await boxes(page);
      await capture(page, `closed-${where}`, header);
      await insights(page).click();
      await expect(panel(page)).toBeVisible();
      await page.mouse.move(1, 1);
      await settle(page);
      await capture(page, `open-${where}`, header);
      expect.soft(await boxes(page), `nothing moved at ${where}`).toEqual(before);

      const drawn = await insights(page).evaluate((b) => {
        const range = document.createRange();
        range.selectNodeContents(b);
        const text = range.getBoundingClientRect();
        const box = b.getBoundingClientRect();
        const caret = b.querySelectorAll('i')[1].getBoundingClientRect();
        const [scan, add] = Array.from(b.parentElement!.children)
          .slice(3)
          .map((c) => c.getBoundingClientRect());
        return {
          left: text.left - box.left,
          right: box.right - text.right,
          offMiddle: Math.abs(caret.top + caret.bottom - box.top - box.bottom) / 2,
          // Scan and Add cards on a row of their own, under the three.
          uneven: scan.top > box.top && scan.top === add.top ? scan.width - add.width : 0,
        };
      });
      expect.soft(drawn.left, `room before the label at ${where}`).toBeGreaterThanOrEqual(12);
      expect.soft(drawn.right, `room after the chevron at ${where}`).toBeGreaterThanOrEqual(12);
      expect.soft(drawn.offMiddle, `chevron level with the label at ${where}`).toBeLessThan(1);
      expect
        .soft(Math.abs(drawn.uneven), `Scan as wide as Add cards at ${where}`)
        .toBeLessThan(0.1);

      await insights(page).click();
      await expect(panel(page)).toHaveCount(0);
      await page.mouse.move(1, 1);
      await settle(page);
    },
  });
});

test('forced colours mark the open button with the system selection pair and its shapes', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'forced-colors', 'forced colours are only on in one project');
  await openScreen(page, context, 'binder');
  const drawn = () =>
    insights(page).evaluate((b) => {
      const system = (keyword: string) => {
        const probe = document.createElement('i');
        probe.style.cssText = `forced-color-adjust: none; color: ${keyword}`;
        document.body.append(probe);
        const rgb = getComputedStyle(probe).color;
        probe.remove();
        return rgb;
      };
      const s = getComputedStyle(b);
      const chevron = getComputedStyle(b.querySelectorAll('i')[1] ?? b);
      return {
        highlighted: s.backgroundColor === system('Highlight'),
        label: s.color === system('HighlightText'),
        chevron: chevron.color === system('HighlightText'),
      };
    });
  await capture(page, 'closed', page.locator('.detail-header'));
  expect(await drawn()).toEqual({ highlighted: false, label: false, chevron: false });
  const closed = await look(page, 'Insights');
  await insights(page).click();
  await expect(panel(page)).toBeVisible();
  await settle(page);
  await capture(page, 'open', page.locator('.detail-header'));
  expect(await drawn()).toEqual({ highlighted: true, label: true, chevron: true });
  const open = await look(page, 'Insights');
  expect([closed.chevron, open.chevron]).toEqual(['down', 'up']);
  expect(open.glyph).not.toBe(closed.glyph);
});
