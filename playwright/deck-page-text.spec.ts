import { deckViolations } from './support/deck-violations';
import deck from './fixtures/deck-detail.json';
import { DECK } from './support/deck-layout-dialogs';
import { openDeckFormat, DECK_READY, openRules, pickMore } from './support/deck-page';
import { openDeckView, pickDeckLayout } from './support/deck-view';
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
import type { BrowserContext, Locator, Page } from '@playwright/test';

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
      ready: swap ? DECK_READY : '.card-wrap',
      signedIn: true,
    });
    if (swap) {
      // Each width opens the menu itself: a wide project has no menu button until resized.
      for (const width of [375, 320])
        for (const scale of [1, 2] as const) {
          await page.setViewportSize({ width, height: 667 });
          await textScale(page, scale);
          await settle(page);
          const panel = await openDeckView(page);
          await settle(page);
          await capture(page, 'grid-' + width + '-' + scale);
          await fits(panel);
        }
      await (await openDeckView(page)).getByRole('button', { name: 'Build' }).click();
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
    if (swap) await page.getByRole('tab', { name: /Deck \(/ }).click();
    const name = page
      .locator(swap ? '.deck-list .row-name' : 'app-card-side-list .row-name')
      .first();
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

/** The rules, as the Rules drawer draws them: what the validation bar held (MtgEngine#848). */
async function checkRules(
  page: Page,
  width: number,
  scale: number,
  h: number,
  forcedColors: boolean,
) {
  const panel = await openRules(page);
  await settle(page);
  await capture(page, 'rules-' + width + '-' + scale);
  await expect(panel.locator('.status-check')).not.toHaveCount(0);
  await intact(panel.locator('.status-check, .status-name'));
  await fits(page.locator('html, .side-panel.is-open .side-panel-body'));
  const small = await panel
    .locator('.status-check, .status-note, .status-name, .status-fix')
    .evaluateAll(
      (nodes, min) =>
        nodes.filter((n) => parseFloat(getComputedStyle(n).fontSize) < min).map((n) => n.className),
      12 * scale,
    );
  expect.soft(small).toEqual([]);
  for (const fix of await panel.locator('.status-fix').all()) {
    await fix.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    expect.soft((await fix.boundingBox())!.height).toBeGreaterThanOrEqual(h - 0.5);
    expect.soft(await hits(fix, 0.5)).toBe(true);
  }
  if (!forcedColors && scale === 1)
    expect
      .soft(await findContrast(page, '.side-panel.is-open .status-body', { minText: 5 }))
      .toEqual([]);
  await page.getByRole('button', { name: /^Close .*rules$/ }).click();
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
}

test('deck captions, validation and format choices fit', async ({ page, context }, info) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await deckViolations(page);
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  for (const width of [375, 320, 667, 1280, 1920])
    for (const scale of [1, 2] as const) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : width < 667 ? 667 : 800 });
      await textScale(page, scale);
      await settle(page);
      await capture(page, 'header-' + width + '-' + scale);
      const h = ctlHeight(info.project.use.hasTouch, width);
      const back = page.locator('.detail-header .back-btn');
      expect.soft(await back.evaluate((n) => getComputedStyle(n).alignItems)).toBe('center');

      const status = page.locator('.deck-status-btn');
      await intact(status);
      // The status is one line, on the phone and in the short landscape rail.
      if (scale === 1 && (width === 375 || width === 667)) await intact(status, true);
      if (width === 1280) await intact(page.locator('.header-name'), true);
      await fits(page.locator('html, .deck-status-btn'));
      await checkRules(page, width, scale, h, info.project.name === 'forced-colors');
      const labels = page.locator(
        'app-deck-detail :is(.back-btn,.group-label,.group-count,.deck-tag-input,.deck-btn,.header-add-btn,.format-btn):visible',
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
      await openDeckFormat(page);
      expect.soft((await page.locator('.format-btn').boundingBox())!.height).toBe(h);
      await settle(page);
      const menu = page.locator('.format-menu');
      await capture(page, 'format-' + width + '-' + scale);
      await fits(menu);
      await expect.soft(menu, width + ' at ' + scale).toBeInViewport({ ratio: 1, timeout: 300 });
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
      await page.locator('.side-panel-close').click();
    }
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 667 });
    await textScale(page, 2);
    await settle(page);
    const panel = await openDeckView(page);
    await settle(page);
    await capture(page, 'edge-' + width);
    await expect.soft(panel).toBeInViewport({ ratio: 1, timeout: 300 });
    expect.soft((await panel.boundingBox())!.height).toBeGreaterThanOrEqual(132);
    const entries = await panel.locator('button:visible:enabled').all();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      await entry.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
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
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await page.setViewportSize({ width: 375, height: 667 });
  await settle(page);
  await pickDeckLayout(page, 'Free arrange');
  await settle(page);
  for (const width of [375, 667]) {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 375 });
    await settle(page);
    const headers = page.locator('.free-col-header');
    await expect(headers).toHaveCount(2);
    await capture(page, 'free-' + width);
    for (const header of await headers.all()) {
      const line = await header.locator('.free-col-label').evaluate((el) => {
        const words = document.createRange();
        words.selectNodeContents(el);
        return Array.from(words.getClientRects()).pop()!.toJSON();
      });
      const count = (await header.locator('.group-count').boundingBox())!;
      if (count.y >= line.bottom) {
        expect.soft(count.x).toBeCloseTo((await header.boundingBox())!.x, 0);
        expect.soft(count.y - line.bottom).toBeLessThan(6);
        const button = (await header.locator('.col-options').boundingBox())!;
        expect.soft(button.x - line.right).toBeLessThan(count.width + 6);
      } else {
        expect.soft(count.x - line.right).toBeGreaterThan(0);
        expect.soft(count.x - line.right).toBeLessThanOrEqual(6);
        expect
          .soft(Math.abs(count.y + count.height / 2 - line.y - line.height / 2))
          .toBeLessThan(3);
      }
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
          // An inline name's bounding box can have a gap between two fragments.
          const words = document.createRange();
          words.selectNodeContents(n);
          return Array.from(words.getClientRects()).every(
            ({ x, y, width, height }) =>
              document.elementFromPoint(x + width / 2, y + height / 2) === n,
          );
        }),
      )
      .toBe(true);
    if (width === 1280) {
      const actions = page.locator('.free-save-btn,.free-reset-btn');
      await expect(actions).toHaveCount(2);
      for (const action of await actions.all()) {
        expect
          .soft(await action.evaluate((n) => parseFloat(getComputedStyle(n).fontSize)))
          .toBeGreaterThanOrEqual(24);
        await fits(action);
      }
      await capture(page, 'desktop-actions-zoom', page.locator('.free-bar'));
    }
    await fits(page.locator('.free-col-title'));
  }
});

test('selected cover keeps its round tick', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await routeFixtures(page);
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, format: 'commander' } }),
  );
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [deck.cards[0].cardDetails] }));
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await page.locator('.deck-cover').click();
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

test('open rules drawer keeps readable text', async ({ page, context }) => {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await deckViolations(page);
  await openRoute(page, context, { id: 'deck', path: DECK, ready: DECK_READY, signedIn: true });
  await openRules(page);
  const panel = page.locator('.side-panel.is-open');
  await expect(panel.locator('.status-name').first()).toBeVisible();
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await settle(page);
    if (page.viewportSize()!.width === 375) {
      await expect.soft(panel).toBeInViewport({ ratio: 1, timeout: 300 });
      const fix = panel.locator('.status-fix').first();
      await fix.scrollIntoViewIfNeeded();
      await expect.soft(fix).toBeInViewport({ ratio: 1, timeout: 300 });
      const close = page.getByRole('button', { name: /^Close .*rules$/ });
      expect.soft(await hits(close, 0.5)).toBe(true);
    }
    await capture(page, 'open-rules-' + scale);
    expect
      .soft(
        await panel
          .locator('*:visible')
          .evaluateAll(
            (nodes, min) =>
              nodes
                .filter(
                  (n) =>
                    Array.from(n.childNodes).some(
                      (t) => t.nodeType === Node.TEXT_NODE && t.textContent?.trim(),
                    ) && parseFloat(getComputedStyle(n).fontSize) < min,
                )
                .map((n) => n.className),
            12 * scale,
          ),
      )
      .toEqual([]);
  }
});

// The tags sit on the header's second line, or in the drawer More opens (MtgEngine#848).
for (const tags of [
  [],
  ['Aggro', 'Blue', 'Budget', 'Control'],
  ['Tribal aggro', 'Budget', 'Kitchen table'],
])
  test(
    'tag target clears neighbours ' +
      (tags.length ? 'with ' + tags.length + ' tags' : 'without tags'),
    async ({ page, context }, info) => {
      await fonts(page, 'dejavu');
      await routeFixtures(page);
      await deckViolations(page, tags);
      await openRoute(page, context, {
        id: 'deck',
        path: DECK,
        ready: DECK_READY,
        signedIn: true,
      });
      for (const width of [375, 667, 1280, 320])
        for (const scale of [1, 2] as const) {
          await page.setViewportSize({
            width,
            height: width === 667 ? 375 : width < 667 ? 667 : 800,
          });
          await textScale(page, scale);
          await settle(page);

          const home = await tagHome(page);
          const input = page.locator(home + ' input.deck-tag-input');
          await expect(page.locator(home + ' .deck-tag')).toHaveCount(tags.length);
          if (width === 375 && tags.length && scale === 1)
            await expect
              .soft(page.locator(home + ' .deck-tags-row'))
              .toHaveCSS('row-gap', '6px', { timeout: 100 });
          await input.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await settle(page);
          await capture(page, 'tags-' + tags.length + '-' + width + '-' + scale);
          const h = ctlHeight(info.project.use.hasTouch, width);
          expect
            .soft(
              await input.evaluate((n) => {
                const pill = getComputedStyle(n.parentElement!, '::before');
                return [pill.borderTopStyle, pill.height];
              }),
            )
            // In the header the pill is as high as the facts line (MtgEngine#1098).
            .toEqual(['solid', (home === '.detail-header' ? 20 : 26) * scale + 'px']);
          expect.soft((await input.boundingBox())!.height, width + ' at ' + scale).toBe(h);
          expect
            .soft(
              await input.evaluate((n: HTMLInputElement) => {
                const s = getComputedStyle(n, '::placeholder');
                const ctx = document.createElement('canvas').getContext('2d')!;
                ctx.font = [s.fontWeight, s.fontSize, s.fontFamily].join(' ');
                const style = getComputedStyle(n);
                return (
                  n.getBoundingClientRect().width -
                  parseFloat(style.borderLeftWidth) -
                  parseFloat(style.borderRightWidth) -
                  parseFloat(style.paddingLeft) -
                  parseFloat(style.paddingRight) -
                  ctx.measureText(n.placeholder).width
                );
              }),
            )
            .toBeGreaterThanOrEqual(0);
          expect
            .soft(
              await input.evaluate((n, size) => {
                const b = n.getBoundingClientRect();
                return [-1, 1].every(
                  (sign) =>
                    document.elementFromPoint(
                      b.x + b.width / 2,
                      b.y + b.height / 2 + sign * (size / 2 - 0.5),
                    ) === n,
                );
              }, h),
            )
            .toBe(true);
          const neighbours = page
            .locator(home + ' :is(button,.header-name,.deck-tag,.side-panel-title)')
            .filter({ visible: true });
          // The drawer holds its close button and title, and one button for each tag.
          expect(await neighbours.count()).toBeGreaterThan(home === '.detail-header' ? 4 : 1);
          expect
            .soft(
              await neighbours.evaluateAll((ns) =>
                ns.flatMap((n) => {
                  const b = n.getBoundingClientRect();
                  for (const x of [b.left + 1, b.left + b.width / 2, b.right - 1])
                    for (const y of [b.top + 1, b.top + b.height / 2, b.bottom - 1])
                      if (document.elementFromPoint(x, y)?.matches('.deck-tag-input'))
                        return [n.className];
                  return [];
                }),
              ),
            )
            .toEqual([]);
          await closeTags(page, home);
        }
    },
  );

/** Where the tags are now; on a phone or a short landscape this opens their drawer. */
async function tagHome(page: Page): Promise<string> {
  await expect(page.locator(DECK_READY)).toBeVisible();
  if (await page.locator('.deck-tag-summary').count())
    await page.locator('.deck-tag-summary').click();
  else await pickMore(page, 'Tags');
  await expect(page.locator('.side-panel.is-open .deck-tags-row')).toBeVisible();
  await settle(page);
  return '.side-panel.is-open';
}

async function closeTags(page: Page, home: string) {
  if (home === '.detail-header') return;
  await page.getByRole('button', { name: 'Close tags' }).click();
  await expect(page.locator('.side-panel.is-open')).toHaveCount(0);
}

test('violation panel fits 320 px at large text', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 667 });
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await deckViolations(page);
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: DECK_READY,
    signedIn: true,
  });
  await textScale(page, 2);
  await settle(page);
  const panel = await openRules(page);
  await expect(panel.locator('.status-name').first()).toBeVisible();
  await settle(page);
  await capture(page, 'rules-320-2');
  const close = page.getByRole('button', { name: /^Close .*rules$/ });
  await expect.soft(close).toBeInViewport({ ratio: 1, timeout: 300 });
  await intact(panel.locator('.status-name,.status-note'));
  await fits(page.locator('.side-panel.is-open, .side-panel.is-open .side-panel-body'));
});

async function openViolations(page: Page, context: BrowserContext, offenders = 1, cardName = '') {
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await deckViolations(page, [], { offenders, cardName });
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: DECK_READY,
    signedIn: true,
  });
}

/** True when the point `at` of the way down the element (0 top, 1 bottom) hits the element. */
function hits(loc: Locator, at: number) {
  return loc.evaluate((n, f) => {
    const b = n.getBoundingClientRect();
    const y = b.top + 0.5 + f * (b.height - 1);
    return n.contains(document.elementFromPoint(b.x + b.width / 2, y));
  }, at);
}

test('rules sheet keeps off the safe areas', async ({ page, context }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await openViolations(page, context);
  await openRules(page);
  const panel = page.locator('.side-panel.is-open');
  const padding = () =>
    panel.evaluate((n) => {
      const s = getComputedStyle(n);
      return [s.paddingLeft, s.paddingRight, s.paddingBottom];
    });
  expect.soft(await padding()).toEqual(['0px', '0px', '0px']);
  await page.evaluate(() => {
    for (const [edge, value] of [
      ['left', '44px'],
      ['right', '30px'],
      ['bottom', '21px'],
    ])
      document.documentElement.style.setProperty('--safe-' + edge, value);
  });
  expect.soft(await padding()).toEqual(['44px', '30px', '21px']);
});

test('rules sheet has full tap targets and a header that stays', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 667 });
  await openViolations(page, context, 9, 'Asmoranomardicadaistinaculdacar the Magnificent');
  await openRules(page);
  const panel = page.locator('.side-panel.is-open .side-panel-body');
  const close = page.getByRole('button', { name: /^Close .*rules$/ });
  const fix = panel.locator('.status-fix');
  await expect(fix.first()).toBeVisible();
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await settle(page);
    await panel.evaluate((n) => (n.scrollTop = 0));
    for (const button of [close, fix.first()]) {
      await button.evaluate((n) => n.scrollIntoView({ block: 'end', behavior: 'instant' }));
      const box = (await button.boundingBox())!;
      expect.soft(box.height).toBeGreaterThanOrEqual(44);
      for (const at of [0, 1]) expect.soft(await hits(button, at), scale + ' at ' + at).toBe(true);
    }
  }
  await panel.evaluate((n) => (n.scrollTop = (n.scrollHeight - n.clientHeight) / 2));
  await settle(page);
  expect(await panel.evaluate((n) => n.scrollTop)).toBeGreaterThan(20);
  await capture(page, 'sheet-long-scrolled-320-2');
  // Only the body scrolls: the header and its close button stay where they were.
  await expect.soft(close).toBeInViewport({ ratio: 1, timeout: 300 });
  for (const at of [0, 0.5, 1]) expect.soft(await hits(close, at), 'close at ' + at).toBe(true);
});

test('focused tag field shows a solid ring', async ({ page, context }) => {
  await openViolations(page, context);
  const home = await tagHome(page);
  const input = page.locator(home + ' input.deck-tag-input');
  const ring = () =>
    input.evaluate((n) => {
      const s = getComputedStyle(n.parentElement!, '::before');
      return [s.borderTopStyle, s.borderTopWidth];
    });
  expect(await ring()).toEqual(['solid', '1px']);
  await input.focus();
  await settle(page);
  await capture(page, 'tag-focused', page.locator(home));
  expect(await ring()).toEqual(['solid', '2px']);
});

test('landscape rules sheet opens with the first problem and its fix', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await openViolations(page, context);
  await openRules(page);
  const panel = page.locator('.side-panel.is-open .side-panel-body');
  const fix = panel.locator('.status-fix').first();
  await expect(fix).toBeVisible();
  await settle(page);
  await capture(page, 'sheet-667x375');
  expect.soft(await panel.evaluate((n) => n.scrollTop)).toBe(0);
  await expect.soft(fix).toBeInViewport({ ratio: 1, timeout: 300 });
  // The control height: 44 under a finger, 36 under a mouse on a window this wide.
  expect
    .soft((await fix.boundingBox())!.height)
    .toBeGreaterThanOrEqual(ctlHeight(info.project.use.hasTouch, 667));
  await intact(panel.locator('.status-name,.status-note'));
  await fits(panel);
});
