import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { noUnansweredApi, openRoute } from './support/open-route';

// The collection header (MtgEngine#366): one row of labelled actions, Insights, Import,
// Export ▾, Scan and Add cards, every one in the shared control (--ctl-h, the 600 13 px control
// label, 14 px on a phone, sentence case), with the value in the title's meta line. The Karma
// suite cannot see a row, an order or a menu painted over the command bar, so they are
// measured here, in the real page. Desktop claims run on desktop-1280 (a mouse: 36 px
// controls); phone claims on se-375 (a finger: 44 px).

const BINDER = 'c0000000-0000-4000-8000-000000000001';
const route = {
  id: 'collection-detail',
  path: `/collection/${BINDER}`,
  ready: '.card-wrap',
  signedIn: true,
};
const detail = readFileSync(join(__dirname, 'fixtures', 'collection-detail.json'), 'utf8');
const ACTIONS = ['Insights', 'Import', 'Export', 'Scan', 'Add cards'];

async function answerDetail(page: Page): Promise<void> {
  const json = (body: string) => ({ contentType: 'application/json', body });
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill(json(detail)));
  await page.route(`**/api/collections/${BINDER}/export/limits`, (r) => r.fulfill(json('[]')));
  await page.route('**/api/preferences', (r) => r.fulfill(json('{}')));
  await page.route('**/api/cards/sets', (r) => r.fulfill(json('[]')));
}

const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

/** Each header control on screen: its label, box and type, top to bottom, left to right. */
function headerControls(page: Page) {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('app-collection-detail .detail-header button'),
    )
      // Below 900 px the cover is not drawn (MtgEngine#368 moves it into the binder sheet).
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => {
        const r = b.getBoundingClientRect();
        const s = getComputedStyle(b);
        return {
          label: b.textContent!.replace(/\s+/g, ' ').trim(),
          name: b.getAttribute('aria-label'),
          top: Math.round(r.top),
          left: Math.round(r.left),
          right: Math.round(r.right),
          height: Math.round(r.height),
          font: `${s.fontWeight} ${s.fontSize}`,
          transform: s.textTransform,
        };
      })
      .sort((a, b) => a.top - b.top || a.left - b.left),
  );
}

// MtgEngine#427: the charts reflow into a grid the page scrolls past. Nothing in the panel
// scrolls on either axis, and every chart sits inside the screen, on every project.
test('lays insights out as a grid with no scroller of its own', async ({ page, context }) => {
  const binder = JSON.parse(detail);
  binder.pageData.insights = ['Mana curve', 'Colors', 'Types', 'Rarity', 'Sets', 'Finish'].map(
    (title, i) => ({
      title,
      points: [{ label: ['2', 'G', 'Creature', 'Rare', 'UND', 'Foil'][i], value: 1 }],
      max: 1,
    }),
  );
  await answerDetail(page);
  await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
  await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
  await openRoute(page, context, route);
  await page.getByRole('button', { name: 'Insights' }).click();
  const panel = page.getByRole('region', { name: 'Collection insights' });
  const cards = panel.getByRole('article');
  await expect(cards).toHaveCount(7);
  const layout = await panel.evaluate((el) => {
    const arts = Array.from(el.querySelectorAll('article'));
    const scrolls = (e: Element) => {
      const s = getComputedStyle(e);
      return (
        (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight) ||
        (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth)
      );
    };
    return {
      width: el.clientWidth,
      wide: el.scrollWidth - el.clientWidth,
      tall: el.scrollHeight - el.clientHeight,
      scrollers: [el, ...Array.from(el.querySelectorAll('*'))].filter(scrolls).length,
      outside: arts.filter((a) => a.getBoundingClientRect().right > innerWidth).length,
      columns: new Set(arts.map((a) => Math.round(a.getBoundingClientRect().left))).size,
      titles: arts.map((a) => a.querySelector('h3')!.textContent!.trim()),
    };
  });
  expect(layout.wide, 'no horizontal scroll').toBeLessThanOrEqual(0);
  expect(layout.tall, 'no vertical scroll').toBeLessThanOrEqual(0);
  expect(layout.scrollers, 'nothing inside scrolls').toBe(0);
  expect(layout.outside, 'every chart inside the screen').toBe(0);
  // Two 280 px tracks fit from a 608 px panel; below that the charts stack.
  expect(layout.columns > 1, `${layout.width} px panel`).toBe(layout.width >= 608);
  expect(layout.titles).toEqual([
    'Value over time',
    'Mana curve',
    'Colors',
    'Types',
    'Rarity',
    'Sets',
    'Finish',
  ]);
  // A colour row is its symbol and its name, once.
  await expect(panel.locator('.ms-g')).toBeVisible();
  await expect(
    panel.locator('.insight-label span').filter({ has: page.locator('.ms-g') }),
  ).toHaveText('Green');
  await expect(panel.locator('app-set-icon img')).toHaveAttribute('src', /\/und\.svg$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test.describe('collection header on a desktop', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'desktop-1280', 'the 36 px mouse controls');
    return answerDetail(page);
  });

  test('puts the five labelled actions in one row, in order, all 36 px in the control label', async ({
    page,
    context,
  }, info) => {
    const api = await openRoute(page, context, route);
    const all = await headerControls(page);
    const actions = all.filter((c) => ACTIONS.includes(c.label));
    expect(actions.map((c) => c.label)).toEqual(ACTIONS);
    expect(new Set(actions.map((c) => c.top)).size, 'one row').toBe(1);
    for (const c of all) {
      expect.soft(c.height, c.label || c.name!).toBe(36);
      expect.soft(c.font, c.label || c.name!).toBe('600 13px');
      expect.soft(c.transform, c.label || c.name!).toBe('none');
    }
    // Every button names itself on screen, except the eye toggle, which has an accessible name.
    const unlabelled = all.filter((c) => !c.label.replace(/[^\p{L}]/gu, ''));
    expect(unlabelled.map((c) => c.name)).toEqual(['Set a cover image', 'Hide collection value']);
    const meta = await page.locator('app-collection-tools .tools-meta').innerText();
    // The eye toggle between the two middle dots has no text of its own.
    expect(meta.replace(/\s+/g, ' ')).toBe('2 cards · $0.32 · · 1 of 2 copies priced');
    await page
      .locator('.detail-header')
      .screenshot({ path: info.outputPath('header-1280-value-shown.png') });
    noUnansweredApi(api);
  });

  test('keeps long binder names legible at the largest text setting', async ({ page, context }) => {
    const binder = { ...JSON.parse(detail), name: '超長い名前🔥' + 'Trade'.repeat(32) };
    await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
    await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
    await openRoute(page, context, route);
    await page.evaluate(() => document.documentElement.style.setProperty('--text-scale', '1.6'));
    const line = await page.locator('.detail-header h1').evaluate((el) => {
      const style = getComputedStyle(el);
      return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    });
    expect(line).toBeGreaterThanOrEqual(1.2);
    await page.getByRole('button', { name: 'Insights' }).click();
    expect(
      (await page.locator('app-collection-detail .detail-body').boundingBox())!.height,
    ).toBeGreaterThanOrEqual(260);
    expect((await page.locator('.detail-header h1').boundingBox())!.height).toBeLessThan(140);
  });

  test('hides the value in the meta line and keeps the toggle pressed', async ({
    page,
    context,
  }, info) => {
    await openRoute(page, context, route);
    const eye = page.getByRole('button', { name: 'Hide collection value' });
    await eye.click();
    const shown = page.getByRole('button', { name: 'Show collection value' });
    await expect(shown).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('app-collection-tools .tools-meta')).toHaveText(
      /^\s*2 cards\s*·\s*Value hidden\s*·\s*$/,
    );
    await page.mouse.move(0, 0);
    await page
      .locator('.detail-header')
      .screenshot({ path: info.outputPath('header-1280-value-hidden.png') });
  });

  test('opens the Export menu over the command bar, by keyboard, and closes it to its button', async ({
    page,
    context,
  }, info) => {
    await openRoute(page, context, route);
    const exportBtn = page.getByRole('button', { name: 'Export' });
    await exportBtn.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Export the whole binder' });
    await expect(menu).toBeVisible();
    await settle(page);
    await expect(menu.getByRole('menuitem')).toHaveText([
      /^Full CSV\s*Every column, for a spreadsheet$/,
      /^Plain text\s*"4 Lightning Bolt \(2XM\)" lines$/,
      'More formats…',
    ]);
    await expect(menu).toContainText('Exports the whole binder, not just the filtered cards.');
    // Arrow keys move between the items; the first is focused on open.
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
    // Nothing paints over any part of it: every item is the top element at its centre, and
    // the menu reaches down past the header over the command bar.
    const geometry = await page.evaluate(() => {
      const m = document.querySelector<HTMLElement>('[role="menu"]')!;
      const header = document.querySelector('.detail-header')!.getBoundingClientRect();
      const items = Array.from(m.querySelectorAll<HTMLElement>('[role="menuitem"], p'));
      return {
        hit: items.every((i) => {
          const r = i.getBoundingClientRect();
          return m.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
        belowHeader: m.getBoundingClientRect().bottom > header.bottom,
        insideScreen: m.getBoundingClientRect().right <= innerWidth,
      };
    });
    expect(geometry).toEqual({ hit: true, belowHeader: true, insideScreen: true });
    await page.screenshot({
      path: info.outputPath('header-1280-export-menu.png'),
      clip: { x: 0, y: 0, width: 1280, height: 400 },
    });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(exportBtn).toBeFocused();
  });

  test('reaches the presets dialog through More formats…', async ({ page, context }) => {
    await openRoute(page, context, route);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.getByRole('menuitem', { name: 'More formats…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export collection' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('ManaBox');
  });

  test('closes Export and preserves keyboard focus if connectivity drops with the menu open', async ({
    page,
    context,
  }) => {
    await openRoute(page, context, route);
    const trigger = page.getByRole('button', { name: 'Export', exact: true });
    await trigger.click();
    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(3);
    await expect(items.first()).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(trigger).toBeDisabled();
    await expect(items).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Insights' })).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(trigger).toBeEnabled();
    await trigger.press('Enter');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(items).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});

test.describe('collection header on a phone', () => {
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== 'se-375', 'one phone project drives every width');
    return answerDetail(page);
  });

  for (const width of [375, 320]) {
    for (const name of ['Travel binder', 'A library of very long names '.repeat(6)]) {
      test(`can reach charts and cards at 160% text, ${width}px, ${name.length}-character title`, async ({
        page,
        context,
      }) => {
        const height = width === 320 ? 568 : 667;
        await page.setViewportSize({ width, height });
        const binder = {
          ...JSON.parse(detail),
          name,
          description: 'Trade night • rare and foil cards',
        };
        await page.route(`**/api/collections/${BINDER}/query`, (r) => r.fulfill({ json: binder }));
        await page.route('**/value-history*', (r) => r.fulfill({ json: [] }));
        await openRoute(page, context, route);
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--text-scale', '1.6'),
        );
        const shell = page.locator('app-collection-detail .detail-shell');
        const grid = page.locator('app-collection-detail .detail-body');
        const title = page.locator('.detail-header h1');
        expect((await title.boundingBox())!.height).toBeLessThan(110);
        const toggle = page.getByRole('button', { name: 'Insights' });
        await toggle.tap();
        await expect(page.getByRole('region', { name: 'Collection insights' })).toBeVisible();
        expect((await grid.boundingBox())!.height).toBeGreaterThanOrEqual(260);
        // Start in the header margin. A wheel over the title scrolls the name itself.
        await page.mouse.move(8, 105);
        await page.mouse.wheel(0, 1500);
        await expect(page.locator('.card-wrap').first()).toBeInViewport();
        await page.mouse.wheel(0, -1500);
        await expect(toggle).toBeInViewport();
        await toggle.tap();
        await expect(shell.locator('.collection-insights')).toHaveCount(0);
      });
    }
    test(`keeps every action labelled, 44 px and on screen at ${width} px`, async ({
      page,
      context,
    }, info) => {
      await page.setViewportSize({ width, height: 667 });
      const api = await openRoute(page, context, route);
      const all = await headerControls(page);
      const back = all.find((c) => c.label.includes('Collections'))!;
      const title = await page.locator('.detail-header h1').boundingBox();
      expect(title!.y + title!.height / 2).toBeCloseTo(back.top + back.height / 2, 0);
      expect(all.filter((c) => ACTIONS.includes(c.label)).map((c) => c.label)).toEqual(ACTIONS);
      for (const c of all) {
        expect.soft(c.height, c.label || c.name!).toBe(44);
        expect.soft(c.font, c.label || c.name!).toBe('600 14px');
        expect.soft(c.left, `${c.label} left edge`).toBeGreaterThanOrEqual(0);
        expect.soft(c.right, `${c.label} right edge`).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await page
        .locator('.detail-header')
        .screenshot({ path: info.outputPath(`header-${width}.png`) });
      noUnansweredApi(api);
    });
  }
});
