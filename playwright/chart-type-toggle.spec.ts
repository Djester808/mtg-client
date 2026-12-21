import { expect, test, type Page } from '@playwright/test';
import { openRoute } from './support/open-route';
import { settle } from './support/settle';

// The Deck Stats chart-type toggles (MtgEngine#494): one segmented control per section, its
// three options each --ctl-h square (36 px with a mouse, 44 px on a phone), named, in a group,
// with the chart drawn pressed. The Karma suite cannot measure a painted box against the control
// tokens, so it is done here in the real drawer. Phone claims run on se-375, mouse claims on
// desktop-1280. CAPTURE_DIR, when set, also saves what the run looked at.

const DECK = '/deck/d0000000-0000-4000-8000-000000000103';
const route = { id: 'deck-detail', path: DECK, ready: '.tool-btn', signedIn: true };
const NAMES = ['Horizontal bars', 'Vertical bars', 'Pie chart'];

async function openStats(page: Page): Promise<void> {
  await page.locator('.tool-btn[title="Stats"]').first().click();
  await expect(page.locator('.side-panel .chart-type-group').first()).toBeVisible();
  await settle(page);
}

const sections = (page: Page) => page.locator('.side-panel app-chart-type-toggle');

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
  await openStats(page);
  // 44 px on touch or at phone width (below $bp-phone, 640 px), 36 px with a mouse.
  const { hasTouch, viewport } = info.project.use;
  const want = hasTouch || (viewport?.width ?? 1280) < 640 ? 44 : 36;

  const count = await sections(page).count();
  expect(count, 'sections with a chart switch').toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const group = sections(page).nth(i).getByRole('radiogroup');
    await expect(group).toHaveAttribute('aria-label', /chart type$/);
    for (const name of NAMES) {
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
  await openStats(page);
  const group = sections(page).first().getByRole('radiogroup');
  const pie = group.getByRole('radio', { name: 'Pie chart', exact: true });
  await pie.click();
  await expect(pie).toHaveAttribute('aria-checked', 'true');
  await expect(group.getByRole('radio', { name: 'Horizontal bars' })).toHaveAttribute(
    'aria-checked',
    'false',
  );

  // MtgEngine#588: one Tab stop, on the checked chart, even after a mouse choice.
  await pie.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(pie).toBeFocused();
  // The arrows choose and wrap: Right from the last option lands on the first.
  await page.keyboard.press('ArrowRight');
  const bars = group.getByRole('radio', { name: 'Horizontal bars', exact: true });
  await expect(bars).toBeFocused();
  await expect(bars).toHaveAttribute('aria-checked', 'true');
  const ring = await bars.evaluate((n) => {
    const s = getComputedStyle(n);
    return { style: s.outlineStyle, width: s.outlineWidth };
  });
  expect(ring).toEqual({ style: 'solid', width: '2px' });
  await capture(page, `${info.project.name}-pie-focus`);
});

test('the switch stays on the screen at 200% text in DejaVu Sans', async ({
  page,
  context,
}, info) => {
  await openRoute(page, context, route);
  await openStats(page);
  await page.evaluate(async () => {
    document.documentElement.style.setProperty('--font-body', "'DejaVu Sans'");
    document.documentElement.style.setProperty('--text-scale', '2');
    await document.fonts.ready;
  });
  const overflow = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - innerWidth,
    panel: (() => {
      const p = document.querySelector<HTMLElement>('.side-panel')!;
      return p.scrollWidth - p.clientWidth;
    })(),
  }));
  expect(overflow.page, 'page scrolls sideways').toBeLessThanOrEqual(0);
  expect(overflow.panel, 'drawer scrolls sideways').toBeLessThanOrEqual(0);
  for (const toggle of await sections(page).all()) {
    const inside = await toggle.evaluate((n) => {
      const r = n.getBoundingClientRect();
      const panel = n.closest('.side-panel')!.getBoundingClientRect();
      return r.left >= panel.left && r.right <= panel.right;
    });
    expect(inside, 'the switch sits inside the drawer').toBe(true);
  }
  await capture(page, `${info.project.name}-200pct-dejavu`);
});
