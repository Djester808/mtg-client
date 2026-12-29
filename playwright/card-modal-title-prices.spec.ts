import {
  capture,
  expect,
  fonts,
  noHorizontalScroll,
  routeFixtures,
  settle,
  sweep,
  test,
  textScale,
} from './support/kit';
import { openFirstCard } from './support/open-card-modal';
import deckFixture from './fixtures/deck-detail.json';

test.beforeEach(async ({ page }, info) => {
  test.skip(!['se-375', 'desktop-1280', 'forced-colors'].includes(info.project.name));
  await fonts(page, 'dejavu');
  await routeFixtures(page);
});

test('collection card title, added time and actions have separate space', async ({
  page,
  context,
}, info) => {
  await openFirstCard(page, context, 'collection');
  const title = page.locator('.modal-drag');
  const name = title.locator('.modal-drag-name');
  const date = title.locator('.modal-added-chip');
  const move = title.locator('.modal-title-btn');
  await expect(name).toHaveText('Acorn Stash');
  await expect(date).toContainText('Added');
  await expect(move).toBeVisible();
  await sweep(page, {
    widths:
      info.project.name === 'se-375'
        ? [375, 320, { width: 667, height: 375 }, { width: 844, height: 390 }, 768]
        : [page.viewportSize()!.width],
    scales: [1, 2],
    each: async ({ width, scale, where }) => {
      await capture(page, `title-${width}-${scale}`);
      await noHorizontalScroll(page, where);
      const boxes = await title
        .locator('.modal-drag-name,.modal-added-chip,.modal-title-btn,.modal-close-btn')
        .evaluateAll((els) =>
          els.map((el) => {
            const { left, right, top, bottom } = el.getBoundingClientRect();
            return { left, right, top, bottom, overflow: el.scrollWidth - el.clientWidth };
          }),
        );
      expect(boxes, where).toHaveLength(4);
      for (const [i, a] of boxes.entries()) {
        expect.soft(a.overflow, where).toBeLessThanOrEqual(1);
        expect.soft(a.left, where).toBeGreaterThanOrEqual(0);
        expect.soft(a.right, where).toBeLessThanOrEqual(width);
        for (const b of boxes.slice(i + 1)) {
          if (a.bottom > b.top && b.bottom > a.top)
            expect
              .soft(
                Math.min(a.right, b.right) - Math.max(a.left, b.left),
                where + ' horizontal overlap',
              )
              .toBeLessThanOrEqual(0);
        }
      }
      if (scale === 2 && width < 900) {
        await page
          .locator('.modal-info-tabs')
          .evaluate((el) => el.scrollIntoView({ block: 'start' }));
        const compact = page.locator('.modal-compact-bar');
        await expect(compact).toBeVisible();
        await settle(page);
        await capture(page, `compact-${width}-${scale}`);
        const overflow = await compact
          .locator('.modal-compact-name')
          .evaluate((el) =>
            Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight),
          );
        expect.soft(overflow, where).toBeLessThanOrEqual(1);
        const strip = (await page.locator('.modal-info-tabs').boundingBox())!;
        const bar = (await compact.boundingBox())!;
        expect.soft(strip.y, where).toBeGreaterThanOrEqual(bar.y + bar.height - 0.5);
        await page.locator('.card-modal').evaluate((el) => (el.scrollTop = 0));
        await settle(page);
      }
    },
  });
});

test('card price ticks fit across $100 with cents at both sizes', async ({ page, context }) => {
  await openFirstCard(page, context, 'collection');
  await page.route('**/api/cards/printings/*/price-history*', (r) =>
    r.fulfill({
      json: [
        { date: '2026-11-01', usd: 99 },
        { date: '2026-12-01', usd: 101 },
      ],
    }),
  );
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await page.getByRole('tab', { name: 'Prices', exact: true }).click();
    const chart = page.locator('.chart-svg');
    await expect(chart).toBeVisible();
    await chart.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await settle(page);
    await capture(page, `price-${scale}`);
    const labels = chart
      .locator('.chart-axis-text text[text-anchor="end"]')
      .filter({ hasText: /\$/ });
    expect
      .soft((await labels.allTextContents()).map((t) => t.trim()))
      .toEqual(['$99.00', '$99.50', '$100.00', '$100.50', '$101.00']);
    const firstDate = chart.locator('.chart-axis-text text').filter({ hasText: 'Nov 1' });
    const dateBox = (await firstDate.boundingBox())!;
    const low = (await labels.first().boundingBox())!;
    if (scale === 2) expect.soft(dateBox.y).toBeGreaterThanOrEqual(low.y + low.height);
    const left = (await chart.boundingBox())!.x;
    for (const label of await labels.all())
      expect.soft((await label.boundingBox())!.x).toBeGreaterThanOrEqual(left);
    await page.getByRole('tab', { name: 'Details', exact: true }).click();
  }
});

// MtgEngine#1013: at every scroll position one close button can be pressed and the card's name
// can be read. "Pressed" means a tap at its centre lands on it.
const sheets = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
];

test('a close button and the name stay in view while the card window scrolls', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  // Twelve sizes and text sizes, each scrolled end to end.
  test.slow();
  await openFirstCard(page, context, 'collection');
  await sweep(page, {
    widths: sheets,
    scales: [1, 2],
    each: async ({ width, height, scale, where }) => {
      const sheet = page.locator('.card-modal');
      // A full-screen sheet has no window to resize (its corner hatching sat mid-sheet).
      if (width < 900) await expect.soft(sheet.locator('.modal-resize-handle'), where).toBeHidden();
      const end = await sheet.evaluate((el) => el.scrollHeight - el.clientHeight);
      for (let top = 0; top < end + 24; top += 24) {
        await sheet.evaluate((el, y) => (el.scrollTop = y), top);
        // The observer reports in the next frame and the bar then slides in.
        await page.evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
            ),
        );
        await settle(page);
        const seen = await sheet.evaluate((modal) => {
          const hit = (el: Element) => {
            const r = el.getBoundingClientRect();
            const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !!at && el.contains(at);
          };
          const names = modal.querySelectorAll(
            '.modal-drag-name,.modal-card-name,.modal-compact-name',
          );
          return {
            closes: Array.from(modal.querySelectorAll('button[aria-label="Close"]')).filter(hit)
              .length,
            named: Array.from(names).some(hit),
          };
        });
        expect.soft(seen, `${where} at ${top}`).toEqual({ closes: 1, named: true });
        if (top >= 144 && top < 168) await capture(page, `scrolled-${width}x${height}-${scale}`);
      }
      await sheet.evaluate((el) => (el.scrollTop = 0));
    },
  });
});

// MtgEngine#1012: every button of the window is set in one of the app's two faces.
test("every button in the deck card window uses the app's typeface", async ({ page, context }) => {
  // A failed history read puts its "Try again" button on the screen too.
  await page.route('**/api/cards/*/history*', (r) => r.fulfill({ status: 500, json: {} }));
  await openFirstCard(page, context, 'deck');
  const modal = page.locator('.card-modal');
  for (const tab of await modal.getByRole('tab').all()) {
    await tab.click();
    await settle(page);
    const odd = await modal.evaluate((el) => {
      const probe = el.appendChild(document.createElement('span'));
      const faces = ['--font-body', '--font-display'].map((token) => {
        probe.style.fontFamily = `var(${token})`;
        return getComputedStyle(probe).fontFamily;
      });
      probe.remove();
      return Array.from(el.querySelectorAll('button'))
        .filter((b) => b.textContent!.trim() && !faces.includes(getComputedStyle(b).fontFamily))
        .map((b) => `${b.className}: ${getComputedStyle(b).fontFamily}`);
    });
    expect.soft(odd, await tab.innerText()).toEqual([]);
  }
});

// MtgEngine#1012: the tile of a row that names no printing shows the default one.
test('an unpinned deck card opens on its default printing and compares prices', async ({
  page,
  context,
}) => {
  const deck = structuredClone(deckFixture);
  const [card] = deck.cards;
  const own = { ...card.cardDetails, scryfallId: card.scryfallId, collectorNumber: '37' };
  Object.assign(card, { scryfallId: null, priceUsdAtAdd: 1 });
  Object.assign(card.cardDetails, { collectorNumber: '37' });
  await page.route(/\/api\/decks\/[^/]+$/, (r) =>
    r.request().method() === 'GET' ? r.fulfill({ json: deck }) : r.fallback(),
  );
  await openFirstCard(page, context, 'deck', () => [
    { ...own, scryfallId: 'newest', setCode: 'new', setName: 'Newest Set' },
    own,
  ]);
  // The land sorts first on the board: close it and open the card this test made unpinned.
  await page.keyboard.press('Escape');
  await expect(page.locator('.card-modal')).toHaveCount(0);
  await page
    .getByRole('button', { name: /Spellstutter Sprite/ })
    .first()
    .press('Enter');
  await expect(page.locator('.modal-drag-name')).toHaveText('Spellstutter Sprite');
  await expect(page.locator('.modal-set-code')).toHaveText('MM3');
  await page.getByRole('tab', { name: 'Prices', exact: true }).click();
  await expect(page.locator('.modal-owned-box')).toContainText('Price when added');
});
