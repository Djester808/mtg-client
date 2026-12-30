import type { BrowserContext, Locator, Page } from '@playwright/test';
import { deck100 } from './support/deck-100';
import { DECK } from './support/deck-layout-dialogs';
import { openDeckView, pickDeckLayout, viewTrigger } from './support/deck-view';
import {
  expect,
  fonts,
  resize,
  textScale,
  openRoute,
  routeFixtures,
  settle,
  test,
} from './support/kit';

// The deck's headings and words as the approved mock-up has them (MtgEngine#847).

test.beforeEach(async ({ page, context }, info) => {
  const forced = info.tags.includes('@forced-colors');
  test.skip(
    forced
      ? info.project.name !== 'forced-colors'
      : !['se-375', 'desktop-1280'].includes(info.project.name),
  );
  await fonts(page, 'dejavu');
  await routeFixtures(page);
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.detail-header .deck-more-btn',
    signedIn: true,
  });
});

test('a group heading pairs a bold name with a count pill over a rule', async ({ page }) => {
  for (const layout of ['Stacks', 'Grid', 'List', 'Free arrange'] as const) {
    await pickDeckLayout(page, layout);
    await settle(page);
    const header = page.locator('.group-header').first();
    const label = header.locator('.group-label');
    const pill = header.locator('.group-count');
    await expect.soft(header, layout).toHaveCSS('background-image', 'none');
    expect.soft(await header.evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe('1px');
    expect.soft(await label.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    await expect.soft(label, layout).toHaveCSS('text-transform', 'none');
    await expect.soft(header.locator('.group-count'), layout).toHaveCSS('border-top-width', '0px');
    const name = (await label.boundingBox())!;
    const count = (await pill.boundingBox())!;
    // A wide column has the pill beside the name, a narrow one under it at the left edge.
    if ((await header.boundingBox())!.width >= 176) {
      expect.soft(count.x, layout).toBeGreaterThanOrEqual(name.x + name.width);
      expect
        .soft(Math.abs(count.y + count.height / 2 - name.y - name.height / 2), layout)
        .toBeLessThan(3);
    } else {
      expect.soft(count.y, layout).toBeGreaterThanOrEqual(name.y + name.height);
      expect.soft(count.x, layout).toBeCloseTo(name.x, 0);
    }
    await expect.soft(label).toHaveCSS('font-weight', '700');
    expect.soft(await pill.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('999px');
    expect.soft(await page.locator('.group-price').count()).toBe(0);
  }
});

test('the deck says Mana value, and a phone button says View', async ({ page }) => {
  const phone = page.viewportSize()!.width < 640;
  const view = await openDeckView(page);
  await view.getByRole('combobox', { name: /^Group by/ }).click();
  await page.getByRole('option', { name: 'Mana value', exact: true }).click();
  await page.keyboard.press('Escape');
  await settle(page);
  await expect(page.locator('.group-label').first()).toHaveText(/^Mana value \d/);
  await expect(viewTrigger(page)).toHaveAccessibleName(/^View: \S.* · by Mana value$/);
  expect(await viewTrigger(page).innerText()).toMatch(phone ? /^\s*View\s*$/ : /by Mana value\s*$/);
});

test('tags do not move header actions and the overflow opens the full editor', async ({
  page,
  context,
}, info) => {
  const deck = deck100();
  deck.cards.forEach((c) => {
    c.cardDetails['cardId'] = c.oracleId;
  });
  let tags: string[] = [];
  await page.route('**/api/decks/' + deck.id, (r) => {
    expect(r.request().method()).toBe('GET');
    return r.fulfill({
      json: {
        ...deck,
        name: 'Layout check',
        tags,
        format: 'commander',
        commanderOracleId: deck.cards[0].oracleId,
        legality: { isLegal: false, cardCount: 100, issues: ['IneligibleCommander'], cards: [] },
      },
    });
  });
  test.slow();
  const phone = info.project.use.hasTouch;
  const baselines = new Map<number, unknown>();
  for (const n of [0, 1, 8, 30, 40]) {
    tags = n === 40 ? ['W'.repeat(40)] : Array.from({ length: n }, (_, i) => 'Budget ' + i);
    await openRoute(page, context, {
      id: 'deck',
      path: DECK,
      ready: '.deck-status-btn',
      signedIn: true,
    });
    for (const width of phone ? [375] : [1280, 1920]) {
      await resize(page, { width, height: phone ? 667 : width === 1280 ? 800 : 1080 });
      await settle(page);
      const header = page.locator('.detail-header');
      const boxes = await header
        .locator('button')
        .evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON()));
      expect(boxes.length).toBeGreaterThan(3);
      if (!n) baselines.set(width, boxes);
      expect.soft(boxes, width + ' with ' + n).toEqual(baselines.get(width));
      expect.soft((await header.boundingBox())!.height).toBe(phone ? 171 : 81);
      await expect(header.locator('.deck-status-btn')).toHaveText('Commander · 1 to fix');
      const status = (await header.locator('.deck-status-btn').boundingBox())!;
      const commander = header.getByRole('button', { name: 'Commander: ' });
      const cmdr = (await commander.boundingBox())!;
      // The commander stands right after the status, on every width.
      // The phone's lines are 6 px apart, the wide header's 8 px.
      expect
        .soft(cmdr.x - status.x - status.width, width + ' status to commander')
        .toBeCloseTo(phone ? 6 : 8, 0);
      expect.soft(cmdr.y).toBe(status.y);
      if (phone) {
        const line = (await header.locator('.deck-line--facts').boundingBox())!;
        expect.soft([cmdr.width, cmdr.height]).toEqual([44, 44]);
        expect.soft(status.x).toBeCloseTo(line.x, 0);
        expect.soft(cmdr.x + cmdr.width).toBeCloseTo(line.x + line.width, 0);
      } else {
        // One group at the right, so the only wide gap is after the title block.
        const insights = (await header.locator('.deck-insights-btn').boundingBox())!;
        const add = (await header.locator('.header-add-btn').boundingBox())!;
        expect.soft(insights.x - cmdr.x - cmdr.width, width + ' commander to Insights').toBe(8);
        const title = (await header.locator('.deck-identity').boundingBox())!;
        // The header's own 12 px: the title block and its tags take all the other room.
        expect.soft(status.x - title.x - title.width, width + ' title to group').toBe(12);
        const right = await header.evaluate(
          (h) => h.getBoundingClientRect().right - parseFloat(getComputedStyle(h).paddingRight),
        );
        expect.soft(add.x + add.width).toBeCloseTo(right, 0);
      }
      if (!phone) {
        const summary = header.locator('.deck-tag-summary');
        const visible = await summary.locator('.deck-tag:visible').count();
        const hidden = tags.length - visible;
        if (n === 30) expect(visible).toBeGreaterThan(0);
        if (n === 1) expect(visible).toBe(1);
        await expect(summary.locator('.tag-more:visible')).toHaveText(
          hidden ? '+' + hidden + (hidden === 1 ? ' tag' : ' tags') : '+ tag',
        );
        if (n === 30) {
          await summary.press('Enter');
          await expect(page.locator('.side-panel.is-open .deck-tag')).toHaveCount(30);
          await expect(page.locator('.side-panel-close')).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(summary).toBeFocused();
          await settle(page);
        }
      }
    }
  }
});

test('the headings of a board share one arrangement and their tops', async ({
  page,
  context,
}, info) => {
  test.skip(!!info.project.use.hasTouch);
  test.slow();
  const deck = deck100();
  // Every heading of the owner's board: mana values 1 to 7+ and the lands.
  deck.cards.forEach((c, i) => {
    c.cardDetails['cardId'] = c.oracleId;
    c.cardDetails['manaValue'] = (i % 8) + 1;
    c.cardDetails['cardTypes'] = [i % 8 === 7 ? 'Land' : 'Creature'];
    c.cardDetails['prices'] = { usd: 1.25 };
  });
  await page.route('**/api/decks/' + deck.id, (r) => r.fulfill({ json: deck }));
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
  const tops = () =>
    page.locator('.group-header').evaluateAll((headers) => {
      const rows = headers.map((h) => {
        const box = (s: string) => h.querySelector(s)?.getBoundingClientRect();
        const name = box('.group-label')!;
        // The words' own lines: a Free arrange name keeps room for two.
        const words = document.createRange();
        words.selectNodeContents(h.querySelector('.group-label')!);
        return {
          text: h.querySelector('.group-label')!.textContent!.trim(),
          lines: new Set(Array.from(words.getClientRects(), (r) => Math.round(r.top))).size,
          name: Math.round(name.top),
          count: Math.round(box('.group-count')!.top),
          price: Math.round(box('.group-price')?.top ?? -1),
        };
      });
      const distinct = (k: 'name' | 'count' | 'price') =>
        [...new Set(rows.map((r) => r[k]))].length;
      return {
        headers: rows.length,
        name: distinct('name'),
        count: distinct('count'),
        price: distinct('price'),
        priced: rows.every((r) => r.price >= 0),
        broken: rows.filter((r) => r.lines > 1).map((r) => r.text),
      };
    });
  for (const layout of ['Stacks', 'Free arrange'] as const) {
    await pickDeckLayout(page, layout);
    for (const prices of [false, true]) {
      const view = await openDeckView(page);
      const show = view.getByRole('switch', { name: 'Show prices' });
      if ((await show.getAttribute('aria-checked')) !== String(prices)) await show.click();
      await view.getByRole('button', { name: 'Done' }).click();
      for (const [width, height] of [
        [1280, 800],
        [1920, 1080],
      ]) {
        await resize(page, { width, height });
        await settle(page);
        const where = `${layout} ${width} prices ${prices}`;
        const got = await tops();
        expect(got.headers, where).toBeGreaterThan(3);
        expect.soft(got, where).toMatchObject({ name: 1, count: 1, price: 1, priced: prices });
        expect.soft(got.broken, where).toEqual([]);
      }
    }
  }
  // A name long enough for two lines leaves the others and every pill and price where they are.
  await resize(page, { width: 1280, height: 800 });
  await page.locator('.col-edit-hint').first().click();
  await page.locator('.col-label-input').fill('Late game counterspells');
  await page.locator('.col-label-input').press('Enter');
  await settle(page);
  expect(await tops()).toMatchObject({
    name: 1,
    count: 1,
    price: 1,
    broken: ['Late game counterspells'],
  });
});

test('the Rules panel labels its format choice', async ({ page }) => {
  await page.locator('.deck-status-btn').click();
  const panel = page.locator('.side-panel.is-open');
  const label = panel.getByText('Format', { exact: true });
  await expect(label).toBeVisible();
  await settle(page);
  const word = (await label.boundingBox())!;
  const choice = (await panel.locator('.format-btn').boundingBox())!;
  expect(word.x + word.width).toBeLessThan(choice.x);
  expect(word.y + word.height / 2).toBeCloseTo(choice.y + choice.height / 2, 0);
});

test('a deck without a commander gives the status its whole phone row', async ({
  page,
  context,
}, info) => {
  test.skip(!info.project.use.hasTouch);
  const deck = deck100();
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, format: 'modern' } }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.deck-status-btn',
    signedIn: true,
  });
  await settle(page);
  const line = (await page.locator('.detail-header .deck-line--facts').boundingBox())!;
  const status = (await page.locator('.deck-status-btn').boundingBox())!;
  expect(status.width).toBeCloseTo(line.width, 0);
});

test('a long Free arrange name leaves room for a whole price and both tools', async ({
  page,
  context,
}) => {
  const deck = deck100();
  const cards = deck.cards.slice(0, 3);
  cards.forEach((c, i) => {
    c.cardDetails['cardId'] = c.oracleId;
    c.cardDetails['prices'] = { usd: i ? null : 1234.56 };
    c.cardDetails['manaValue'] = i === 2 ? 3 : 2;
    c.cardDetails['cardTypes'] = ['Creature'];
  });
  await page.route('**/api/decks/' + deck.id, (r) => {
    expect(r.request().method()).toBe('GET');
    return r.fulfill({ json: { ...deck, cards, format: null, legality: null } });
  });
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.view-trigger',
    signedIn: true,
  });
  const v = await openDeckView(page);
  await v.getByRole('switch', { name: 'Show prices' }).click();
  await v.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await pickDeckLayout(page, 'Free arrange');
  const h = page.locator('.free-col-header').filter({ hasText: '$1,234.56+' }).first();
  await h.locator('.col-edit-hint').click();
  const title = 'Long column for late game counterspells';
  await page.locator('.col-label-input').fill(title);
  await page.locator('.col-label-input').press('Enter');
  for (const scale of [1, 2] as const) {
    await textScale(page, scale);
    await expect(h.locator('.group-label')).toHaveText(title);
    await expect(h.locator('.group-price')).toHaveCSS('white-space', 'nowrap');
    const box = (await h.boundingBox())!;
    const price = (await h.locator('.group-price').boundingBox())!;
    expect(price.x + price.width).toBeCloseTo(box.x + box.width, 0);
    for (const selector of ['.group-label', '.group-count', '.col-edit-hint', '.col-remove-btn']) {
      const b = (await h.locator(selector).boundingBox())!;
      // Nothing lies over the price: each is above it, below it or to its left.
      expect(
        b.y + b.height <= price.y + 0.5 ||
          b.y >= price.y + price.height - 0.5 ||
          b.x + b.width <= price.x + 0.5,
        `${selector} at ${scale}: ${JSON.stringify({ b, price, box })}`,
      ).toBe(true);
    }
  }
});

test(
  'Forced colors keep the count outlined and the price switch visibly on or off',
  { tag: '@forced-colors' },
  async ({ page }) => {
    const pill = page.locator('.group-count').first();
    await expect.soft(pill).toHaveCSS('outline-style', 'solid', { timeout: 1000 });
    const view = await openDeckView(page);
    const prices = view.getByRole('switch', { name: 'Show prices' });
    const knob = prices.locator('.ctl-switch-knob');
    for (const checked of [false, true]) {
      if (checked) await prices.press('Space');
      await settle(page);
      await expect(prices).toHaveAttribute('aria-checked', String(checked));
      await expect.soft(knob).toHaveCSS('outline-width', '2px', { timeout: 1000 });
      await expect.soft(knob).toHaveCSS('outline-style', 'solid', { timeout: 1000 });
      const track = (await prices.locator('.ctl-switch-track').boundingBox())!;
      const thumb = (await knob.boundingBox())!;
      expect(thumb.x - track.x).toBeCloseTo(checked ? 19 : 3, 0);
    }
  },
);

test('the moved controls work from the keyboard and give focus back', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop-1280');
  let deck = { ...deck100(), tags: ['budget', 'combo', 'foil'], isPublished: false };
  deck.cards.forEach((c) => {
    c.cardDetails['prices'] = { usd: 1.25 };
  });
  const sent: object[] = [];
  await page.route('**/api/decks/' + deck.id, (r) => {
    const request = r.request();
    if (request.method() !== 'GET') {
      sent.push(request.postDataJSON());
      deck = { ...deck, ...request.postDataJSON() };
    }
    return r.fulfill({ json: deck });
  });
  await page.route('**/api/preferences', (r) => {
    if (r.request().method() !== 'GET') sent.push(r.request().postDataJSON());
    return r.fulfill({ json: {} });
  });
  const open = () =>
    openRoute(page, context, {
      id: 'deck',
      path: DECK,
      ready: '.deck-status-btn',
      signedIn: true,
    });
  await open();
  const more = page.locator('.deck-more-btn');

  // Publish is in More; leaving its window gives More the focus back.
  await more.press('Enter');
  await page.getByRole('menuitem', { name: 'Publish' }).press('Enter');
  await expect(page.locator('.publish-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.publish-modal')).toBeHidden();
  await expect(more).toBeFocused();

  // A removed tag's button hands focus to the next one, and the last to the field.
  await page.locator('.deck-tag-summary').press('Enter');
  const panel = page.locator('.side-panel.is-open');
  await settle(page);
  await panel.getByRole('button', { name: 'Remove tag combo' }).press('Enter');
  await expect(panel.getByRole('button', { name: 'Remove tag foil' })).toBeFocused();
  await panel.getByRole('button', { name: 'Remove tag foil' }).press('Enter');
  await expect(panel.getByRole('button', { name: 'Remove tag budget' })).toBeFocused();
  await panel.getByRole('button', { name: 'Remove tag budget' }).press('Enter');
  await expect(panel.getByRole('textbox', { name: 'Add a tag' })).toBeFocused();
  await page.locator('.side-panel-close').press('Enter');
  await expect(page.locator('.deck-tag-summary')).toBeFocused();

  // Two presses change the format, and the focus stays on the choice.
  await settle(page);
  await page.locator('.deck-status-btn').press('Enter');
  await settle(page);
  const format = panel.locator('.format-btn');
  await format.press('Enter');
  await page.getByRole('menuitemradio', { name: 'Modern', exact: true }).press('Enter');
  await expect(format).toBeFocused();
  await expect(page.locator('.deck-status-btn')).toContainText('Modern');

  // "Show prices" stays on this device after a reload and is never sent to the account.
  await page.keyboard.press('Escape');
  await settle(page);
  const view = await openDeckView(page);
  await view.getByRole('switch', { name: 'Show prices' }).press('Space');
  await expect(view.getByRole('switch', { name: 'Show prices' })).toBeFocused();
  await view.getByRole('button', { name: 'Done' }).press('Enter');
  await expect(viewTrigger(page)).toBeFocused();
  await open();
  await expect(page.locator('.group-price').first()).toBeVisible();
  expect(JSON.stringify(sent)).not.toMatch(/price/i);

  // A published deck's link is in More too.
  deck = { ...deck, isPublished: true };
  await open();
  await more.press('Enter');
  await expect(page.getByRole('menuitem', { name: /^Publish$/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Published' }).press('Enter');
  await expect(page).toHaveURL(/\/community\/forum/);
});

const LONG_NAME = 'The Grand Archive of Forgotten Ink, Trades and Wants, Vol. 2';

async function openNamed(page: Page, context: BrowserContext, name: string, tags: string[]) {
  const deck = deck100();
  await page.route('**/api/decks/' + deck.id, (r) =>
    r.fulfill({ json: { ...deck, name, tags, format: 'commander' } }),
  );
  await openRoute(page, context, {
    id: 'deck',
    path: DECK,
    ready: '.deck-status-btn',
    signedIn: true,
  });
}

test('a small phone at large text reaches Add cards and the first card', async ({
  page,
  context,
}, info) => {
  await resize(page, { width: 320, height: 568 });
  await openNamed(page, context, LONG_NAME, []);
  await textScale(page, 2);
  await settle(page);
  // Scrolled by the wheel alone: a locator's own click would also scroll a clipping shell,
  // which no finger can.
  const reach = async (target: Locator) => {
    for (let turn = 0; turn < 20; turn++) {
      const box = (await target.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + Math.min(box.height / 2, 20);
      const hit = await target.evaluate(
        (el, at) => el.contains(document.elementFromPoint(at.x, at.y)),
        { x, y },
      );
      if (hit) return { x, y };
      await page.mouse.move(160, 300);
      await page.mouse.wheel(0, y > 300 ? 120 : -120);
      await settle(page);
    }
    throw new Error('not reachable by scrolling');
  };
  const at = await reach(page.locator('.groups-area .ct-art').first());
  // A finger's tap raises the tile's sheet; a mouse opens the card with a double click.
  if (info.project.use.hasTouch) {
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.locator('.qty-sheet')).toBeVisible();
    await page.locator('.qty-sheet-close').click();
    await expect(page.locator('.qty-sheet')).toBeHidden();
  } else {
    await page.mouse.dblclick(at.x, at.y);
    await expect(page.locator('.card-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.card-modal')).toBeHidden();
  }
  const add = await reach(page.locator('.header-add-btn'));
  await page.mouse.click(add.x, add.y);
  await expect(page.locator('app-card-search-panel.is-open')).toBeVisible();
});

test('Rename and the tags have their own hit areas', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop-1280', 'Rename is on the title line when wide');
  for (const [width, tags] of [
    [1280, []],
    [1280, ['Budget', 'Tokens']],
    [1920, Array.from({ length: 30 }, (_, i) => 'Tag number ' + i)],
  ] as const) {
    await resize(page, { width, height: 800 });
    await openNamed(page, context, 'Layout check deck', [...tags]);
    await settle(page);
    const rename = (await page.locator('.detail-header .rename-btn').boundingBox())!;
    const row = page.locator('.detail-header :is(.deck-tag-summary, .deck-tag-input)');
    for (const control of await row.filter({ visible: true }).all()) {
      const box = (await control.boundingBox())!;
      const apart =
        box.y >= rename.y + rename.height - 0.5 ||
        box.x >= rename.x + rename.width - 0.5 ||
        box.x + box.width <= rename.x + 0.5;
      expect(apart, `${width}: ${JSON.stringify({ rename, box })}`).toBe(true);
    }
    expect((await page.locator('.detail-header').boundingBox())!.height).toBeCloseTo(81, 0);
  }
});
