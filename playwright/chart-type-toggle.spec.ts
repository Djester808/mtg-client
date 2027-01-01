import { expect, test, type Page } from '@playwright/test';
import { COMMANDER_ROUTE, routeCommanderPage, routeFixtures } from './support/kit';
import { textScale } from './support/kit';
import { ctlHeight } from './support/look';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';

// The standalone radio switches remain on the commander page.
const route = COMMANDER_ROUTE;
test.beforeEach(async ({ page }) => {
  await routeFixtures(page);
  await routeCommanderPage(page);
});
const sections = (page: Page) => page.locator('.chart-card app-chart-type-toggle');

async function capture(page: Page, name: string): Promise<void> {
  const dir = process.env['CAPTURE_DIR'];
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
  await sections(page)
    .first()
    .locator('xpath=..')
    .screenshot({ path: `${dir}/${name}-section.png` });
}

test('every toggle is a named radio group of control-height options, one checked', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await settle(page);
  const { hasTouch, viewport } = info.project.use;
  const want = ctlHeight(hasTouch, viewport?.width ?? 1280);

  const count = await sections(page).count();
  expect(count, 'sections with a chart switch').toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const group = sections(page).nth(i).getByRole('radiogroup');
    await expect(group).toHaveAttribute('aria-label', /chart type$/);
    await expect(group.getByRole('radio')).toHaveCount(2);
    for (const name of [
      ['Vertical bars', 'Horizontal bars'],
      ['Horizontal bars', 'Ring chart'],
      ['Vertical bars', 'Area chart'],
    ][i]) {
      const button = group.getByRole('radio', { name, exact: true });
      const box = (await button.boundingBox())!;
      expect({ name, w: box.width, h: box.height }).toEqual({ name, w: want, h: want });
    }
    await expect(group.getByRole('radio', { checked: true })).toHaveCount(1);
  }
  await capture(page, `${info.project.name}-default`);
});

test('clicking a chart type checks it, Tab comes back to it, and the ring shows on the keyboard', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await settle(page);
  const group = sections(page).first().getByRole('radiogroup');
  const horizontal = group.getByRole('radio', { name: 'Horizontal bars', exact: true });
  await horizontal.click();
  await expect(horizontal).toHaveAttribute('aria-checked', 'true');
  await expect(group.getByRole('radio', { name: 'Vertical bars' })).toHaveAttribute(
    'aria-checked',
    'false',
  );

  // MtgEngine#588: one Tab stop, on the checked chart, even after a mouse choice.
  await horizontal.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(horizontal).toBeFocused();
  // The arrows choose and wrap: Right from the last option lands on the first.
  await page.keyboard.press('ArrowRight');
  const bars = group.getByRole('radio', { name: 'Vertical bars', exact: true });
  await expect(bars).toBeFocused();
  await expect(bars).toHaveAttribute('aria-checked', 'true');
  const ring = await bars.evaluate((n) => {
    const s = getComputedStyle(n);
    return { style: s.outlineStyle, width: s.outlineWidth };
  });
  expect(ring).toEqual({ style: 'solid', width: '2px' });
  await capture(page, `${info.project.name}-horizontal-focus`);
});

test('the switch stays on the screen at 200% text in DejaVu Sans', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await settle(page);
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
  });
  await textScale(page, 2);
  const overflow = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - innerWidth,
    panel: (() => {
      const p = document.querySelector<HTMLElement>('.charts-section')!;
      return p.scrollWidth - p.clientWidth;
    })(),
  }));
  expect(overflow.page, 'page scrolls sideways').toBeLessThanOrEqual(0);
  expect(overflow.panel, 'charts section scrolls sideways').toBeLessThanOrEqual(0);
  for (const toggle of await sections(page).all()) {
    const inside = await toggle.evaluate((n) => {
      const r = n.getBoundingClientRect();
      const panel = n.closest('.charts-section')!.getBoundingClientRect();
      return r.left >= panel.left && r.right <= panel.right;
    });
    expect(inside, 'the switch sits inside the charts section').toBe(true);
  }
  await capture(page, `${info.project.name}-200pct-dejavu`);
});
