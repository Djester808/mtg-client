import type { BrowserContext, Locator, Page } from '@playwright/test';
import {
  capture,
  expect,
  fonts,
  openDialog,
  openRoute,
  openScreen,
  resize,
  routeFixtures,
  settle,
  test,
  textScale,
} from './support/kit';
import { servePrintings, signetCard, PRINTINGS } from './support/arcane-signet';

// MtgEngine#1018: a dropdown list cut in height must say so. The edge with more past it fades
// and is closed by a line (the line alone in forced colours), as the app's other lists do.

const PROJECTS = ['se-375', 'phone-landscape', 'desktop-1280', 'forced-colors'];
/** The fade's height; a row in view keeps clear of it (styles/_controls.scss). */
const FADE = 24;
const SHOTS = process.env['SHOTS'];

test.beforeEach(({}, info) => {
  test.skip(!PROJECTS.includes(info.project.name), 'the three sizes, and forced colours');
});

const open = (page: Page) => page.locator('.asm-menu:not([data-leaving])');

/** What is past each edge of the open list, and what that edge says. */
function edges(list: Locator) {
  return list.evaluate((el) => {
    const style = getComputedStyle(el);
    const surface = getComputedStyle(el.parentElement!).backgroundColor;
    const line = (colour: string) => colour !== 'rgba(0, 0, 0, 0)' && colour !== surface;
    return {
      above: el.scrollTop > 2,
      below: el.scrollHeight - el.clientHeight - el.scrollTop > 2,
      topLine: line(style.borderTopColor) && parseFloat(style.borderTopWidth) > 0,
      bottomLine: line(style.borderBottomColor) && parseFloat(style.borderBottomWidth) > 0,
      fade: style.maskImage !== 'none',
    };
  });
}

async function expectSigns(list: Locator, forced: boolean, where: string) {
  await expect
    .poll(
      async () => {
        const e = await edges(list);
        return [e.topLine === e.above, e.bottomLine === e.below, e.fade];
      },
      { message: where },
    )
    .toEqual([true, true, expect.any(Boolean)]);
  const e = await edges(list);
  expect(e.fade, where + ': fade').toBe(!forced && (e.above || e.below));
  return e;
}

/** The row is inside the list, and clear of the fade on an edge that has one. */
async function expectClear(list: Locator, row: Locator, where: string) {
  const at = await row.evaluate((el, fade) => {
    const list = el.parentElement!;
    const box = list.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // A list too short for the row and two whole fades shares what room there is.
    const room = Math.max(0, Math.min(fade, (list.clientHeight - r.height) / 2));
    const above = list.scrollTop > 2;
    const below = list.scrollHeight - list.clientHeight - list.scrollTop > 2;
    return {
      top: r.top - box.top - (above ? room : 0),
      bottom: box.bottom - r.bottom - (below ? room : 0),
    };
  }, FADE);
  expect(at.top, where + ': under the top edge').toBeGreaterThanOrEqual(-1.5);
  expect(at.bottom, where + ': under the bottom edge').toBeGreaterThanOrEqual(-1.5);
}

async function shoot(page: Page, name: string) {
  await capture(page, name);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Opens the list, checks its edges, walks it by keyboard, and chooses the last option. */
async function walk(page: Page, button: Locator, forced: boolean, where: string) {
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const list = open(page).locator('.choices');
  const rows = list.getByRole('option');
  await expect(rows.first()).toBeVisible();
  await settle(page);
  const count = await rows.count();
  await expectClear(list, list.locator('[aria-selected=true]'), where + ', opened on the chosen');
  const start = await expectSigns(list, forced, where + ', opened');

  await page.keyboard.press('Home');
  await settle(page);
  for (let i = 0; i < count; i++) {
    if (i) await page.keyboard.press('ArrowDown');
    await expectClear(list, rows.nth(i), `${where}, arrow down to ${i}`);
  }
  await expectSigns(list, forced, where + ', at the end');
  for (let i = count - 2; i >= 0; i--) {
    await page.keyboard.press('ArrowUp');
    await expectClear(list, rows.nth(i), `${where}, arrow up to ${i}`);
  }
  await expectSigns(list, forced, where + ', back at the top');

  // A mouse reaches the last option by scrolling, and nothing covers it there.
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expectSigns(list, forced, where + ', scrolled to the end');
  const hit = await rows.last().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(hit, where + ': the last option takes the pointer').toBe(true);

  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(open(page)).toHaveCount(0);
  await button.click();
  await settle(page);
  await expectClear(list, rows.last(), where + ', opened on the last');
  await expectSigns(list, forced, where + ', opened on the last');
  await page.keyboard.press('Escape');
  await expect(open(page)).toHaveCount(0);
  return start;
}

async function decks(page: Page, context: BrowserContext) {
  await routeFixtures(page);
  await page.route('**/api/decks/folders', (r) =>
    r.fulfill({
      json: ['Friday', 'Draft', 'EDH', 'Cube', 'Trade', 'Old'].map((name, i) => ({
        id: 'f' + i,
        name,
      })),
    }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: '/deck',
    ready: '.deck-card',
    signedIn: true,
  });
  return page.locator('.sort-select-menu .asm-btn');
}

const SETS = Array.from({ length: 16 }, (_, i) => ({
  code: 'S' + String(i).padStart(2, '0'),
  name: i % 2 ? 'Core ' + i : 'Adventures in the Forgotten Realms Commander ' + i,
}));

async function sets(page: Page, context: BrowserContext, choices = SETS) {
  await openScreen(page, context, 'binder');
  await page.route('**/api/collections/*/filter-choices', (r) =>
    r.fulfill({ json: { types: ['Creature'], tags: [], set: choices } }),
  );
  const filters = await openDialog(page, 'Filters');
  return filters.locator('.set-filter-menu .asm-btn');
}

async function printings(page: Page, context: BrowserContext, held?: Promise<void>) {
  await openScreen(page, context, 'binder');
  await servePrintings(page);
  await page.route('**/api/cards/search*', (r) => r.fulfill({ json: [signetCard()] }));
  await page.route('**/api/cards/*/printings', async (r) => {
    await held;
    await r.fulfill({
      json: Array.from({ length: 14 }, (_, i) => ({
        ...PRINTINGS[i % PRINTINGS.length],
        scryfallId: i ? 'printing-' + i : PRINTINGS[0].scryfallId,
        collectorNumber: String(100 + i),
      })),
    });
  });
  await page.locator('.header-actions .add-btn').click();
  const pane = page.locator('app-card-search-panel.is-open');
  await pane.locator('.search-input').fill('signet');
  // The kit holds the clock still, and the search waits for time to pass.
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
  return pane.locator('.result-set-menu .asm-btn').first();
}

const LISTS = {
  'decks-sort': decks,
  'filter-set': (page: Page, context: BrowserContext) => sets(page, context),
  'add-printing': (page: Page, context: BrowserContext) => printings(page, context),
};

for (const [name, reach] of Object.entries(LISTS)) {
  for (const face of ['system', 'dejavu'] as const) {
    test(`${name} list says when it is cut, ${face} font`, async ({ page, context }, info) => {
      test.setTimeout(150_000);
      const forced = info.project.name === 'forced-colors';
      const button = await reach(page, context);
      await fonts(page, face);
      for (const scale of [1, 1.6, 2] as const) {
        await textScale(page, scale);
        const where = `${info.project.name}-${name}-${face}-${scale}`;
        await button.scrollIntoViewIfNeeded();
        await button.click();
        await settle(page);
        await shoot(page, where);
        await page.keyboard.press('Escape');
        await expect(open(page)).toHaveCount(0);
        const start = await walk(page, button, forced, where);
        // The long lists are cut in every window here; without this the walk proves nothing.
        if (name !== 'decks-sort') expect(start.above || start.below, where).toBe(true);
      }
    });
  }
}

test('a sort list on its side hides "My order" behind a fading edge', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'phone-landscape');
  const button = await decks(page, context);
  await button.click();
  const list = open(page).locator('.choices');
  await settle(page);
  await expect(list.getByRole('option', { name: 'My order' })).not.toBeInViewport({ ratio: 1 });
  // The line's colour, too: a transparent line has the same style and width.
  expect(await edges(list)).toMatchObject({ below: true, bottomLine: true, fade: true });
});

test('eight rows stay clear of the fade, and half a ninth says there is more', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name === 'phone-landscape', 'the window cuts first there');
  const button = await sets(
    page,
    context,
    SETS.map((s) => ({ ...s, name: s.code })),
  );
  await button.click();
  const list = open(page).locator('.choices');
  await settle(page);
  const at = await list.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const row = el.children[7].getBoundingClientRect();
    const fade = parseFloat(getComputedStyle(el).scrollPaddingBottom);
    return {
      // How far the eighth row's middle stands above the fade.
      clear: box.bottom - fade - (row.top + row.height / 2),
      rows: el.clientHeight / row.height,
    };
  });
  expect(at.clear).toBeGreaterThan(0);
  expect(at.rows).toBeCloseTo(8.5, 1);
});

test('Find narrows a cut list until it fits, and the signs go', async ({ page, context }, info) => {
  const forced = info.project.name === 'forced-colors';
  const button = await sets(page, context);
  await button.click();
  const list = open(page).locator('.choices');
  await settle(page);
  expect((await expectSigns(list, forced, 'all sets')).below).toBe(true);
  const find = open(page).getByRole('combobox', { name: 'Find an option' });
  await find.fill('Core 1');
  await expect(list.getByRole('option')).toHaveCount(4);
  await settle(page);
  // A short window can still cut four rows; where they fit, nothing is drawn.
  const found = await expectSigns(list, forced, 'found');
  if (info.project.name !== 'phone-landscape') expect(found.above || found.below).toBe(false);
  await find.fill('');
  await settle(page);
  expect((await expectSigns(list, forced, 'all again')).below).toBe(true);
});

test('options that arrive after the list opens are marked as cut', async ({
  page,
  context,
}, info) => {
  const forced = info.project.name === 'forced-colors';
  let answer = () => {};
  const held = new Promise<void>((done) => (answer = done));
  const button = await printings(page, context, held);
  await button.click();
  await expect(open(page).getByRole('status')).toHaveText('Loading…');
  answer();
  const list = open(page).locator('.choices');
  await expect(list.getByRole('option')).toHaveCount(14);
  await settle(page);
  expect((await expectSigns(list, forced, 'arrived')).below).toBe(true);
});

test('a cut list reached by Tab shows its whole focus ring', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'se-375', 'only a sheet of up to ten options takes focus');
  const button = await sets(page, context, SETS.slice(0, 9));
  await button.click();
  const list = open(page).locator('.choices');
  await settle(page);
  expect((await edges(list)).fade).toBe(true);
  await page.keyboard.press('Tab');
  await expect(list).toBeFocused();
  // The fade would cut the ring at the bottom edge; the line stays.
  await expect(list).toHaveCSS('mask-image', 'none');
  await expect(list).not.toHaveCSS('outline-style', 'none');
  await expect(list).toHaveCSS('outline-offset', '-2px');
  expect((await edges(list)).bottomLine).toBe(true);
});

test('a list above its button says when it is cut', async ({ page, context }, info) => {
  const forced = info.project.name === 'forced-colors';
  const button = await decks(page, context);
  await textScale(page, 2);
  await button.evaluate((el) => {
    const box = el.getBoundingClientRect();
    (el as HTMLElement).style.transform = `translateY(${innerHeight - 8 - box.bottom}px)`;
    // Over the cards it now lies on.
    Object.assign((el as HTMLElement).style, { position: 'relative', zIndex: '50' });
  });
  await button.click();
  await settle(page);
  const list = open(page).locator('.choices');
  if (info.project.name !== 'se-375' && !forced)
    expect((await list.boundingBox())!.y).toBeLessThan((await button.boundingBox())!.y);
  await expectSigns(list, forced, 'above');
  await shoot(page, info.project.name + '-decks-sort-above');
});

test('a list that fits looks as it did, and one more row than eight is marked', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  // "Any set" and seven sets: eight whole rows, under the cap of eight and a half.
  let button = await sets(
    page,
    context,
    SETS.slice(0, 7).map((s) => ({ ...s, name: s.code })),
  );
  await button.click();
  const list = open(page).locator('.choices');
  await expect(list.getByRole('option')).toHaveCount(8);
  await settle(page);
  expect(await edges(list)).toEqual({
    above: false,
    below: false,
    topLine: false,
    bottomLine: false,
    fade: false,
  });
  const spare = await list.evaluate((el) => {
    const rows = Array.from(el.children, (row) => row.getBoundingClientRect().height);
    const section = el.parentElement!.getBoundingClientRect().height;
    return section - rows.reduce((a, b) => a + b, 0);
  });
  // The list frame's own border and padding, and nothing for the hidden lines.
  expect(spare).toBeCloseTo(10, 0);
  await page.keyboard.press('Escape');

  button = await sets(page, context, SETS.slice(0, 9));
  await button.click();
  await expect(list.getByRole('option')).toHaveCount(10);
  await settle(page);
  await expectSigns(list, false, 'ten rows');
  expect((await edges(list)).below).toBe(true);
});

test('a sheet marks itself when the window shrinks, and clears when it grows', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'se-375');
  const button = await decks(page, context);
  await button.click();
  const list = open(page).locator('.choices');
  await settle(page);
  expect((await edges(list)).below).toBe(false);
  await resize(page, { width: 375, height: 260 });
  await expectSigns(list, false, 'short');
  expect((await edges(list)).below).toBe(true);
  await resize(page, { width: 375, height: 667 });
  await expectSigns(list, false, 'tall again');
  expect((await edges(list)).below).toBe(false);
});

test('Decks sort and folder labels are one size', async ({ page, context }) => {
  const button = await decks(page, context);
  const folder = page.locator('.folder-trigger span');
  await expect(folder).toBeVisible();
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    const size = await folder.evaluate((el) => getComputedStyle(el).fontSize);
    await expect(button.locator('.asm-label')).toHaveCSS('font-size', size);
    const arrow = await page
      .locator('.folder-trigger .bi-chevron-down')
      .evaluate((el) => getComputedStyle(el).fontSize);
    await expect(button.locator('.asm-chev')).toHaveCSS('font-size', arrow);
  }
});
