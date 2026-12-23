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

test('deck captions, validation and format choices fit', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  const [sprite, land] = deck.cards;
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({
      json: {
        ...deck,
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
      await capture(page, 'validation-' + width + '-' + scale);
      const h = ctlHeight(info.project.use.hasTouch, width);
      const back = page.locator('.detail-header .back-btn');
      expect.soft(await back.evaluate((n) => getComputedStyle(n).alignItems)).toBe('center');
      expect.soft((await page.locator('.format-btn').boundingBox())!.height).toBe(h);
      const chips = page.locator('.vbar-checks .cp-check');
      await expect(chips).toHaveCount(5);
      await intact(chips);
      if (width === 375 && scale === 1) await intact(chips.first(), true);
      if (width === 1280) await intact(page.locator('.header-name'), true);
      const boxes = await chips.evaluateAll((nodes) =>
        nodes.map((n) => {
          const { y, height } = n.getBoundingClientRect();
          return { y, height };
        }),
      );
      const chipHeight = boxes[0].height;
      expect.soft(chipHeight).toBeGreaterThanOrEqual(h);
      if (scale === 1 || width >= 900) expect.soft(chipHeight).toBe(h);
      expect.soft(boxes.map((b) => b.height)).toEqual(Array(5).fill(chipHeight));
      const rows = [
        ...boxes.map((b) => b.y),
        (await page.locator('.vbar-add-btn').boundingBox())!.y,
      ];
      const lines = new Set(rows);
      if (width <= 375)
        for (const y of lines)
          expect.soft(rows.filter((top) => top === y).length).toBeGreaterThan(1);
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
    await button.click();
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
