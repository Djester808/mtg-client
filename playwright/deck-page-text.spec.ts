import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { BINDER } from './support/arcane-signet';
import {
  capture,
  findContrast,
  test,
  expect,
  fonts,
  textScale,
  routeFixtures,
  openRoute,
  settle,
  ctlHeight,
} from './support/kit';
import type { Locator } from '@playwright/test';

async function intact(loc: Locator, wholeLine = false) {
  await expect(loc.first()).toBeVisible();
  expect
    .soft(
      await loc.evaluateAll(
        (nodes, line) =>
          nodes.flatMap((n) => {
            const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
            const broken: string[] = [];
            for (let t = walker.nextNode(); t; t = walker.nextNode()) {
              for (const m of t.textContent!.matchAll(line ? /\S.*\S/g : /\S+/g)) {
                const r = document.createRange();
                r.setStart(t, m.index!);
                r.setEnd(t, m.index! + m[0].length);
                if (new Set(Array.from(r.getClientRects(), (b) => b.top)).size > 1)
                  broken.push(m[0]);
              }
            }
            return broken;
          }),
        wholeLine,
      ),
    )
    .toEqual([]);
}

async function fits(loc: Locator) {
  await expect(loc.first()).toBeVisible();
  expect
    .soft(
      await loc.evaluateAll((nodes) =>
        nodes
          .filter((n) => n.scrollWidth > n.clientWidth + 1)
          .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
      ),
    )
    .toEqual([]);
}

for (const host of ['deck', 'collection']) {
  test(host + ' grid and side list keep full names', async ({ page, context }) => {
    await fonts(page, 'dejavu');
    await routeFixtures(page);
    const swap = host === 'deck';
    await openRoute(page, context, {
      id: swap ? 'deck' : 'collection-detail',
      path: swap ? DECK : '/collection/' + BINDER,
      ready: swap ? '.tool-btn' : '.card-wrap',
      signedIn: true,
    });
    if (swap) {
      // Each width opens the menu itself: a wide project has no menu button until resized.
      for (const width of [375, 320])
        for (const scale of [1, 2] as const) {
          await page.setViewportSize({ width, height: 667 });
          await textScale(page, scale);
          await settle(page);
          const panel = page.locator('.cgf-clusters.is-open');
          if (!(await panel.isVisible())) await page.locator('.cgf-menu-btn').click();
          await settle(page);
          await capture(page, 'grid-' + width + '-' + scale);
          await fits(panel);
          const toggle = panel.locator('.fx-toggle[aria-expanded=false]');
          if (await toggle.isVisible()) await toggle.click();
          await settle(page);
          await fits(panel);
          await expect(panel.locator('.color-chip').first()).toBeVisible();
          await capture(page, 'expanded-' + width + '-' + scale);
        }
      await page.locator('app-card-grid-filters app-build-toggle button').click();
    } else {
      // Owned cards use a Filters dialog instead of the deck's controls menu.
      for (const width of [320, 375]) {
        await page.setViewportSize({ width, height: 667 });
        await page.locator('.filters-trigger').click();
        const filters = page.getByRole('dialog', { name: 'Filters' });
        for (const scale of [1, 2] as const) {
          await textScale(page, scale);
          await settle(page);
          await fits(filters);
          await expect(filters.locator('.color-chip').first()).toBeVisible();
          await capture(page, 'binder-filters-' + width + '-' + scale);
        }
        await page.keyboard.press('Escape');
        await expect(filters).toBeHidden();
      }
      await page.getByRole('button', { name: /^View:/ }).click();
      await page
        .getByRole('dialog', { name: 'View' })
        .getByRole('button', { name: 'Build' })
        .click();
    }
    const name = page.locator('app-card-side-list .row-name').first();
    await name.waitFor({ timeout: 4000 });
    const printed = page.locator('app-card-side-list .row-name').filter({ hasText: 'Fashionable' });
    if (!swap) {
      for (const width of [320, 375, 1280])
        for (const scale of [1, 2] as const) {
          await page.setViewportSize({ width, height: 800 });
          await textScale(page, scale);
          await settle(page);
          await printed.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await settle(page);
          await intact(printed);
          await capture(page, 'printed-' + width + '-' + scale);
        }
    }
    await name.evaluate((n) => (n.textContent = 'Asmoranomardicadaistinaculdacar the Magnificent'));
    for (const width of [320, 375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await textScale(page, 2);
      await settle(page);
      await name.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await expect.soft(name).toBeInViewport();
      await settle(page);
      await capture(page, host + '-name-' + width);
      await fits(name);
      expect
        .soft(
          await name.evaluate((n) => n.closest('.side-list-row')!.clientHeight >= n.scrollHeight),
        )
        .toBe(true);
    }
  });
}

async function checkValidationCells(chips: Locator, width: number, scale: number, h: number) {
  const page = chips.page();
  const cells = page.locator('.vbar-checks :is(.cp-check,.vbar-add-btn)');
  const boxes = await cells.evaluateAll((nodes) =>
    nodes.map((n) => {
      const { x, y, width, height } = n.getBoundingClientRect();
      const style = getComputedStyle(n);
      return {
        x,
        y,
        width,
        height,
        gap: style.columnGap,
        pad: style.paddingLeft,
        spacing: style.letterSpacing,
      };
    }),
  );
  expect(boxes).toHaveLength(6);
  const lines = new Set(boxes.map((b) => b.y));
  if (width <= 375) {
    await expect.soft(chips.first()).toHaveAccessibleName('Card count 17 of 100', { timeout: 150 });
    expect.soft(await chips.first().innerText()).toMatch(/Cards\s+17\/100/);
    // At 320 and large text the grid takes half the side padding back for "Commander".
    expect.soft(boxes[0].x).toBe(width === 320 && scale === 2 ? 8 : 16);
    expect.soft(boxes.every((b) => Math.abs(b.width - boxes[0].width) < 1)).toBe(true);
    for (const y of lines) expect.soft(boxes.filter((b) => b.y === y).length).toBeGreaterThan(1);
    expect.soft(boxes.every((b) => b.height === boxes[0].height)).toBe(true);
    if (width === 375 && scale === 1) {
      expect.soft(boxes[0].height).toBe(32);
      expect.soft(boxes[3].y - boxes[0].y).toBeGreaterThanOrEqual(44);
      expect.soft(boxes[1].x - boxes[0].x - boxes[0].width).toBeCloseTo(4, 0);
    }
  }
  if (width >= 1280) {
    expect.soft(boxes[5].height).toBeGreaterThanOrEqual(h);
    if (scale === 1) {
      expect.soft(boxes[0].height).toBe(28);
      expect.soft(boxes[0].pad).toBe('8px');
      expect.soft(boxes[1].x - boxes[0].x - boxes[0].width).toBe(4);
    }
  }
  if (width === 667) {
    await cells.first().evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await capture(page, 'rail-chips-' + scale);
  }
  if (width !== 667) {
    expect
      .soft(
        boxes
          .slice(0, 5)
          .every((b) => b.gap === '4px' && parseFloat(b.pad) >= 6 && !b.spacing.startsWith('-')),
      )
      .toBe(true);
    for (const cell of await cells.all()) {
      await cell.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
      expect
        .soft(
          await cell.evaluate((n, size) => {
            const b = n.getBoundingClientRect();
            return [-1, 1].every((sign) =>
              n.contains(
                document.elementFromPoint(
                  b.x + b.width / 2,
                  b.y + b.height / 2 + sign * (size / 2 - 0.5),
                ),
              ),
            );
          }, h),
          width + ' ' + scale + ' ' + (await cell.innerText()),
        )
        .toBe(true);
    }
  }

  return lines;
}

test('deck captions, validation and format choices fit', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const [sprite, land] = deck.cards;
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
        cards: [{ ...sprite, quantity: sprite.quantity + 1 }, ...deck.cards.slice(1)],
        format: 'commander',
        commanderOracleId: land.oracleId,
        legality: {
          isLegal: false,
          issues: [],
          cards: [
            {
              oracleId: sprite.oracleId,
              issues: ['TooManyCopies', 'Banned', 'ColorIdentity'],
              outsideColors: ['U'],
            },
          ],
        },
      },
    }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.cp-check.clickable',
    signedIn: true,
  });
  for (const width of [375, 320, 667, 1280, 1920])
    for (const scale of [1, 2] as const) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : width < 667 ? 667 : 800 });
      await textScale(page, scale);
      await settle(page);
      await page.locator('.validation-bar').evaluate((n) => (n.scrollTop = 0));
      await capture(page, 'validation-' + width + '-' + scale);
      const h = ctlHeight(info.project.use.hasTouch, width);
      const back = page.locator('.detail-header .back-btn');
      expect.soft(await back.evaluate((n) => getComputedStyle(n).alignItems)).toBe('center');
      expect.soft((await page.locator('.format-btn').boundingBox())!.height).toBe(h);
      const chips = page.locator('.vbar-checks .cp-check');
      await expect(chips).toHaveCount(5);
      await intact(chips);
      // Every label on one line, on the phone and in the short landscape rail.
      if (scale === 1 && (width === 375 || width === 667)) await intact(chips, true);
      await expect.soft(chips.nth(1)).toContainText('Commander', { useInnerText: true });
      if (width === 1280) await intact(page.locator('.header-name'), true);
      const lines = await checkValidationCells(chips, width, scale, h);
      if (width === 1280 && scale === 1) {
        await chips.nth(2).hover();
        await capture(page, 'hovered');
        await page.evaluate(() => document.documentElement.classList.add('high-contrast'));
        await capture(page, 'high-contrast');
        await page.evaluate(() => document.documentElement.classList.remove('high-contrast'));
      }
      if (width === 375 && scale === 1) {
        expect.soft(await findContrast(page, '.vbar-checks', { minText: 5 })).toEqual([]);
        expect.soft(lines.size).toBeLessThanOrEqual(2);
        expect
          .soft(
            await page.locator('.validation-bar').evaluate((n) => n.scrollHeight <= n.clientHeight),
          )
          .toBe(true);
      }
      await fits(page.locator('html,.vbar-checks,.cp-check'));
      const labels = page.locator(
        'app-deck-detail :is(.back-btn,.group-label,.group-count,.header-label,.deck-tag-input,.export-btn,.publish-btn,.cp-check,.format-btn):visible',
      );
      expect
        .soft(
          await labels.evaluateAll(
            (ns, min) =>
              ns
                .filter(
                  (n) =>
                    parseFloat(
                      getComputedStyle(n, n.matches('input') ? '::placeholder' : null).fontSize,
                    ) < min,
                )
                .map((n) => n.className),
            12 * scale,
          ),
        )
        .toEqual([]);
      await page.locator('.format-btn').click();
      await settle(page);
      const menu = page.locator('.format-menu');
      await capture(page, 'format-' + width + '-' + scale);
      await fits(menu);
      await expect.soft(menu).toBeInViewport({ ratio: 1, timeout: 300 });
      const items = menu.locator('button');
      expect
        .soft(await items.evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().height)))
        .toEqual(Array(10).fill(h));
      if (scale === 1 && width !== 667)
        expect.soft(await menu.evaluate((n) => n.scrollHeight - n.clientHeight)).toBe(0);
      await items.last().scrollIntoViewIfNeeded();
      await expect.soft(items.last()).toBeInViewport({ timeout: 300 });
      await page.keyboard.press('Escape');
      await expect(page.locator('.format-btn')).toBeFocused();
    }
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 667 });
    await textScale(page, 2);
    await settle(page);
    const button = page.locator('.cgf-menu-btn');
    await button.evaluate((n) => n.scrollIntoView({ block: 'end', behavior: 'instant' }));
    await settle(page);
    expect((await button.boundingBox())!.y).toBeGreaterThan(560);
    await button.click();
    await settle(page);
    const panel = page.locator('.cgf-clusters.is-open');
    const toggle = panel.locator('.fx-toggle[aria-expanded=false]');
    if (await toggle.isVisible()) await toggle.click();
    await settle(page);
    await panel.evaluate((n) => (n.scrollTop = 0));
    await capture(page, 'edge-' + width);
    await expect.soft(panel).toBeInViewport({ ratio: 1, timeout: 300 });
    expect.soft((await panel.boundingBox())!.height).toBeGreaterThanOrEqual(132);
    const entries = await panel.locator('button:visible').all();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      await entry.evaluate((n) => {
        const menu = n.closest('.cgf-clusters')!;
        menu.scrollTop += n.getBoundingClientRect().top - menu.getBoundingClientRect().top - 8;
      });
      await expect.soft(entry).toBeInViewport({ ratio: 1, timeout: 100 });
      expect
        .soft(
          await entry.evaluate((n) => {
            const b = n.getBoundingClientRect();
            return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
          }),
        )
        .toBe(true);
    }
    if (width === 375) {
      await page.setViewportSize({ width: 667, height: 375 });
      await settle(page);
      await capture(page, 'rotation');
      await expect.soft(panel).toBeInViewport({ ratio: 1, timeout: 300 });
    }
    await page.keyboard.press('Escape');
  }
});

test('Free columns wrap and desktop actions keep their labels', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, { id: 'deck', path: DECK, ready: '.tool-btn', signedIn: true });
  await page.setViewportSize({ width: 375, height: 667 });
  await settle(page);
  await page.locator('.cgf-menu-btn').click();
  await page.getByTitle('Free arrange').click();
  const menu = page.locator('.cgf-menu-btn');
  if (await page.locator('.cgf-clusters.is-open').isVisible()) await menu.click();
  await settle(page);
  for (const width of [375, 667]) {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 375 });
    await settle(page);
    const headers = page.locator('.free-col-header');
    await expect(headers).toHaveCount(2);
    await capture(page, 'free-' + width);
    for (const header of await headers.all()) {
      const label = (await header.locator('.free-col-label').boundingBox())!;
      const count = (await header.locator('.group-count').boundingBox())!;
      expect
        .soft(Math.abs(label.y + label.height / 2 - count.y - count.height / 2))
        .toBeLessThan(2);
    }
  }
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await textScale(page, 2);
    await settle(page);
    if (width === 1280) {
      await page.locator('.groups-area').evaluate((n) => (n.scrollTop = 0));
      await settle(page);

      await capture(page, 'board-top');
      expect
        .soft((await page.locator('.free-col').first().boundingBox())!.y)
        .toBeLessThanOrEqual(690);
    }
    const label = page.locator('.free-col-label').first();
    await label.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect.soft(label).toBeInViewport();
    await settle(page);
    await capture(page, 'free-label-' + width);
    expect
      .soft(
        await label.evaluate((n) => {
          const { x, y, width, height } = n.getBoundingClientRect();
          return document.elementFromPoint(x + width / 2, y + height / 2) === n;
        }),
      )
      .toBe(true);
    if (width === 1280) {
      if (!(await page.locator('.free-save-btn').isVisible())) await menu.click();
      await settle(page);
      const actions = page.locator('.free-save-btn,.free-reset-btn');
      await expect(actions).toHaveCount(2);
      for (const action of await actions.all()) {
        expect
          .soft(await action.evaluate((n) => parseFloat(getComputedStyle(n).fontSize)))
          .toBeGreaterThanOrEqual(24);
        await fits(action);
      }
      await capture(page, 'desktop-actions-zoom', page.locator('.free-toolbar'));
    }
    await fits(page.locator('.free-col-label'));
  }
});

test('selected cover keeps its round tick', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await routeFixtures(page);
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, format: 'commander' } }),
  );
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [deck.cards[0].cardDetails] }));
  await openRoute(page, context, { id: 'deck', path: DECK, ready: '.vbar-cover', signedIn: true });
  await page.locator('.vbar-cover').click();
  await page.clock.setSystemTime(new Date());
  await page.locator('app-cover-picker-modal input').pressSequentially('Sprite');
  await page.locator('.cp-thumb').first().click({ timeout: 4500 });
  const tick = page.locator('.cp-thumb .cp-check');
  await capture(page, 'chosen-cover');
  expect(
    await tick.evaluate((n) => [
      n.clientWidth,
      n.clientHeight,
      parseFloat(getComputedStyle(n).borderRadius) >= 9,
    ]),
  ).toEqual([18, 18, true]);
});
